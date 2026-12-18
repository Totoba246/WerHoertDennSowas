// =====================================================================
//  Anlegen-Seite: Jede Person loggt sich ein und pflegt ihre Songliste.
// ---------------------------------------------------------------------
//  Ablauf:
//   1. Login (Benutzername + Passwort vom Admin)
//   2. Liste laden (rpc "my_songs") – sie liegt in Supabase, also sieht
//      man auf jedem Gerät immer den aktuellen Stand.
//   3. Suchen (Edge Function "spotify-search"), probehören (Spotify-Embed,
//      sonst Apple-Vorschau), hinzufügen (rpc "add_song").
//   4. Markieren: Guilty Pleasure (genau 1), Plot Twist (1 pro 7 Songs, siehe logic.js).
//
//  Admin-Sonderfall: anlegen/?konto=<id> bearbeitet die Liste eines
//  anderen Kontos (praktisch für Testkonten). Der Link kommt von der
//  Admin-Seite.
// =====================================================================
import { CONFIG } from "../assets/config.js";
import { PLOT_TWIST_EVERY, maxPlotTwists } from "../spielen/logic.js";
import {
  rpc, h, fill, toast, currentAccount, renderLogin, renderUserBar, searchSpotify, applePreview, confirmDialog, modal,
} from "../assets/api.js";

const app = document.getElementById("app");
const userbar = document.getElementById("userbar");
const targetId = new URLSearchParams(location.search).get("konto"); // nur für Admin

let me = null;        // eingeloggtes Konto
let songs = [];       // aktuelle Liste
let results = [];     // Suchergebnisse
let openPreview = null; // spotify_id der offenen Vorschau
let audio = null;     // laufende Apple-Vorschau
let lastQuery = "";   // Suchtext bleibt nach dem Hinzufügen stehen
let firstRender = true;
let searchSeq = 0;    // verhindert, dass alte Suchantworten neue überschreiben

start();

async function start() {
  try {
    me = await currentAccount();
  } catch (e) {
    app.replaceChildren(h("p", { class: "error" }, "Keine Verbindung zur Datenbank: " + e.message));
    return;
  }
  if (!me) {
    renderUserBar(userbar, null);
    renderLogin(app, { title: "Einloggen für deine Songliste", onLogin: () => start() });
    return;
  }
  renderUserBar(userbar, me, () => start(), "liste");
  await loadSongs();
  render();
}

function params(extra = {}) {
  return targetId ? { ...extra, p_account_id: targetId } : extra;
}

async function loadSongs() {
  songs = await rpc("my_songs", params());
}

async function act(fn) {
  try { await fn(); } catch (e) {
    toast(e.message, "error");
    if (e.isAuth) start();
  }
}

// ---------------------------------------------------------------------
function render() {
  const unplayed = songs.filter((s) => !s.played).length;
  const min = CONFIG.MIN_SONGS;
  const done = unplayed >= min;
  const joker = songs.find((s) => s.is_joker);
  const bluffs = songs.filter((s) => s.is_bluff).length;
  const maxBluffs = maxPlotTwists(songs.length);

  const q = h("input", { type: "search", placeholder: "Titel und/oder Interpret, z. B. „Mr. Brightside Killers“", autocomplete: "off" });
  q.value = lastQuery;
  const resultList = h("ul", { class: "songs" });
  const status = h("p", { class: "hint" });
  resultList.replaceChildren(...results.map((t) => resultRow(t)));
  let timer;
  q.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => runSearch(q.value, resultList, status), 900);
  });
  q.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { clearTimeout(timer); runSearch(q.value, resultList, status); }
  });

  fill(app,
    targetId ? h("div", { class: "testbanner" }, "Admin-Modus: Du bearbeitest die Liste eines anderen Kontos.") : null,
    me.is_test ? h("div", { class: "testbanner" }, "Testkonto: Diese Liste wird nur in Testspielen benutzt.") : null,
    me.role === "admin" && !targetId ? h("div", { class: "testbanner" }, "Du bist als Admin eingeloggt. Der Admin spielt nicht mit; für deine eigene Liste mit deinem Spielerkonto einloggen.") : null,

    h("div", { class: "card" },
      h("h2", {}, done ? "Deine Liste ist bereit 🎉" : `Noch ${min - unplayed} Songs bis ${min}`),
      h("div", { class: `progress ${done ? "done" : ""}` }, h("div", { style: `width:${Math.min(100, (unplayed / min) * 100)}%` })),
      h("p", { class: "hint" },
        `${unplayed} ungespielte Songs`, songs.length > unplayed ? ` · ${songs.length - unplayed} schon gespielt` : "",
        ` · Guilty Pleasure: ${joker ? "gesetzt" : "fehlt noch"} · Plot Twists: ${bluffs}/${maxBluffs}`,
        bluffs > maxBluffs ? h("b", { style: "color:var(--bad, #ff5f6d)" }, ` – zu viele für ${songs.length} Songs, bitte bei einem den Plot Twist wegnehmen`) : null),
      h("details", {},
        h("summary", {}, "Wie funktioniert das?"),
        h("ul", { class: "hint" },
          h("li", {}, `Such dir mindestens ${min} Songs, die zu dir passen. Das andere Team muss später erraten, dass sie von dir sind.`),
          h("li", {}, "Mit ▶ hörst du kurz rein, damit du die richtige Version erwischst."),
          h("li", {}, "😳 Guilty Pleasure (genau einer): ein Song, den du heimlich liebst, für den du dich aber ein bisschen schämst – den niemand von dir erwarten würde. Erkennt das andere Team trotzdem, dass er von dir ist, zählt er doppelt. Er macht das Raten schwerer und die Auflösung lustiger."),
          h("li", {}, `🔀 Plot Twist (freiwillig, 1 pro ${PLOT_TWIST_EVERY} Songs in deiner Liste, bei ${CONFIG.MIN_SONGS} Songs also ${maxPlotTwists(CONFIG.MIN_SONGS)}): ein Song, den du wirklich magst, den dir aber niemand zutrauen würde, weil er überhaupt nicht nach dir klingt. Ziel: das andere Team auf die falsche Fährte locken. Ordnet es ihn falsch zu, bekommt dein Team 1 Karte. Durchschaut es den Plot Twist, bekommt es die Karte und zusätzlich 1 Chip.`),
          h("li", {}, "📖 Anekdote (freiwillig): Über 📖 kannst du zu einem Song eine kurze Geschichte schreiben. Im Spiel sieht das andere Team, dass es eine Anekdote gibt, und bekommt eine Belohnung, wenn es sie errät."),
          h("li", {}, "Alles wird sofort gespeichert. Du kannst jederzeit wiederkommen und weitermachen."),
          h("li", {}, "Alle Spielregeln: ", h("a", { href: "../regeln/" }, "📖 Spielregeln (auch als PDF)")),
          h("li", {}, "Schon gespielte Songs kommen nicht wieder dran. Für die nächste Runde brauchst du wieder genug ungespielte."),
        ),
      ),
    ),

    h("div", { class: "card" },
      h("h2", {}, "Songs suchen"),
      q, status, resultList,
    ),

    h("div", { class: "card" },
      h("h2", {}, `Deine Liste (${songs.length})`),
      songs.length ? h("ul", { class: "songs" }, songs.map(songRow)) : h("p", { class: "empty" }, "Noch keine Songs. Such oben nach deinem ersten!"),
    ),

    !targetId ? passwordCard() : null,
  );
  if (firstRender) { q.focus(); firstRender = false; }
}

async function runSearch(text, list, status) {
  lastQuery = text;
  if (text.trim().length < 3) { results = []; list.replaceChildren(); status.textContent = ""; return; }
  status.textContent = "Suche …";
  const mySeq = ++searchSeq;
  try {
    const found = await searchSpotify(text);
    if (mySeq !== searchSeq) return;
    results = found;
    status.textContent = results.length ? "" : "Nichts gefunden. Probier Titel plus Interpret.";
    list.replaceChildren(...results.map((t) => resultRow(t)));
  } catch (e) {
    status.textContent = e.message;
    if (/angemeldet/i.test(e.message)) start();
  }
}

function resultRow(t) {
  const inList = songs.some((s) => s.spotify_id === t.spotify_id);
  const li = h("li", {},
    t.cover_url ? h("img", { class: "cover", src: t.cover_url, alt: "" }) : h("div", { class: "cover" }),
    h("div", { class: "meta" }, h("b", {}, t.title), h("small", {}, `${t.artist}${t.year ? " · " + t.year : ""}${t.album ? " · " + t.album : ""}`)),
    h("button", { class: "icon", title: "Reinhören", onclick: () => togglePreview(li, t) }, "▶"),
    inList
      ? h("button", { class: "icon", title: "Schon in deiner Liste", disabled: true }, "✓")
      : h("button", { class: "icon okb", title: "Hinzufügen", onclick: () => act(async () => {
          songs = await rpc("add_song", params({ p_song: t }));
          toast(`„${t.title}“ hinzugefügt`);
          render();
        }) }, "+"),
  );
  return li;
}

function songRow(s) {
  const li = h("li", { class: s.played ? "played" : "" },
    s.cover_url ? h("img", { class: "cover", src: s.cover_url, alt: "" }) : h("div", { class: "cover" }),
    h("div", { class: "meta" },
      h("b", {}, s.title,
        s.is_joker ? h("span", { class: "badge joker" }, "Guilty Pleasure") : null,
        s.is_bluff ? h("span", { class: "badge bluff" }, "Plot Twist") : null,
        s.anecdote ? h("span", { class: "badge anecdote" }, "Anekdote") : null,
        s.played ? h("span", { class: "badge played" }, "schon gespielt") : null),
      h("small", {}, s.artist + (s.year ? " · " + s.year : "") + (s.album ? " · " + s.album : "")),
      s.anecdote ? h("small", { class: "anecdote-text" }, "📖 " + s.anecdote) : null,),
    h("button", { class: "icon", title: "Reinhören", onclick: () => togglePreview(li, s) }, "▶"),
    h("button", { class: `icon ${s.is_joker ? "on" : ""}`, title: "Guilty Pleasure (genau einer)",
      onclick: () => setFlag(s, s.is_joker ? "none" : "joker") }, "😳"),
    h("button", { class: `icon ${s.is_bluff ? "on" : ""}`, title: "Plot Twist (1 pro 7 Songs)",
      onclick: () => setFlag(s, s.is_bluff ? "none" : "bluff") }, "🔀"),
    h("button", { class: `icon ${s.anecdote ? "on" : ""}`, title: "Anekdote (freiwillig)", onclick: () => editAnecdote(s) }, "📖"),
    h("button", { class: "icon", title: "Entfernen", onclick: async () => {
      if (!(await confirmDialog("Song entfernen?", `„${s.title}“ aus der Liste entfernen?`, { ok: "Entfernen", danger: true }))) return;
      act(async () => { songs = await rpc("remove_song", params({ p_song_id: s.id })); render(); });
    } }, "🗑"),
  );
  return li;
}

// Anekdote bearbeiten: kurze Geschichte zum Song, die das andere Team erraten kann.
function editAnecdote(s) {
  const ta = h("textarea", { rows: 4, maxlength: 500, placeholder: "z. B. Lief, als ich mir beim Skifahren das Bein gebrochen habe." });
  ta.value = s.anecdote || "";
  const count = h("small", { class: "muted" });
  const upd = () => (count.textContent = `${ta.value.length}/500`);
  ta.addEventListener("input", upd); upd();
  const saveIt = (text) => act(async () => {
    songs = await rpc("set_song_anecdote", params({ p_song_id: s.id, p_text: text }));
    close(); render();
    toast(text.trim() ? "Anekdote gespeichert" : "Anekdote gelöscht");
  });
  const close = modal(`📖 Anekdote zu „${s.title}“`, h("div", {},
    h("p", { class: "hint" }, "Freiwillig: Eine kurze Geschichte, die du mit dem Song verbindest. Im Spiel sieht das ratende Team, dass es eine Anekdote gibt, und darf sie nach der Auflösung erraten. Verrate darin am besten nicht zu offensichtlich, dass es um dich geht."),
    ta, count,
    h("div", { class: "row", style: "justify-content:flex-end;margin-top:12px" },
      s.anecdote ? h("button", { class: "badb", onclick: () => saveIt("") }, "Löschen") : null,
      h("button", { class: "ghost", onclick: () => close() }, "Abbrechen"),
      h("button", { class: "primary", onclick: () => saveIt(ta.value) }, "Speichern"))));
  ta.focus();
}

function setFlag(s, flag) {
  // Vorab prüfen, damit die Meldung den aktuellen Namen trägt (die Datenbank prüft trotzdem).
  const maxB = maxPlotTwists(songs.length);
  if (flag === "bluff" && songs.filter((x) => x.is_bluff).length >= maxB) {
    toast(`Bei ${songs.length} Songs sind höchstens ${maxB} Plot Twist${maxB > 1 ? "s" : ""} erlaubt (1 pro ${PLOT_TWIST_EVERY} Songs). Nimm erst bei einem anderen den Plot Twist weg oder füge mehr Songs hinzu.`, "error");
    return;
  }
  act(async () => {
    songs = await rpc("set_song_flag", params({ p_song_id: s.id, p_flag: flag }));
    render();
  });
}

// Vorschau: Spotify-Embed unter der Zeile. Ohne Spotify-Login spielt es
// ca. 30 Sekunden. Zusätzlich ein Knopf für die Apple-Vorschau.
function togglePreview(li, t) {
  const next = li.nextElementSibling;
  if (next?.classList.contains("preview")) {
    next.remove();
    stopAudio();
    openPreview = null;
    return;
  }
  document.querySelectorAll("li.preview").forEach((n) => n.remove());
  stopAudio();
  openPreview = t.spotify_id;
  const appleBtn = h("button", { class: "small", onclick: async () => {
    appleBtn.disabled = true;
    appleBtn.textContent = "Suche Apple-Vorschau …";
    const url = t.preview_url || (await applePreview(t.title, t.artist));
    if (!url) { appleBtn.textContent = "Keine Apple-Vorschau gefunden"; return; }
    stopAudio();
    audio = new Audio(url);
    audio.play();
    appleBtn.textContent = "Apple-Vorschau läuft";
  } }, "Spielt nicht? Apple-Vorschau");
  li.after(h("li", { class: "preview", style: "display:block" },
    h("iframe", {
      class: "embed", height: "80", loading: "lazy",
      allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
      src: `https://open.spotify.com/embed/track/${t.spotify_id}?utm_source=generator&theme=0`,
    }),
    appleBtn,
  ));
}
function stopAudio() { if (audio) { audio.pause(); audio = null; } }

function passwordCard() {
  const oldP = h("input", { type: "password", autocomplete: "current-password" });
  const newP = h("input", { type: "password", autocomplete: "new-password" });
  const msg = h("p", { class: "hint" });
  return h("details", { class: "card" },
    h("summary", {}, "Passwort ändern"),
    h("label", {}, "Altes Passwort"), oldP,
    h("label", {}, "Neues Passwort (mind. 6 Zeichen)"), newP,
    h("div", { class: "row", style: "margin-top:12px" },
      h("button", { class: "secondary", onclick: () => act(async () => {
        await rpc("change_password", { p_old: oldP.value, p_new: newP.value });
        oldP.value = newP.value = "";
        msg.textContent = "Passwort geändert.";
      }) }, "Ändern")),
    msg,
  );
}
