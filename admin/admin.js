// =====================================================================
//  Admin-Seite mit drei Bereichen (Menü oben, Adresse endet auf #…):
//    #uebersicht  Dashboard: Spiel starten, laufende Spiele, Spielerstatus
//    #konten      Konten anlegen, Passwörter, Listen ansehen
//    #test        Testkonten und Testdaten
// ---------------------------------------------------------------------
//  Nur der Admin-Account kommt hier rein (die Datenbank prüft das bei
//  jedem Aufruf zusätzlich, siehe _require_admin in schema.sql).
//
//  Passwörter werden in der Datenbank nur verschlüsselt gespeichert.
//  Deshalb sieht man ein Passwort nur direkt nach dem Anlegen oder
//  Zurücksetzen – dann gleich kopieren und verschicken.
// =====================================================================
import { CONFIG } from "../assets/config.js";
import {
  rpc, h, fill, toast, currentAccount, renderLogin, renderUserBar, randomPassword, searchSpotify,
  modal, confirmDialog, songListView,
} from "../assets/api.js";
import { TEST_PLAYERS, TEST_SONG_QUERIES } from "./testdata.js";
import { maxPlotTwists, DECOY_USERNAME } from "../spielen/logic.js";
import { DECOY_QUERIES } from "./decoydata.js";

const app = document.getElementById("app");
const userbar = document.getElementById("userbar");
const ANLEGEN_URL = new URL("../anlegen/", location.href).href;
const REGELN_URL = new URL("../regeln/", location.href).href;
const SPIELEN_URL = new URL("../spielen/", location.href).href;
const SECTIONS = ["uebersicht", "konten", "test"];

let me = null;
let accounts = [];
let games = [];
let revealed = new Set(); // Konten, deren Songs du in dieser Sitzung schon ansehen wolltest
let lastInvite = null; // { name, username, password }
let testLogText = "";  // Fortschritt/Ergebnis von „Testspieler erzeugen“

start();

window.addEventListener("hashchange", () => { if (me) { renderUserBar(userbar, me, () => start(), section()); render(); } });

function section() {
  const s = location.hash.slice(1);
  return SECTIONS.includes(s) ? s : "uebersicht";
}

async function start() {
  me = null;
  try { me = await currentAccount(); } catch (e) {
    app.replaceChildren(h("p", { class: "error" }, "Keine Verbindung zur Datenbank: " + e.message));
    return;
  }
  if (!me || me.role !== "admin") {
    me = null;
    renderUserBar(userbar, null);
    renderLogin(app, { title: "Admin-Login", requireAdmin: true, onLogin: () => start() });
    return;
  }
  renderUserBar(userbar, me, () => start(), section());
  await reload();
}

async function reload() {
  try {
    [accounts, games] = await Promise.all([rpc("admin_list_accounts"), rpc("game_list")]);
    render();
  } catch (e) {
    toast(e.message, "error");
    if (e.isAuth) start();
  }
}

async function act(fn) {
  try { await fn(); } catch (e) {
    toast(e.message, "error");
    if (e.isAuth) start();
  }
}

function inviteText(inv) {
  return `Hallo ${inv.name}! Für „Wer hört denn sowas?“ legst du hier deine Songliste an:\n` +
    `${ANLEGEN_URL}\n\nBenutzername: ${inv.username}\nPasswort: ${inv.password}\n\n` +
    `Bitte mindestens ${CONFIG.MIN_SONGS} Songs aussuchen, die zu dir passen, und niemandem deine Liste zeigen.\n` +
    `Die Spielregeln (immer aktuell, auch als PDF): ${REGELN_URL}\n\nViel Spaß!`;
}

function slugify(name) {
  return name.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9._-]+/g, "").slice(0, 32);
}

// ---------------------------------------------------------------------
function render() {
  const views = { uebersicht: viewOverview, konten: viewAccounts, test: viewTest };
  fill(app, ...views[section()]());
}

const realPlayers = () => accounts.filter((a) => a.role === "player" && !a.is_test && a.username !== DECOY_USERNAME);
const decoyAccount = () => accounts.find((a) => a.username === DECOY_USERNAME);
const testPlayers = () => accounts.filter((a) => a.role === "player" && a.is_test);
const unplayedOf = (a) => a.song_count - a.played_count;

// ---- Übersicht ------------------------------------------------------
function viewOverview() {
  const players = realPlayers();
  const ready = players.filter((a) => unplayedOf(a) >= CONFIG.MIN_SONGS).length;
  const running = games.filter((g) => g.status === "running");
  return [
    h("div", { class: "pagehead" }, h("h1", {}, `Hallo ${me.display_name}!`),
      h("button", { class: "ghost small", onclick: () => act(reload) }, "↻ Aktualisieren")),
    h("div", { class: "actions" },
      h("a", { class: "action main", href: SPIELEN_URL }, h("div", { class: "big" }, "🎲"), h("b", {}, "Neues Spiel starten"),
        h("small", {}, "Teams einteilen, Regeln einstellen, los geht's.")),
      h("a", { class: "action", href: `${SPIELEN_URL}?test=1` }, h("div", { class: "big" }, "🧪"), h("b", {}, "Testspiel"),
        h("small", {}, "Mit den Testkonten alles allein ausprobieren.")),
      h("a", { class: "action", href: "#konten" }, h("div", { class: "big" }, "➕"), h("b", {}, "Person einladen"),
        h("small", {}, "Konto anlegen und Zugangsdaten verschicken.")),
    ),
    h("div", { class: "tiles" },
      tile(`${ready} / ${players.length}`, `Personen spielbereit (mind. ${CONFIG.MIN_SONGS} ungespielte Songs)`),
      tile(players.reduce((n, a) => n + a.song_count, 0), "Songs in allen Listen"),
      tile(running.length, running.length === 1 ? "laufendes Spiel" : "laufende Spiele"),
    ),
    running.length ? h("div", { class: "card" },
      h("h2", {}, "Laufende Spiele"),
      h("table", {}, h("tbody", {}, running.map((g) => h("tr", {},
        h("td", {}, new Date(g.updated_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })),
        h("td", {}, g.is_test ? h("span", { class: "badge test" }, "Test") : ""),
        h("td", {}, (g.teams || []).map((t, i) => `${t.name}: ${g.score?.[i]?.cards ?? 0} Karten`).join(" · ")),
        h("td", { style: "text-align:right" }, h("a", { href: `${SPIELEN_URL}?spiel=${g.id}` }, h("button", { class: "secondary small" }, "Fortsetzen")))))))) : null,
    spotifyStatusCard(),
    h("div", { class: "card" },
      h("h2", {}, "Wer ist bereit?"),
      h("p", { class: "hint" }, "Hier siehst du nur Zahlen. Klick auf eine Person, um (nach Rückfrage) ihre Songs zu sehen."),
      players.length
        ? h("div", { class: "playerstatus" }, players.map((a) => {
            const u = unplayedOf(a), ok = u >= CONFIG.MIN_SONGS;
            return h("div", { class: "pstat", onclick: () => showSongs(a) },
              h("div", { class: "row" }, h("b", {}, a.display_name), h("span", { class: `badge ${ok ? "ok" : ""}` }, ok ? "bereit" : `${u}/${CONFIG.MIN_SONGS}`)),
              h("div", { class: `progress ${ok ? "done" : ""}` }, h("div", { style: `width:${Math.min(100, (u / CONFIG.MIN_SONGS) * 100)}%` })),
              h("div", { class: "hint" }, `${a.joker_count ? "Guilty Pleasure ✓" : "Guilty Pleasure fehlt"} · Plot Twists ${a.bluff_count}/${maxPlotTwists(a.song_count)} · zuletzt da: ${fmtDate(a.last_login)}`));
          }))
        : h("p", { class: "empty" }, "Noch niemand eingeladen. ", h("a", { href: "#konten" }, "Jetzt Konten anlegen")),
    ),
  ];
}

// Eine einzelne Test-Suche bei Spotify: geht die Suche, oder wie lange sperrt Spotify noch?
let spotifyStatusText = "";
function spotifyStatusCard() {
  const out = h("p", {}, spotifyStatusText);
  return h("div", { class: "card" },
    h("h2", {}, "🎧 Spotify-Suche"),
    h("div", { class: "row" },
      h("button", { class: "secondary", onclick: async (e) => {
        e.target.disabled = true;
        out.textContent = "Prüfe …";
        try {
          await searchSpotify("Mr. Brightside Killers", { force: true });
          spotifyStatusText = "✅ Die Suche funktioniert.";
        } catch (err) {
          if (err.rateLimited && err.retryAfter) {
            const until = new Date(Date.now() + err.retryAfter * 1000);
            const hrs = Math.floor(err.retryAfter / 3600), min = Math.ceil((err.retryAfter % 3600) / 60);
            spotifyStatusText = `⛔ Spotify sperrt noch ${hrs ? `${hrs} Std. ` : ""}${min} Min., also bis etwa ${until.toLocaleString("de-DE", { weekday: "short", hour: "2-digit", minute: "2-digit" })} Uhr${err.quotaReason === "QUOTA_EXCEEDED" ? " (Kontingent aufgebraucht)" : err.quotaReason === "RATE_LIMITED" ? " (kurz zu viele Anfragen)" : ""}.`;
          } else if (err.rateLimited) {
            spotifyStatusText = "⛔ Spotify sperrt noch. Wie lange, verrät erst die neue Suchfunktion (Edge Function aus dem Repo neu einspielen, siehe Anleitung).";
          } else spotifyStatusText = "⚠️ " + err.message;
        }
        out.textContent = spotifyStatusText;
        e.target.disabled = false;
      } }, "Jetzt prüfen (1 Suche)"),
      h("span", { class: "hint" }, "Zeigt, ob die Suche geht oder bis wann Spotify uns gesperrt hat.")),
    out);
}

function tile(num, label) {
  return h("div", { class: "tile" }, h("div", { class: "num" }, num), h("div", { class: "lbl" }, label));
}

const fmtDate = (d) => (d ? new Date(d).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "nie");

// ---- Konten ---------------------------------------------------------
function viewAccounts() {
  const admins = accounts.filter((a) => a.role === "admin");
  return [
    h("div", { class: "pagehead" }, h("h1", {}, "Konten")),
    h("div", { class: "grid2" }, createCard(), inviteCard()),
    h("div", { class: "card" },
      h("h2", {}, `Spielerinnen und Spieler (${realPlayers().length})`),
      accountTable(realPlayers()),
    ),
    h("div", { class: "card" }, h("h2", {}, "Admin"), accountTable(admins)),
    decoyCard(),
    yearCard(),
  ];
}

// ---- Standardliste für den Bluff-Modus ---------------------------------
// Ein eigenes Konto „standardliste“, das nicht mitspielt. Seine Songs kommen
// im Bluff-Modus als Fremdsongs dran. Angezeigt werden nur Zahlen.
let decoyLogText = "";
const DECOY_PROGRESS = "whds_decoy_query_index_v2";
const DECOY_BATCH = 60;      // höchstens so viele Spotify-Suchen pro Klick
function decoyCard() {
  const acc = decoyAccount();
  const log = h("p", { class: "hint" }, decoyLogText);
  const next = Number(localStorage.getItem(DECOY_PROGRESS) || 0);
  return h("div", { class: "card" },
    h("h2", {}, "🎭 Standardliste (Bluff-Modus)"),
    h("p", { class: "hint" }, "Songs, die niemandem gehören: bekannte Hits und zufällige unbekannte Songs aus allen Genres. Im Spielmodus Bluff kommen sie ab und zu dran, und das ratende Team muss erkennen, dass der Song niemandem gehört. Die Liste spielt nicht mit und taucht nirgends als Person auf. Es werden nur Zahlen angezeigt, damit du die Songs nicht kennst."),
    h("p", {}, acc ? `Die Standardliste hat ${acc.song_count} Songs.` : "Noch keine Standardliste angelegt."),
    h("div", { class: "row" },
      h("button", { class: "secondary", onclick: (e) => act(() => fillDecoy(e.target, log, false)) },
        acc ? "Songs der Testkonten dazukopieren" : "Standardliste anlegen (mit den Songs der Testkonten)"),
      acc && next < DECOY_QUERIES.length ? h("button", { onclick: (e) => act(() => fillDecoy(e.target, log, true)) },
        `Weitere Songs bei Spotify suchen (${Math.min(DECOY_BATCH, DECOY_QUERIES.length - next)} Suchen, ${next}/${DECOY_QUERIES.length} erledigt)`) : null),
    h("p", { class: "hint" }, "Das Kopieren braucht keine Spotify-Suche. Die zusätzlichen Songs werden langsam gesucht (ca. 2 Sekunden pro Song), damit Spotify nicht sperrt. Am besten an verschiedenen Tagen je einmal drücken."),
    log);
}

async function fillDecoy(btn, log, withSearch) {
  btn.disabled = true;
  let added = 0, stopped = false;
  try {
    let acc = decoyAccount();
    if (!acc) {
      acc = await rpc("admin_create_account", {
        p_username: DECOY_USERNAME, p_display_name: "Standardliste", p_password: randomPassword(16), p_is_test: false,
      });
    }
    let songs = await rpc("my_songs", { p_account_id: acc.id });
    const have = new Set(songs.map((s) => s.spotify_id));
    const add = async (t) => {
      if (have.has(t.spotify_id) || songs.length >= 500) return;
      const { spotify_id, title, artist, album, cover_url, preview_url, year } = t;
      songs = await rpc("add_song", { p_song: { spotify_id, title, artist, album, cover_url, preview_url, year }, p_account_id: acc.id });
      have.add(t.spotify_id); added++;
    };
    if (!withSearch) {
      // Songs aller Testkonten kopieren (ohne Spotify).
      for (const t of testPlayers()) {
        log.textContent = `Kopiere Songs von ${t.display_name} …`;
        for (const s of await rpc("my_songs", { p_account_id: t.id })) await add(s);
      }
    } else {
      let i = Number(localStorage.getItem(DECOY_PROGRESS) || 0);
      const end = Math.min(DECOY_QUERIES.length, i + DECOY_BATCH);
      for (; i < end; i++) {
        log.textContent = `Suche ${i + 1}/${DECOY_QUERIES.length} … (${added} neu)`;
        try {
          const { q, random } = DECOY_QUERIES[i];
          const r = await searchSpotify(q);
          if (random) {
            // Zufällige unbekannte Songs: zwei beliebige aus den Treffern.
            const picks = [...r].sort(() => Math.random() - 0.5).slice(0, 2);
            for (const t of picks) await add(t);
          } else if (r[0]) await add(r[0]);
        } catch (e) {
          if (e.rateLimited) { stopped = true; break; }
          console.warn("[standardliste]", e);
        }
        localStorage.setItem(DECOY_PROGRESS, String(i + 1));
        await new Promise((r) => setTimeout(r, 1800));
      }
    }
    decoyLogText = stopped
      ? `Angehalten, Spotify bremst gerade. ${added} Songs dazugekommen. Später einfach weitermachen.`
      : `Fertig: ${added} Songs dazugekommen, jetzt ${songs.length} auf der Standardliste.`;
    log.textContent = decoyLogText;
    await reload();
  } finally {
    btn.disabled = false;
  }
}

// ---- Erscheinungsjahre nachtragen ------------------------------------
// Songs, die vor dem 18.12.2026 angelegt wurden, haben noch kein Jahr.
// Sucht sie bei Spotify erneut und speichert das Jahr des Albums.
// Zeigt nur Zahlen, keine Songs (du spielst ja selbst mit).
let yearLogText = "";
const YEAR_PAUSE = 1500; // ms zwischen zwei Spotify-Suchen
function yearCard() {
  const log = h("p", { class: "hint" }, yearLogText);
  return h("div", { class: "card" },
    h("h2", {}, "📅 Erscheinungsjahre nachtragen"),
    h("p", { class: "hint" }, "Neue Songs bekommen das Jahr automatisch. Für ältere Songs sucht dieser Knopf das Jahr bei Spotify (dauert etwa 3 Sekunden pro Song, damit Spotify nicht bremst). Es werden nur Zahlen angezeigt, keine Songs. Vorher muss das SQL-Update 2026-12-18_jahr.sql eingespielt sein."),
    h("button", { class: "secondary", onclick: (e) => act(() => fillYears(e.target, log)) }, "Jahre nachtragen"),
    log);
}

const normText = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ß]+/g, " ").trim();

async function findYear(song) {
  const artist = song.artist.split(",")[0];
  // Höchstens zwei Suchen pro Song, mit Pause, damit Spotify nicht bremst.
  const queries = [`track:${song.title} artist:${artist}`, `${song.title} ${artist}`];
  let fallback = null;
  for (const [i, q] of queries.entries()) {
    if (i) await new Promise((r) => setTimeout(r, YEAR_PAUSE));
    const res = await searchSpotify(q);
    const exact = res.find((t) => t.spotify_id === song.spotify_id);
    if (exact) return exact.year || null;
    // Sonst: gleicher Titel, gleicher Interpret und gleiches Album (andere ID derselben Aufnahme).
    fallback = fallback || res.find((t) => normText(t.title) === normText(song.title)
      && normText(t.artist) === normText(song.artist) && normText(t.album) === normText(song.album))?.year;
  }
  return fallback || null;
}

async function fillYears(btn, log) {
  btn.disabled = true;
  let done = 0, missing = 0, failed = 0;
  try {
    for (const a of accounts) {
      const songs = await rpc("my_songs", { p_account_id: a.id });
      if (songs.length && !("year" in songs[0])) {
        throw new Error("Erst das SQL-Update supabase/updates/2026-12-18_jahr.sql in Supabase einspielen.");
      }
      const todo = songs.filter((s) => !s.year);
      for (const [i, s] of todo.entries()) {
        log.textContent = `${a.display_name}: ${i + 1}/${todo.length} … (bisher ${done} Jahre ergänzt)`;
        try {
          const year = Number(await findYear(s));
          if (year >= 1800 && year <= 2100) {
            await rpc("set_song_year", { p_song_id: s.id, p_year: year, p_account_id: a.id });
            done++;
          } else missing++;
        } catch (e) {
          if (e.rateLimited) {
            yearLogText = `Angehalten: Spotify bremst gerade. ${done} Jahre ergänzt. Bitte in einer Stunde nochmal drücken, es geht dann bei den fehlenden Songs weiter.`;
            log.textContent = yearLogText;
            toast("Spotify bremst gerade, Jahre nachtragen angehalten.", "error");
            return;
          }
          console.warn("[jahr]", e); failed++;
        }
        await new Promise((r) => setTimeout(r, YEAR_PAUSE));
      }
    }
    yearLogText = `Fertig: ${done} Jahre ergänzt${missing ? `, bei ${missing} Songs nichts gefunden` : ""}${failed ? `, ${failed} Fehler (einfach nochmal drücken)` : ""}.`;
    log.textContent = yearLogText;
    toast("Jahre nachgetragen");
  } finally {
    btn.disabled = false;
  }
}

// ---- Testmodus -------------------------------------------------------
function viewTest() {
  const tests = testPlayers();
  return [
    h("div", { class: "pagehead" }, h("h1", {}, "Testmodus")),
    h("div", { class: "card" },
      h("p", {}, "Testkonten tauchen nur in Testspielen auf. Echte Listen bleiben unberührt, und die „gespielt“-Markierungen der Testkonten lassen sich jederzeit zurücksetzen."),
      h("div", { class: "row" },
        h("a", { href: `${SPIELEN_URL}?test=1` }, h("button", { class: "primary" }, "🧪 Testspiel starten")),
        h("span", { class: "muted" }, "Zum Testen der Anlegen-Seite: unter Konten ein Konto mit Haken „Testkonto“ anlegen und in einem privaten Fenster einloggen.")),
    ),
    h("div", { class: "card" },
      h("h2", {}, `Testkonten (${tests.length})`),
      accountTable(tests),
      testDataTools(tests),
    ),
  ];
}

// Songs einer Person zeigen – bei echten Mitspielern erst nach Rückfrage,
// weil du ja selbst mitspielst.
async function showSongs(a) {
  if (!a.is_test && !revealed.has(a.id)) {
    const ok = await confirmDialog(`Songs von ${a.display_name} ansehen?`,
      "Du spielst selbst mit. Wenn du die Liste siehst, weißt du, welche Songs von dieser Person sind – inklusive Guilty Pleasure und Plot Twists. Willst du das wirklich?",
      { ok: "Ja, anzeigen", cancel: "Lieber nicht" });
    if (!ok) return;
    revealed.add(a.id);
  }
  try {
    const songs = await rpc("my_songs", { p_account_id: a.id });
    const unplayed = songs.filter((s) => !s.played).length;
    modal(`Songs von ${a.display_name}`, h("div", {},
      h("p", { class: "hint" }, `${songs.length} Songs, davon ${unplayed} ungespielt.`),
      songListView(songs),
      h("div", { class: "row", style: "margin-top:12px" },
        h("a", { href: `${ANLEGEN_URL}?konto=${a.id}` }, h("button", { class: "small" }, "✏️ Liste bearbeiten")))),
    { wide: true });
  } catch (e) { toast(e.message, "error"); }
}

function createCard() {
  const name = h("input", { type: "text", placeholder: "z. B. Anna" });
  const user = h("input", { type: "text", placeholder: "z. B. anna", autocapitalize: "none" });
  const pass = h("input", { type: "text", value: randomPassword() });
  const isTest = h("input", { type: "checkbox" });
  let userTouched = false;
  user.addEventListener("input", () => (userTouched = true));
  name.addEventListener("input", () => { if (!userTouched) user.value = slugify(name.value); });

  return h("div", { class: "card" },
    h("h2", {}, "Neues Konto"),
    h("label", {}, "Name (so sehen ihn alle im Spiel)"), name,
    h("label", {}, "Benutzername (zum Einloggen)"), user,
    h("label", {}, "Passwort"),
    h("div", { class: "row" }, h("div", { class: "grow" }, pass),
      h("button", { class: "small", onclick: () => (pass.value = randomPassword()) }, "Neu würfeln")),
    h("label", {}, isTest, " Testkonto (nur für Testspiele)"),
    h("div", { style: "margin-top:12px" },
      h("button", { class: "primary", onclick: () => act(async () => {
        const acc = await rpc("admin_create_account", {
          p_username: user.value, p_display_name: name.value, p_password: pass.value, p_is_test: isTest.checked,
        });
        lastInvite = { name: acc.display_name, username: acc.username, password: pass.value };
        toast(`Konto für ${acc.display_name} angelegt`);
        await reload();
      }) }, "Konto anlegen")),
  );
}

function inviteCard() {
  if (!lastInvite) {
    return h("div", { class: "card" },
      h("h2", {}, "Zugangsdaten verschicken"),
      h("p", { class: "muted" }, "Nach dem Anlegen oder Zurücksetzen eines Passworts erscheint hier ein fertiger Text zum Kopieren. Das Passwort ist danach nicht mehr einsehbar."));
  }
  const text = inviteText(lastInvite);
  return h("div", { class: "card" },
    h("h2", {}, `Zugangsdaten für ${lastInvite.name}`),
    h("textarea", { rows: "8", readonly: true }, text),
    h("div", { class: "row", style: "margin-top:8px" },
      h("button", { class: "secondary", onclick: async () => {
        await navigator.clipboard.writeText(text);
        toast("Kopiert");
      } }, "Text kopieren"),
      h("button", { class: "ghost", onclick: () => { lastInvite = null; render(); } }, "Ausblenden")),
  );
}

function accountTable(list) {
  if (!list.length) return h("p", { class: "empty" }, "Noch keine.");
  const fmt = (d) => (d ? new Date(d).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "nie");
  return h("div", { style: "overflow-x:auto" }, h("table", {},
    h("thead", {}, h("tr", {},
      ["Name", "Benutzer", "Songs", "ungespielt", "Guilty P.", "Plot Twists", "Letzter Login", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, list.map((a) => {
      const unplayed = a.song_count - a.played_count;
      return h("tr", {},
        h("td", {}, a.role === "player" ? h("button", { class: "linkbtn", title: "Songs ansehen", onclick: () => showSongs(a) }, a.display_name) : h("b", {}, a.display_name)),
        h("td", {}, a.username),
        h("td", {}, a.song_count),
        h("td", {}, a.role === "admin" ? "" : h("span", { class: `badge ${unplayed >= CONFIG.MIN_SONGS ? "ok" : ""}` }, unplayed)),
        h("td", {}, a.joker_count ? "✓" : ""),
        h("td", {}, a.bluff_count || ""),
        h("td", {}, fmt(a.last_login)),
        h("td", { style: "white-space:nowrap" },
          a.role === "player" ? h("button", { class: "small", onclick: () => showSongs(a) }, "👁 Songs") : null, " ",
          h("button", { class: "small", onclick: () => resetPassword(a) }, "Passwort neu"), " ",
          a.role === "player" && a.played_count ? h("button", { class: "small", onclick: () => resetPlayed(a) }, "Gespielt zurücksetzen") : null, " ",
          a.role === "player" ? h("button", { class: "small badb", onclick: () => deleteAccount(a) }, "Löschen") : null,
        ),
      );
    })),
  ));
}

async function resetPassword(a) {
  const pw = randomPassword();
  if (!(await confirmDialog("Neues Passwort?", `Neues Passwort für ${a.display_name} setzen? Das alte gilt dann nicht mehr.`, { ok: "Neues Passwort" }))) return;
  act(async () => {
    await rpc("admin_reset_password", { p_account_id: a.id, p_password: pw });
    lastInvite = { name: a.display_name, username: a.username, password: pw };
    if (section() !== "konten") location.hash = "konten"; else render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

async function resetPlayed(a) {
  if (!(await confirmDialog("Zurücksetzen?", `Bei ${a.display_name} alle Songs wieder auf „ungespielt“ setzen?`, { ok: "Zurücksetzen" }))) return;
  act(async () => {
    const n = await rpc("admin_reset_played", { p_account_id: a.id });
    toast(`${n} Songs zurückgesetzt`);
    await reload();
  });
}

async function deleteAccount(a) {
  if (!(await confirmDialog("Konto löschen?", `Konto ${a.display_name} mit allen Songs endgültig löschen?`, { ok: "Löschen", danger: true }))) return;
  act(async () => {
    await rpc("admin_delete_account", { p_account_id: a.id });
    toast("Gelöscht");
    await reload();
  });
}

// ---------------------------------------------------------------------
//  Testdaten: legt 7 Testspieler an (falls nicht vorhanden) und füllt
//  ihre Listen mit bekannten Songs. Einige Songs bekommen absichtlich
//  zwei Personen, damit die Regel „ein Song, mehrere Personen“ testbar
//  ist. Jede Person bekommt 1 Guilty Pleasure, 1 Plot Twist und 2 Anekdoten.
// ---------------------------------------------------------------------
function testDataTools(tests) {
  const log = h("p", { class: "hint" }, testLogText);
  return h("div", {},
    h("h3", {}, "Werkzeuge"),
    h("div", { class: "row" },
      h("button", { class: "secondary", onclick: (e) => act(() => createTestData(e.target, log)) },
        `Testspieler erzeugen (${TEST_PLAYERS.length} Personen mit Songs)`),
      h("button", { onclick: async () => {
        if (!(await confirmDialog("Zurücksetzen?", "Bei allen Testkonten „gespielt“ zurücksetzen?", { ok: "Zurücksetzen" }))) return;
        act(async () => { const n = await rpc("admin_reset_played", { p_account_id: null }); toast(`${n} Songs zurückgesetzt`); await reload(); });
      } }, "Gespielt bei allen Testkonten zurücksetzen"),
      tests.length ? h("button", { class: "badb", onclick: async () => {
        if (!(await confirmDialog("Testkonten löschen?", `Alle ${tests.length} Testkonten löschen?`, { ok: "Löschen", danger: true }))) return;
        act(async () => {
          for (const t of tests) await rpc("admin_delete_account", { p_account_id: t.id });
          toast("Testkonten gelöscht");
          await reload();
        });
      } }, "Alle Testkonten löschen") : null,
    ),
    log,
  );
}

async function createTestData(btn, log) {
  btn.disabled = true;
  try {
    // 1. Songs bei Spotify suchen (jeweils den ersten Treffer nehmen).
    const pool = [];
    for (const [i, q] of TEST_SONG_QUERIES.entries()) {
      log.textContent = `Suche Testsongs … ${i + 1}/${TEST_SONG_QUERIES.length}`;
      const r = await searchSpotify(q);
      if (r[0] && !pool.some((p) => p.spotify_id === r[0].spotify_id)) pool.push(r[0]);
    }
    if (pool.length < 20) throw new Error(`Nur ${pool.length} Testsongs gefunden. Funktioniert die Spotify-Suche?`);

    // 2. Testkonten anlegen bzw. vorhandene wiederverwenden.
    const existing = new Map(accounts.map((a) => [a.username, a]));
    const per = Math.max(CONFIG.MIN_SONGS + 1, Math.floor((pool.length * 1.15) / TEST_PLAYERS.length));
    for (const [i, p] of TEST_PLAYERS.entries()) {
      log.textContent = `Fülle Liste von ${p.name} …`;
      let acc = existing.get(p.username);
      if (!acc) {
        acc = await rpc("admin_create_account", {
          p_username: p.username, p_display_name: p.name, p_password: randomPassword(12), p_is_test: true,
        });
      }
      // Songs reihum verteilen. Die Fenster überlappen leicht, dadurch
      // haben manche Songs zwei Besitzer.
      const start = Math.floor((i * pool.length) / TEST_PLAYERS.length);
      let songs = await rpc("my_songs", { p_account_id: acc.id });
      for (let k = 0; k < per; k++) {
        const t = pool[(start + k) % pool.length];
        if (songs.some((s) => s.spotify_id === t.spotify_id)) continue;
        songs = await rpc("add_song", { p_song: t, p_account_id: acc.id });
      }
      if (!songs.some((s) => s.is_joker)) await rpc("set_song_flag", { p_song_id: songs[0].id, p_flag: "joker", p_account_id: acc.id });
      if (!songs.some((s) => s.is_bluff)) await rpc("set_song_flag", { p_song_id: songs[1].id, p_flag: "bluff", p_account_id: acc.id });
      // Zwei Songs mit Anekdote, damit das Anekdoten-Raten testbar ist.
      for (const k of [2, 3]) {
        if (songs[k] && !songs[k].anecdote) {
          await rpc("set_song_anecdote", { p_song_id: songs[k].id, p_text: `Testanekdote von ${p.name}: Lief auf der Klassenfahrt im Bus rauf und runter.`, p_account_id: acc.id });
        }
      }
    }
    testLogText = `Fertig: ${TEST_PLAYERS.length} Testspieler mit je etwa ${per} Songs.`;
    toast("Testdaten erzeugt");
    await reload();
  } finally {
    btn.disabled = false;
  }
}
