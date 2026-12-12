// =====================================================================
//  Admin-Seite: Konten anlegen und verwalten, Testdaten erzeugen.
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
  rpc, h, toast, currentAccount, renderLogin, renderUserBar, randomPassword, searchSpotify,
} from "../assets/api.js";
import { TEST_PLAYERS, TEST_SONG_QUERIES } from "./testdata.js";

const app = document.getElementById("app");
const userbar = document.getElementById("userbar");
const ANLEGEN_URL = new URL("../anlegen/", location.href).href;

let accounts = [];
let lastInvite = null; // { name, username, password }
let testLogText = "";  // Fortschritt/Ergebnis von „Testspieler erzeugen“

start();

async function start() {
  let me;
  try { me = await currentAccount(); } catch (e) {
    app.replaceChildren(h("p", { class: "error" }, "Keine Verbindung zur Datenbank: " + e.message));
    return;
  }
  if (!me || me.role !== "admin") {
    userbar.replaceChildren();
    renderLogin(app, { title: "Admin-Login", requireAdmin: true, onLogin: () => start() });
    return;
  }
  renderUserBar(userbar, me, () => start());
  await reload();
}

async function reload() {
  try {
    accounts = await rpc("admin_list_accounts");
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
    `Bitte mindestens ${CONFIG.MIN_SONGS} Songs aussuchen, die zu dir passen. Viel Spaß!`;
}

function slugify(name) {
  return name.toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9._-]+/g, "").slice(0, 32);
}

// ---------------------------------------------------------------------
function render() {
  const players = accounts.filter((a) => a.role === "player" && !a.is_test);
  const tests = accounts.filter((a) => a.role === "player" && a.is_test);
  const admins = accounts.filter((a) => a.role === "admin");

  app.replaceChildren(
    h("div", { class: "grid2" }, createCard(), inviteCard()),
    h("div", { class: "card" },
      h("h2", {}, `Spielerinnen und Spieler (${players.length})`),
      accountTable(players),
    ),
    h("div", { class: "card" },
      h("h2", {}, `Testkonten (${tests.length})`),
      h("p", { class: "muted" }, "Testkonten tauchen nur in Testspielen auf. Ihre „gespielt“-Markierungen lassen sich jederzeit zurücksetzen."),
      accountTable(tests),
      testDataTools(tests),
    ),
    h("div", { class: "card" },
      h("h2", {}, "Admin"),
      accountTable(admins),
    ),
  );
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
      ["Name", "Benutzer", "Songs", "ungespielt", "Joker", "Bluffs", "Letzter Login", ""].map((t) => h("th", {}, t)))),
    h("tbody", {}, list.map((a) => {
      const unplayed = a.song_count - a.played_count;
      return h("tr", {},
        h("td", {}, h("b", {}, a.display_name)),
        h("td", {}, a.username),
        h("td", {}, a.song_count),
        h("td", {}, a.role === "admin" ? "" : h("span", { class: `badge ${unplayed >= CONFIG.MIN_SONGS ? "ok" : ""}` }, unplayed)),
        h("td", {}, a.joker_count ? "✓" : ""),
        h("td", {}, a.bluff_count || ""),
        h("td", {}, fmt(a.last_login)),
        h("td", { style: "white-space:nowrap" },
          a.role === "player" ? h("a", { href: `${ANLEGEN_URL}?konto=${a.id}` }, h("button", { class: "small" }, "Liste")) : null, " ",
          h("button", { class: "small", onclick: () => resetPassword(a) }, "Passwort neu"), " ",
          a.role === "player" && a.played_count ? h("button", { class: "small", onclick: () => resetPlayed(a) }, "Gespielt zurücksetzen") : null, " ",
          a.role === "player" ? h("button", { class: "small badb", onclick: () => deleteAccount(a) }, "Löschen") : null,
        ),
      );
    })),
  ));
}

function resetPassword(a) {
  const pw = randomPassword();
  if (!window.confirm(`Neues Passwort für ${a.display_name} setzen? Das alte gilt dann nicht mehr.`)) return;
  act(async () => {
    await rpc("admin_reset_password", { p_account_id: a.id, p_password: pw });
    lastInvite = { name: a.display_name, username: a.username, password: pw };
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function resetPlayed(a) {
  if (!window.confirm(`Bei ${a.display_name} alle Songs wieder auf „ungespielt“ setzen?`)) return;
  act(async () => {
    const n = await rpc("admin_reset_played", { p_account_id: a.id });
    toast(`${n} Songs zurückgesetzt`);
    await reload();
  });
}

function deleteAccount(a) {
  if (!window.confirm(`Konto ${a.display_name} mit allen Songs endgültig löschen?`)) return;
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
//  ist. Jede Person bekommt 1 Joker und 1 Bluff.
// ---------------------------------------------------------------------
function testDataTools(tests) {
  const log = h("p", { class: "hint" }, testLogText);
  return h("div", {},
    h("h3", {}, "Werkzeuge"),
    h("div", { class: "row" },
      h("button", { class: "secondary", onclick: (e) => act(() => createTestData(e.target, log)) },
        `Testspieler erzeugen (${TEST_PLAYERS.length} Personen mit Songs)`),
      h("button", { onclick: () => {
        if (!window.confirm("Bei allen Testkonten „gespielt“ zurücksetzen?")) return;
        act(async () => { const n = await rpc("admin_reset_played", { p_account_id: null }); toast(`${n} Songs zurückgesetzt`); await reload(); });
      } }, "Gespielt bei allen Testkonten zurücksetzen"),
      tests.length ? h("button", { class: "badb", onclick: () => {
        if (!window.confirm(`Alle ${tests.length} Testkonten löschen?`)) return;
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
    }
    testLogText = `Fertig: ${TEST_PLAYERS.length} Testspieler mit je etwa ${per} Songs.`;
    toast("Testdaten erzeugt");
    await reload();
  } finally {
    btn.disabled = false;
  }
}
