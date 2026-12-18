// =====================================================================
//  Gemeinsamer Code für alle Seiten: Datenbank-Aufrufe, Login, Suche.
// ---------------------------------------------------------------------
//  Alle Datenbank-Zugriffe laufen über rpc(): Das ruft eine Funktion aus
//  supabase/schema.sql auf (z. B. "add_song") und hängt automatisch das
//  Login-Token an. Fehlermeldungen der Datenbank kommen als Error mit
//  deutschem Text zurück und können direkt angezeigt werden.
//
//  Fehlersuche: Im Browser F12 → Konsole. Jeder Aufruf wird dort mit
//  [rpc] protokolliert, Fehler rot.
// =====================================================================
import { CONFIG } from "./config.js";

const SESSION_KEY = "whds.session";

// ---- Sitzung (Login-Token im Browser) -------------------------------
export function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}
function setSession(s) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

// ---- Datenbank-Funktion aufrufen --------------------------------------
export async function rpc(name, params = {}, { withToken = true } = {}) {
  const body = { ...params };
  if (withToken) body.p_token = getSession()?.token ?? "";
  const res = await fetch(`${CONFIG.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: CONFIG.SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    console.error("[rpc]", name, res.status, data);
    const msg = data?.message || `Fehler ${res.status} bei ${name}`;
    const err = new Error(msg);
    err.isAuth = data?.hint === "auth";
    if (err.isAuth) setSession(null);
    throw err;
  }
  console.debug("[rpc]", name, "ok");
  return data;
}

// ---- Login / Logout -------------------------------------------------
export async function login(username, password) {
  const r = await rpc("login", { p_username: username, p_password: password }, { withToken: false });
  setSession({ token: r.token, account: r.account });
  return r.account;
}
export async function logout() {
  try { await rpc("logout"); } catch { /* egal */ }
  setSession(null);
}
// Prüft, ob das gespeicherte Token noch gilt. Gibt das Konto oder null zurück.
export async function currentAccount() {
  const s = getSession();
  if (!s) return null;
  try {
    const acc = await rpc("me");
    setSession({ token: s.token, account: acc });
    return acc;
  } catch (e) {
    if (e.isAuth) return null;
    throw e;
  }
}

// ---- Spotify-Suche über die Edge Function --------------------------
// Spotify zählt jede Suche gegen ein Tageskontingent unserer App (für alle
// Spielerinnen und Spieler zusammen). Deshalb: gleiche Suchen nur einmal
// schicken, und wenn das Kontingent aufgebraucht ist, eine Weile gar nicht fragen.
const searchCache = new Map();
const BLOCK_KEY = "whds_spotify_blocked_until";
function blockedMessage(until) {
  const time = new Date(until).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `Die Spotify-Suche ist gerade gesperrt, weil unser Kontingent bei Spotify für heute aufgebraucht ist. Das betrifft alle, nicht nur dich. Deine Liste ist sicher gespeichert. Nächster Versuch ab ${time} Uhr, sonst einfach später nochmal.`;
}

export async function searchSpotify(q, { force = false } = {}) {
  const key = q.trim().toLowerCase();
  if (!force && searchCache.has(key)) return searchCache.get(key);
  const until = Number(localStorage.getItem(BLOCK_KEY) || 0);
  if (!force && until > Date.now()) {
    const err = new Error(blockedMessage(until)); err.rateLimited = true; err.quota = true; throw err;
  }
  // Kurze Bremse (429 ohne Kontingent-Ende): warten und es noch einmal versuchen.
  for (const wait of [4000, null]) {
    try {
      const tracks = await searchSpotifyOnce(q);
      localStorage.removeItem(BLOCK_KEY);
      if (searchCache.size > 300) searchCache.clear();
      searchCache.set(key, tracks);
      return tracks;
    } catch (e) {
      if (e.quota || force) {
        if (force) throw e;
        const next = Date.now() + Math.min(Math.max((e.retryAfter || 0) * 1000, 15 * 60 * 1000), 24 * 3600 * 1000);
        localStorage.setItem(BLOCK_KEY, String(next));
        e.message = blockedMessage(next);
        throw e;
      }
      if (!e.rateLimited || wait === null) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function searchSpotifyOnce(q) {
  const url = `${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.SEARCH_FUNCTION || "spotify-search"}`;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { apikey: CONFIG.SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ q, token: getSession()?.token ?? "" }),
    });
  } catch (e) {
    // „Failed to fetch“ heißt fast immer: Supabase hat schon die Vorab-Anfrage
    // des Browsers (CORS) abgelehnt, bevor unser Code lief.
    console.error("[spotify-search] keine Antwort", e);
    throw new Error("Suchfunktion nicht erreichbar. Prüfen: Der Name am Ende der Funktions-URL steht in assets/config.js (SEARCH_FUNCTION), die Funktion " +
      "ist deployt und „Verify JWT“ ist ausgeschaltet. Test: " + url + " im Browser öffnen, " +
      "dort sollte {\"error\":\"Nur POST.\"} stehen.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[spotify-search]", res.status, data);
    if (res.status === 429 || /\(429\)/.test(data.error || "")) {
      const err = new Error("Spotify bremst gerade, weil kurz hintereinander sehr viele Suchen kamen. Bitte ein paar Minuten warten und dann nochmal suchen.");
      err.rateLimited = true;
      err.retryAfter = Number(data.retry_after) || 0;
      // Kontingent aufgebraucht (nicht nur kurz zu schnell): dann hilft kein schneller neuer Versuch.
      err.quota = /QUOTA_EXCEEDED/i.test(`${data.reason || ""} ${data.detail || ""}`) || err.retryAfter > 120;
      err.quotaReason = data.reason || null;
      throw err;
    }
    throw new Error(data.error || `Suche fehlgeschlagen (${res.status})`);
  }
  return data.tracks || [];
}

// ---- Apple-Vorschau als Ersatz, wenn Spotify keine liefert ----------
// iTunes-Suche per JSONP (braucht keinen Schlüssel).
export function applePreview(title, artist) {
  return new Promise((resolve) => {
    const cb = "itcb" + Math.random().toString(36).slice(2);
    const s = document.createElement("script");
    const done = (v) => { delete window[cb]; s.remove(); resolve(v); };
    window[cb] = (data) => done(data?.results?.find((r) => r.previewUrl)?.previewUrl || null);
    s.onerror = () => done(null);
    const term = encodeURIComponent(`${artist} ${title}`);
    s.src = `https://itunes.apple.com/search?term=${term}&entity=song&limit=5&country=DE&callback=${cb}`;
    document.head.appendChild(s);
    setTimeout(() => window[cb] && done(null), 8000);
  });
}

// ---- Kleine UI-Helfer -----------------------------------------------
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Wie el.replaceChildren(...), lässt aber null/false weg (sonst stünde „null“ da).
export function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c != null && c !== false));
}

let toastTimer;
export function toast(msg, kind = "ok") {
  let t = document.getElementById("toast");
  if (!t) { t = h("div", { id: "toast", class: "toast" }); document.body.append(t); }
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = "toast"), kind === "error" ? 5000 : 2500);
}

export function randomPassword(len = 8) {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const buf = crypto.getRandomValues(new Uint32Array(len));
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

// Zeigt ein Login-Formular in `root` und ruft onLogin(account) auf.
// requireAdmin: nur Admin darf rein.
export function renderLogin(root, { title, onLogin, requireAdmin = false }) {
  const err = h("p", { class: "error" });
  const user = h("input", { type: "text", autocomplete: "username", placeholder: "Benutzername", autocapitalize: "none" });
  const pass = h("input", { type: "password", autocomplete: "current-password", placeholder: "Passwort" });
  const btn = h("button", { class: "primary", type: "submit" }, "Einloggen");
  const form = h("form", { class: "card login" },
    h("h2", {}, title),
    h("label", {}, "Benutzername"), user,
    h("label", {}, "Passwort"), pass,
    btn, err);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    btn.disabled = true;
    try {
      const acc = await login(user.value, pass.value);
      if (requireAdmin && acc.role !== "admin") {
        await logout();
        throw new Error("Diese Seite ist nur für den Admin-Account.");
      }
      onLogin(acc);
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
    }
  });
  root.replaceChildren(form);
  user.focus();
}

// ---- Menüleiste -------------------------------------------------------
// Links relativ zu dieser Datei, damit es unter /WerHoertDennSowas/ klappt.
const link = (path) => new URL(`../${path}`, import.meta.url).href;

// Zeigt oben die Menüleiste. account = null → nur Logo.
// active: "uebersicht" | "konten" | "test" | "spielen" | "liste"
export function renderUserBar(el, account, onLogout, active = "") {
  el.className = "topnav";
  const items = !account ? []
    : account.role === "admin"
      ? [["uebersicht", "Übersicht", "admin/#uebersicht"], ["spielen", "Spielen", "spielen/"],
         ["konten", "Konten", "admin/#konten"], ["test", "Testmodus", "admin/#test"], ["regeln", "Regeln", "regeln/"]]
      : [["liste", "Meine Liste", "anlegen/"], ["regeln", "Spielregeln", "regeln/"]];
  // Links und Nutzerbereich gibt es zweimal: in der Leiste (breit) und im
  // aufklappbaren Menü (schmal). CSS zeigt jeweils nur eines.
  const links = () => h("div", { class: "navlinks" }, items.map(([key, label, path]) =>
    h("a", { href: link(path), class: key === active ? "active" : "", onclick: () => el.classList.remove("open") }, label)));
  const user = () => account ? h("div", { class: "navuser" },
    h("span", {}, account.display_name),
    account.is_test ? h("span", { class: "badge test" }, "Test") : null,
    account.role === "admin" ? h("span", { class: "badge admin" }, "Admin") : null,
    h("button", { class: "ghost small", onclick: async () => { await logout(); onLogout(); } }, "Abmelden")) : null;
  el.replaceChildren(
    h("div", { class: "navinner" },
      h("a", { class: "brand", href: link(account?.role === "admin" ? "admin/" : account ? "anlegen/" : "") },
        "🎧 ", h("span", { class: "logo" }, "Wer hört denn sowas?")),
      links(), user(),
      items.length ? h("button", { class: "burger ghost", "aria-label": "Menü", onclick: () => el.classList.toggle("open") }, "☰") : null),
    h("div", { class: "drawer" }, links(), user()),
  );
}

// ---- Dialoge (statt der grauen Browser-Popups) -----------------------
// Öffnet ein Fenster. content: Element(e). Gibt close() zurück.
export function modal(title, content, { wide = false } = {}) {
  const dlg = h("dialog", { class: `modal ${wide ? "wide" : ""}` });
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(
    h("div", { class: "modalhead" }, h("h2", {}, title), h("button", { class: "ghost", "aria-label": "Schließen", onclick: close }, "✕")),
    h("div", { class: "modalbody" }, content),
  );
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
  dlg.showModal();
  close.dialog = dlg;
  return close;
}

// Ja/Nein-Abfrage. Gibt true zurück, wenn bestätigt.
export function confirmDialog(title, text, { ok = "Ja", cancel = "Abbrechen", danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; close(); resolve(v); };
    const close = modal(title, h("div", {},
      h("p", {}, text),
      h("div", { class: "row", style: "justify-content:flex-end;margin-top:16px" },
        h("button", { class: "ghost", onclick: () => finish(false) }, cancel),
        h("button", { class: danger ? "badb" : "primary", "data-ok": "1", onclick: () => finish(true) }, ok))));
    // Schließen über ✕ oder Esc zählt als „Abbrechen“.
    close.dialog.addEventListener("close", () => finish(false));
  });
}

// Songliste als Liste (für Admin-Ansicht und Spielen-Seite).
export function songListView(songs) {
  if (!songs.length) return h("p", { class: "empty" }, "Noch keine Songs.");
  return h("ul", { class: "songs" }, songs.map((s) => h("li", { class: s.played ? "played" : "" },
    s.cover_url ? h("img", { class: "cover", src: s.cover_url, alt: "" }) : h("div", { class: "cover" }),
    h("div", { class: "meta" },
      h("b", {}, s.title,
        s.is_joker ? h("span", { class: "badge joker" }, "Guilty Pleasure") : null,
        s.is_bluff ? h("span", { class: "badge bluff" }, "Plot Twist") : null,
        s.played ? h("span", { class: "badge played" }, "schon gespielt") : null),
      h("small", {}, s.artist + (s.year ? " · " + s.year : "") + (s.album ? " · " + s.album : "")),
      s.anecdote ? h("small", { class: "anecdote-text" }, "📖 " + s.anecdote) : null))));
}
