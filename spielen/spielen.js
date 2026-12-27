// =====================================================================
//  Spielen-Seite: läuft am Spieleabend auf dem Laptop (Admin-Login).
// ---------------------------------------------------------------------
//  Bildschirme:
//   1. Übersicht/Einrichtung  (renderSetup)  Teams, Regeln, Player, Start
//   2. Spiel                  (renderGame)   ein Zug nach dem anderen
//
//  Ablauf eines Zugs (state.current.phase):
//   idle   → "Song ziehen": evtl. Ereigniskarte, Song auswählen
//   event  → Ereigniskarte anzeigen
//   timed  → Pantomime/Singen/Summen mit Zeit; Pantomime und Singen nur bei Erfolg weiter zu "guess",
//            Summen auch ohne Erfolg (dann "hummedOnly": Song bleibt stumm)
//   guess  → hören, Titel/Interpret, Chips (streichen, wetten), Tipp
//   reveal → Auflösung, Punkte verteilen, Song als gespielt speichern
//
//  Der Spielstand wird nach jedem Schritt in Supabase gespeichert
//  (Tabelle games). Lädt man die Seite neu, kann man weiterspielen.
//  Die eigentlichen Regeln (wer bekommt was) stehen in logic.js.
// =====================================================================
import {
  rpc, h, fill, toast, currentAccount, renderLogin, renderUserBar, confirmDialog, searchSpotify,
} from "../assets/api.js";
import {
  EVENT_CARDS, DISTORTERS, ANECDOTE_REWARDS, mergeSettings, drawEvent, eventTotal, pickDistorter, pickKaraoke, pickLyricLines,
  pickSong, strikeOption, evaluateGuess, pickDecoy, DECOY_USERNAME, NOBODY,
  FFA_EVENTS, ffaSettings, evaluateFfa,
} from "./logic.js";
import { prepare as prepareFilter } from "./effects.js";
import {
  EmbedPlayer, SdkPlayer, sdkAvailable, sdkConnected, sdkLogin, sdkDisconnect, sdkHandleRedirect,
} from "./player.js";

const $ = (id) => document.getElementById(id);
const app = $("app"), userbar = $("userbar"), scoreEl = $("score"), historyEl = $("history"), bannerEl = $("banner");
const playerbox = $("playerbox");
const TEAM_COLORS = ["var(--teamA)", "var(--teamB)"];
const LS_SETTINGS = "whds.lastSettings";
const LS_PLAYER = "whds.playerMode";

let pool = [];        // Spieler mit Songs (aus game_pool)
let decoySongs = [];  // Standardliste für den Bluff-Modus
let game = null;      // { id, is_test, settings, teams, state }
let player = null;    // EmbedPlayer oder SdkPlayer
let timerHandle = null;

start();

// =====================================================================
//  Start und Login
// =====================================================================
async function start() {
  try { if (await sdkHandleRedirect()) toast("Mit Spotify verbunden"); } catch (e) { toast(e.message, "error"); }
  let me;
  try { me = await currentAccount(); } catch (e) {
    app.replaceChildren(h("p", { class: "error" }, "Keine Verbindung zur Datenbank: " + e.message));
    return;
  }
  if (!me || me.role !== "admin") {
    renderUserBar(userbar, null);
    renderLogin(app, { title: "Spielleitung: Admin-Login", requireAdmin: true, onLogin: () => start() });
    return;
  }
  renderUserBar(userbar, me, () => start(), "spielen");
  // Vom Admin-Dashboard: ?test=1 (Testspiel) oder ?spiel=<id> (fortsetzen)
  const params = new URLSearchParams(location.search);
  if (params.has("test")) setup.isTest = true;
  const resumeId = params.get("spiel");
  if (params.has("test") || resumeId) history.replaceState(null, "", location.pathname);
  if (resumeId) return act(() => resumeGame(resumeId));
  renderSetup();
}

async function act(fn) {
  try { await fn(); } catch (e) {
    console.error(e);
    toast(e.message, "error");
    if (e.isAuth) start();
  }
}

const nameOf = (id) => (id === NOBODY ? "niemand" : pool.find((p) => p.id === id)?.display_name ?? "?");

// Spieler laden; die Standardliste (Bluff-Modus) spielt nicht mit, sondern liefert nur Fremdsongs.
async function loadPool(isTest) {
  const all = await rpc("game_pool", { p_is_test: isTest });
  const decoy = all.find((p) => p.username === DECOY_USERNAME);
  pool = all.filter((p) => p.username !== DECOY_USERNAME);
  decoySongs = decoy?.songs || [];
  if (!decoy) {
    // Im Testspiel liefert game_pool nur Testkonten: Standardliste extra holen.
    try {
      const acc = (await rpc("admin_list_accounts")).find((a) => a.username === DECOY_USERNAME);
      if (acc) decoySongs = await rpc("my_songs", { p_account_id: acc.id });
    } catch (e) { console.warn("[standardliste]", e); }
  }
}
const unplayedCount = (p) => p.songs.filter((s) => !s.played).length;

// =====================================================================
//  1. Übersicht und Einrichtung
// =====================================================================
const setup = {
  isTest: false,
  mode: "teams",              // "teams" oder "ffa" (Jeder gegen jeden)
  assign: {},                 // spielerId → 0 / 1 (bei ffa: 0 = dabei)
  teamNames: ["Team 1", "Team 2"],
  settings: mergeSettings(JSON.parse(localStorage.getItem(LS_SETTINGS) || "null")),
};

async function renderSetup() {
  game = null;
  stopTimer();
  playerbox.hidden = true;
  scoreEl.replaceChildren();
  historyEl.replaceChildren();
  bannerEl.replaceChildren(setup.isTest ? testBanner() : "");
  app.replaceChildren(h("p", { class: "muted" }, "Lade …"));
  let games = [];
  try {
    [, games] = await Promise.all([loadPool(setup.isTest), rpc("game_list")]);
  } catch (e) { toast(e.message, "error"); if (e.isAuth) start(); return; }

  const running = games.filter((g) => g.status === "running");
  const s = setup.settings;

  // --- Teams ---
  const teamBox = h("div", {});
  const drawTeams = () => {
    if (setup.mode === "ffa") return drawFfaPlayers();
    const counts = [0, 1].map((t) => pool.filter((p) => setup.assign[p.id] === t).length);
    teamBox.replaceChildren(
      h("div", { class: "grid2" }, [0, 1].map((t) => h("div", {},
        h("label", {}, `Name Team ${t + 1} (${counts[t]} Personen)`),
        h("input", { type: "text", value: setup.teamNames[t], oninput: (e) => (setup.teamNames[t] = e.target.value) })))),
      h("p", { class: "hint" }, "Klick auf eine Person: Team 1 → Team 2 → nicht dabei. Zahl = ungespielte Songs."),
      pool.length
        ? h("div", {}, pool.map((p) => h("span", {
            class: `assign-team ${setup.assign[p.id] === 0 ? "t0" : setup.assign[p.id] === 1 ? "t1" : ""}`,
            onclick: () => {
              const cur = setup.assign[p.id];
              if (cur === undefined) setup.assign[p.id] = 0;
              else if (cur === 0) setup.assign[p.id] = 1;
              else delete setup.assign[p.id];
              drawTeams();
            },
          }, `${p.display_name} `, h("span", { class: `badge ${unplayedCount(p) >= 5 ? "ok" : ""}` }, unplayedCount(p)),
            setup.assign[p.id] === 0 ? " · T1" : setup.assign[p.id] === 1 ? " · T2" : "")))
        : h("p", { class: "empty" }, setup.isTest
            ? "Keine Testspieler. Auf der Admin-Seite „Testspieler erzeugen“ klicken."
            : "Noch keine Spielerkonten. Leg sie auf der Admin-Seite an."),
    );
  };
  const drawFfaPlayers = () => {
    const n = pool.filter((p) => setup.assign[p.id] === 0).length;
    teamBox.replaceChildren(
      h("p", { class: "hint" }, `Klick auf eine Person: dabei / nicht dabei. ${n} Personen dabei (mindestens 3). Zahl = ungespielte Songs.`),
      h("div", {}, pool.map((p) => h("span", {
        class: `assign-team ${setup.assign[p.id] === 0 ? "t0" : ""}`,
        onclick: () => { if (setup.assign[p.id] === 0) delete setup.assign[p.id]; else setup.assign[p.id] = 0; drawTeams(); },
      }, `${p.display_name} `, h("span", { class: `badge ${unplayedCount(p) >= 5 ? "ok" : ""}` }, unplayedCount(p)),
        setup.assign[p.id] === 0 ? " · dabei" : ""))),
      h("button", { class: "ghost small", onclick: () => { pool.forEach((p) => (setup.assign[p.id] = 0)); drawTeams(); } }, "Alle dabei"));
  };
  drawTeams();

  // --- Regeln ---
  // Alle Werte stehen in DEFAULT_SETTINGS (logic.js). Hier nur die Eingabefelder.
  const num = (key, label, min, max, step = 1) => h("div", {},
    h("label", {}, label),
    h("input", { type: "number", min, max, step, value: s[key], "data-setting": key,
      oninput: (e) => (s[key] = Number(e.target.value)) }));
  const select = (key, label, options) => h("div", {},
    h("label", {}, label),
    h("select", { onchange: (e) => (s[key] = e.target.value), "data-setting": key },
      options.map(([v, l]) => h("option", { value: v, selected: s[key] === v }, l))));
  const rules = h("div", {},
    h("div", { class: "grid2" },
      num("targetCards", "Zielanzahl Karten (beide Teams)", 1, 50),
      num("startChips", "Startchips je Team", 0, 20),
    ),
    h("h3", {}, "Ereigniskarten: Wahrscheinlichkeit pro Zug"),
    h("p", { class: "hint" }, "0 % = Karte kommt nie. Der Rest bis 100 % sind normale Züge ohne Karte. Filterkarten (⏪ ⏩ 🐌 🤖) spielen die 30-Sekunden-Hörprobe verfremdet ab, 🎸 spielt eine Karaoke-Version von Spotify."),
    eventWeightsTable(s),
    h("h3", {}, "🎤 Singen und Summen"),
    h("div", { class: "grid2" },
      select("singenMode", "Wie wird gesungen?", [
        ["ohne", "Ganz ohne Musik"],
        ["karaoke", "Mit Karaoke-Version (nur die singende Person hört sie)"],
        ["beide", "Mal so, mal so (zufällig)"]]),
      h("label", { style: "align-self:end;padding-bottom:10px" },
        h("input", { type: "checkbox", checked: s.singenLyrics, "data-setting": "singenLyrics", onchange: (e) => (s.singenLyrics = e.target.checked) }),
        " 📜 Songtext zum Mitlesen anzeigen (Bildschirm zur singenden Person drehen)"),
      num("homePercent", "🏠 Heimspiel bei Summen/Singen: so oft kommt ein Song aus dem eigenen Team (%)", 0, 100),
      num("homeCards", "🏠 Heimspiel: eigener Song erkannt bringt Karten", 0, 5),
    ),
    setup.mode === "bluff" ? h("div", {},
      h("h3", {}, "🃏 Bluff"),
      h("div", { class: "grid3" },
        num("bluffDecoyPercent", "So viel % Fremdsongs von der Standardliste", 0, 80),
        num("pokerSeconds", "Pokerrunde (Sekunden)", 10, 300),
        num("bluffFooledCards", "Getäuscht: Karten fürs andere Team", 0, 5)),
      h("p", { class: "hint" }, decoySongs.length
        ? `Die Standardliste hat ${decoySongs.length} Songs. Beim Raten gibt es den Knopf „🎭 Gehört niemandem“.`
        : "Noch keine Standardliste: im Admin unter Konten anlegen. Ohne sie gibt es nur echte Songs.")) : null,
    h("details", { class: "advanced" },
      h("summary", {}, h("b", {}, "Alle weiteren Einstellungen")),
      h("h3", {}, "⏱ Zeiten (Sekunden)"),
      h("div", { class: "grid3" },
        num("pantomimeSeconds", "Pantomime", 5, 300),
        num("singenSeconds", "Singen", 5, 300),
        num("summenSeconds", "Summen", 5, 300),
        num("introSeconds", "Länge des Intros", 1, 30),
        num("titleShowSeconds", "Titel anzeigen (Pantomime/Singen)", 1, 30),
      ),
      h("h3", {}, "🪙 Chips"),
      h("div", { class: "grid3" },
        num("titleChips", "Titel + Interpret gewusst", 0, 10),
        num("introTitleChips", "… bei Intro", 0, 10),
        num("filterTitleChips", "… bei Filter/Karaoke", 0, 10),
        num("strikeCost", "Person streichen kostet", 0, 10),
        num("maxBet", "Höchster Wett-Einsatz", 0, 20),
        num("geheimChips", "Geheimabstimmung einstimmig", 0, 10),
      ),
      h("div", { class: "row", style: "margin-top:8px" },
        h("label", {}, h("input", { type: "checkbox", checked: s.exchange, onchange: (e) => (s.exchange = e.target.checked) }), " Chips gegen Karten tauschen erlaubt, Kurs:"),
        h("input", { type: "number", min: 1, max: 50, value: s.exchangeRate, style: "width:90px",
          oninput: (e) => (s.exchangeRate = Number(e.target.value)) }),
        h("span", { class: "muted" }, "Chips = 1 Karte")),
      h("h3", {}, "🃏 Wertung"),
      h("div", { class: "grid3" },
        num("guiltyMultiplier", "Guilty Pleasure zählt ×", 1, 5),
        num("plotTwistCards", "Plot Twist reingefallen: Karten fürs Besitzer-Team", 0, 5),
        num("plotTwistChips", "Plot Twist durchschaut: Chips", 0, 5),
        select("anecdoteReward", "Anekdote erraten bringt", Object.entries(ANECDOTE_REWARDS).map(([k, r]) => [k, r.label])),
        num("decoyFoundCards", "Fremdsong enttarnt: Karten", 0, 5),
        num("ffaFoolCards", "Jeder gegen jeden: Karten pro getäuschter Person", 0, 5),
        num("decoyFooledCards", "Auf Fremdsong reingefallen: Karten fürs andere Team", 0, 5),
      ),
      h("h3", {}, "🎛️ Filter"),
      h("div", { class: "grid3" },
        num("turboRate", "Turbo: so viel schneller (×)", 1.1, 3, 0.1),
        num("slowRate", "Zeitlupe: so viel langsamer (×)", 0.3, 0.9, 0.05),
        num("lyricsLines", "Lyrics: so viele Zeilen zeigen", 1, 12),
      ),
      h("p", { class: "hint", style: "margin-top:10px" }, "Welche Stimmverzerrer dürfen kommen?"),
      h("div", {}, DISTORTERS.map((d) => h("label", { style: "display:inline-block;margin-right:16px" },
        h("input", { type: "checkbox", checked: s.distorters[d.id] !== false, onchange: (e) => (s.distorters[d.id] = e.target.checked) }),
        ` ${d.name}`))),
      h("div", { style: "margin-top:14px" },
        h("button", { class: "ghost small", onclick: async () => {
          if (!(await confirmDialog("Zurücksetzen?", "Alle Regeln auf die Standardwerte zurücksetzen?", { ok: "Zurücksetzen" }))) return;
          setup.settings = mergeSettings(null); renderSetup();
        } }, "Alle Regeln auf Standard zurücksetzen")),
    ),
  );

  fill(app,
    running.length ? h("div", { class: "card" },
      h("h2", {}, "Laufende Spiele"),
      h("table", {}, h("tbody", {}, running.map((g) => h("tr", {},
        h("td", {}, new Date(g.updated_at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })),
        h("td", {}, g.is_test ? h("span", { class: "badge test" }, "Test") : ""),
        h("td", {}, (g.teams || []).map((t, i) => `${t.name}: ${g.score?.[i]?.cards ?? 0}`).join(" · ")),
        h("td", { style: "text-align:right" },
          h("button", { class: "secondary small", onclick: () => act(() => resumeGame(g.id)) }, "Fortsetzen"), " ",
          h("button", { class: "small badb", onclick: async () => {
            if (!(await confirmDialog("Spiel löschen?", "Dieses Spiel löschen? Gespielte Songs bleiben gespielt.", { ok: "Löschen", danger: true }))) return;
            act(async () => { await rpc("game_delete", { p_game_id: g.id }); renderSetup(); });
          } }, "Löschen")),
      ))))) : null,

    h("div", { class: "card" },
      h("h2", {}, "Neues Spiel"),
      h("div", { class: "row" },
        h("button", { class: setup.isTest ? "" : "secondary", onclick: () => { setup.isTest = false; setup.assign = {}; renderSetup(); } }, "Echtes Spiel"),
        h("button", { class: setup.isTest ? "secondary" : "", onclick: () => { setup.isTest = true; setup.assign = {}; renderSetup(); } }, "Testspiel"),
        h("span", { class: "muted" }, setup.isTest ? "Nur Testkonten, ihre gespielten Songs lassen sich zurücksetzen." : "Mit den echten Listen. Gespielte Songs kommen nie wieder.")),
      h("h3", {}, "Spielmodus"),
      h("div", { class: "row" },
        h("button", { class: setup.mode === "teams" ? "secondary" : "", onclick: () => { if (setup.mode === "ffa") setup.assign = {}; setup.mode = "teams"; renderSetup(); } }, "👥 Zwei Teams"),
        h("button", { class: setup.mode === "bluff" ? "secondary" : "", onclick: () => { if (setup.mode === "ffa") setup.assign = {}; setup.mode = "bluff"; renderSetup(); } }, "🃏 Bluff"),
        h("button", { class: setup.mode === "ffa" ? "secondary" : "", onclick: () => { setup.mode = "ffa"; setup.assign = {}; renderSetup(); } }, "🎯 Jeder gegen jeden"),
        h("span", { class: "muted" }, setup.mode === "bluff"
          ? "Zwei Teams, aber das andere Team darf in einer Pokerrunde alles behaupten: „Der ist meiner!“, „Der ist bestimmt nicht von mir!“. Dazu kommen Fremdsongs, die niemandem gehören. Wer sich täuschen lässt, schenkt dem anderen Team eine Karte."
          : setup.mode === "ffa"
          ? "Songs kommen von allen. Alle zeigen gleichzeitig auf die Person, der der Song gehört. Wer richtig liegt, bekommt eine Karte, der Besitzer eine für jede Person, die er täuscht. Tipp: Ziel eher 20 bis 25 Karten, weil pro Song viele Karten verteilt werden. Pantomime, Summen, Singen, Intro und Geheimabstimmung gibt es hier nicht, Chips auch nicht."
          : "Ein Team rät die Songs des anderen Teams.")),
      h("h3", {}, setup.mode === "ffa" ? "Wer spielt mit?" : "Teams"), teamBox,
    ),
    h("details", { class: "card" }, h("summary", {}, h("b", {}, "Regeln für dieses Spiel")), rules),
    h("div", { class: "card" }, h("h2", {}, "Wiedergabe"), playerSetup()),
    h("div", { style: "text-align:center" },
      h("button", { class: "primary big", onclick: () => act(createGame) }, "Spiel starten")),
  );
}

function eventWeightsTable(s) {
  const total = h("p", { class: "hint" });
  const showTotal = () => {
    const t = eventTotal(s);
    total.textContent = t > 100
      ? `Zusammen ${t} %: über 100 %, dann kommt in jedem Zug eine Karte (anteilig verteilt).`
      : `Zusammen ${Math.round(t * 10) / 10} % Ereigniskarte, ${Math.round((100 - t) * 10) / 10} % normale Züge.`;
  };
  showTotal();
  return h("div", {},
    h("div", { class: "weights" }, EVENT_CARDS.map((c) => h("label", { class: "weight" },
      h("span", {}, `${c.icon} ${c.name}`),
      h("span", {},
        h("input", { type: "number", min: 0, max: 100, step: 1, "data-event": c.id, value: s.eventWeights[c.id] ?? 0,
          oninput: (e) => { s.eventWeights[c.id] = Math.max(0, Number(e.target.value) || 0); showTotal(); } }),
        " %")))),
    total);
}

function testBanner() {
  return h("div", { class: "testbanner" }, "🧪 Testmodus: Es werden nur Testkonten benutzt. Echte Listen bleiben unberührt.");
}

function playerSetup() {
  const mode = localStorage.getItem(LS_PLAYER) || "embed";
  const set = (m) => { localStorage.setItem(LS_PLAYER, m); player = null; renderSetup(); };
  return h("div", {},
    h("div", { class: "row" },
      h("button", { class: mode === "embed" ? "secondary" : "", onclick: () => set("embed") }, "Spotify-Embed (einfach)"),
      h("button", { class: mode === "sdk" ? "secondary" : "", disabled: !sdkAvailable(), onclick: () => set("sdk") }, "Spotify-Player (Premium)")),
    mode === "embed"
      ? h("p", { class: "hint" }, "Spielt ganze Songs, wenn du in diesem Browser auf open.spotify.com mit deinem Premium-Konto eingeloggt bist. Sonst nur ca. 30 Sekunden.")
      : h("div", {},
          h("p", { class: "hint" }, sdkConnected() ? "✓ Mit Spotify verbunden." : "Noch nicht verbunden."),
          h("div", { class: "row" },
            h("button", { onclick: () => act(sdkLogin) }, sdkConnected() ? "Neu verbinden" : "Mit Spotify verbinden"),
            sdkConnected() ? h("button", { class: "ghost", onclick: () => { sdkDisconnect(); renderSetup(); } }, "Trennen") : null)),
    !sdkAvailable() ? h("p", { class: "hint" }, "Für den Premium-Player muss SPOTIFY_CLIENT_ID in assets/config.js stehen (siehe Anleitung).") : null,
  );
}

async function createGame() {
  if (setup.mode === "ffa") return createFfaGame();
  const teams = [0, 1].map((t) => ({
    name: setup.teamNames[t].trim() || `Team ${t + 1}`,
    playerIds: pool.filter((p) => setup.assign[p.id] === t).map((p) => p.id),
  }));
  if (teams.some((t) => t.playerIds.length < 2)) throw new Error("Jedes Team braucht mindestens 2 Personen.");
  const s = setup.settings;
  localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
  const state = {
    mode: setup.mode === "bluff" ? "bluff" : "teams",
    teamsState: teams.map(() => ({ cards: 0, chips: s.startChips })),
    turnTeam: Math.random() < 0.5 ? 0 : 1,
    turnNo: 1,
    playedNow: [],
    history: [],
    current: null,
    winner: null,
  };
  const id = await rpc("game_create", { p_is_test: setup.isTest, p_settings: s, p_teams: teams, p_state: state });
  game = { id, is_test: setup.isTest, settings: s, teams, state };
  await enterGame();
}

// Jeder gegen jeden: jede Person ist ein „Team“ aus einer Person (so passen Spielliste und Speichern).
async function createFfaGame() {
  const players = pool.filter((p) => setup.assign[p.id] === 0);
  if (players.length < 3) throw new Error("Für „Jeder gegen jeden“ braucht es mindestens 3 Personen.");
  const s = setup.settings;
  localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
  const teams = players.map((p) => ({ name: p.display_name, playerIds: [p.id] }));
  const state = {
    mode: "ffa",
    teamsState: teams.map(() => ({ cards: 0, chips: 0 })),
    turnTeam: -1, turnNo: 1, playedNow: [], history: [], current: null, winner: null,
  };
  const id = await rpc("game_create", { p_is_test: setup.isTest, p_settings: s, p_teams: teams, p_state: state });
  game = { id, is_test: setup.isTest, settings: s, teams, state };
  await enterGame();
}

async function resumeGame(id) {
  const g = await rpc("game_get", { p_game_id: id });
  await loadPool(g.is_test);
  game = { id: g.id, is_test: g.is_test, settings: mergeSettings(g.settings), teams: g.teams, state: g.state };
  await enterGame();
}

async function enterGame() {
  const mode = localStorage.getItem(LS_PLAYER) || "embed";
  if (!player) { player = mode === "sdk" && sdkConnected() ? new SdkPlayer() : new EmbedPlayer($("embedhost")); loadedId = null; }
  playerbox.hidden = false;
  setupPlayerControls();
  try { await player.init(); } catch (e) { toast(e.message, "error"); }
  if (game.state.current?.song) await syncPlayer().catch(() => {});
  renderGame();
}

// =====================================================================
//  Player-Bedienung (bleibt über alle Bildschirme bestehen)
// =====================================================================
let controlsFor = null;
function setupPlayerControls() {
  if (controlsFor === player) return;   // schon für diesen Player eingerichtet
  controlsFor = player;
  const fmt = (ms) => { const s = Math.floor((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  player.onUpdate((st) => {
    $("btnPlay").textContent = st.paused ? "▶" : "⏸";
    $("prog").style.width = st.duration ? `${(st.position / st.duration) * 100}%` : "0%";
    let t = `${fmt(st.position)} / ${fmt(st.duration)}`;
    if (st.duration && st.duration <= 31000 && player instanceof EmbedPlayer) t += " · nur Vorschau: in diesem Browser bei open.spotify.com einloggen";
    $("time").textContent = t;
  });
  $("btnPlay").onclick = () => act(() => player.toggle());
  $("btnRestart").onclick = () => act(() => player.playFromStart());
}

function setPlayerVisible(show) {
  playerbox.style.display = show ? "" : "none";
}

// =====================================================================
//  2. Spielbildschirm
// =====================================================================
const st = () => game.state;
const cur = () => game.state.current;
const isFfa = () => game?.state?.mode === "ffa";
const isBluffMode = () => game?.state?.mode === "bluff";
// Kartentext, im Modus „Jeder gegen jeden“ ggf. angepasst.
const cardText = (card) => (isFfa() && card.id === "einwort"
  ? "Alle sagen reihum ein Wort, warum der Song zu ihnen passt. Nur wem er gehört, meint es ehrlich, alle anderen bluffen."
  : card.text);
const allGameIds = () => game.teams.flatMap((t) => t.playerIds);
const opponentIdx = () => 1 - st().turnTeam;
const opponentIds = () => game.teams[opponentIdx()].playerIds;

async function save() {
  try {
    await rpc("game_save", { p_game_id: game.id, p_state: game.state, p_status: game.state.finished ? "finished" : "running" });
  } catch (e) { toast("Speichern fehlgeschlagen: " + e.message, "error"); }
}

function renderGame() {
  stopTimer();
  bannerEl.replaceChildren(game.is_test ? testBanner() : "");
  renderScore();
  renderHistory();
  const c = cur();
  const phase = st().winner != null && !c ? "winner" : c?.phase || "idle";
  playerbox.classList.toggle("revealed", phase === "reveal");
  setPlayerVisible((phase === "guess" && !c.hummedOnly && !filterActive(c) && !c.lyrics) || phase === "reveal" || phase === "home"
    || (phase === "timed" && (c.event === "summen" || (c.event === "singen" && c.karaoke))));
  syncPlayer().catch((e) => toast("Player: " + e.message, "error"));
  if (phase !== "guess") stopFilter();
  const views = isFfa()
    ? { idle: viewIdle, event: viewEvent, timed: viewFfaGuess, guess: viewFfaGuess, reveal: viewFfaReveal, winner: viewWinner }
    : { idle: viewIdle, event: viewEvent, timed: viewTimed, guess: viewGuess, reveal: viewReveal, winner: viewWinner, home: viewHome };
  app.replaceChildren(h("div", { class: "card phase" }, views[phase]()));
}

function renderScore() {
  const s = game.settings;
  if (isFfa()) {
    const order = game.teams.map((t, i) => i).sort((a, b) => st().teamsState[b].cards - st().teamsState[a].cards);
    scoreEl.replaceChildren(h("div", { class: "ffascore" }, order.map((i) => {
      const ts = st().teamsState[i];
      const adj = (d) => () => { ts.cards = Math.max(0, ts.cards + d); checkWinner(); save(); renderGame(); };
      return h("div", { class: "ffaplayer" },
        h("b", {}, game.teams[i].name), h("span", { class: "num" }, ts.cards), h("span", { class: "muted" }, `/ ${s.targetCards}`),
        h("span", { class: "adj" }, h("button", { class: "small ghost", onclick: adj(-1) }, "−"), h("button", { class: "small ghost", onclick: adj(1) }, "+")));
    })));
    return;
  }
  scoreEl.replaceChildren(h("div", { class: "scoreboard" }, game.teams.map((t, i) => {
    const ts = st().teamsState[i];
    const adj = (key, d) => () => { ts[key] = Math.max(0, ts[key] + d); checkWinner(); save(); renderGame(); };
    return h("div", { class: `team ${st().turnTeam === i && st().winner == null ? "active" : ""}`, style: `--tc:${TEAM_COLORS[i]}` },
      h("h2", {}, t.name, st().turnTeam === i && st().winner == null ? " · ist dran" : ""),
      h("div", { class: "members" }, t.playerIds.map(nameOf).join(", ")),
      h("div", { class: "nums" },
        h("div", {}, h("b", {}, ts.cards), ` / ${s.targetCards} Karten`),
        h("div", {}, h("b", {}, ts.chips), " Chips")),
      s.exchange && ts.chips >= s.exchangeRate && st().winner == null
        ? h("button", { class: "small", onclick: () => {
            ts.chips -= s.exchangeRate; ts.cards += 1;
            logHistory(`${t.name} tauscht ${s.exchangeRate} Chips gegen 1 Karte`);
            checkWinner(); save(); renderGame();
          } }, `${s.exchangeRate} Chips → 1 Karte`) : null,
      h("details", {}, h("summary", {}, "Korrigieren"),
        h("div", { class: "row" },
          "Karten", h("button", { class: "small", onclick: adj("cards", -1) }, "−"), h("button", { class: "small", onclick: adj("cards", 1) }, "+"),
          "Chips", h("button", { class: "small", onclick: adj("chips", -1) }, "−"), h("button", { class: "small", onclick: adj("chips", 1) }, "+"))),
    );
  })));
}

function renderHistory() {
  const items = [...st().history].reverse();
  historyEl.replaceChildren(items.length ? h("details", { class: "card" },
    h("summary", {}, `Verlauf (${items.length})`),
    h("ul", {}, items.map((x) => h("li", {}, x.text)))) : "");
}

function logHistory(text) {
  st().history.push({ turnNo: st().turnNo, text: `Zug ${st().turnNo}: ${text}` });
}

function checkWinner() {
  const i = st().teamsState.findIndex((t) => t.cards >= game.settings.targetCards);
  st().winner = i >= 0 ? i : null;
}

// ---- idle: Song ziehen ----------------------------------------------
function viewIdle() {
  const team = game.teams[st().turnTeam];
  return h("div", {},
    isFfa() ? h("h2", {}, `🎯 Song ${st().turnNo}`) : h("h2", { style: `color:${TEAM_COLORS[st().turnTeam]}` }, `${team.name} ist dran`),
    isFfa()
      ? h("p", { class: "muted" }, "Der Song kann von allen kommen, auch von dir. Gehört er dir: Pokerface!")
      : isBluffMode()
      ? h("p", { class: "muted" }, `🃏 Bluff: Der Song kommt von ${game.teams[opponentIdx()].name} (${opponentIds().map(nameOf).join(", ")}) oder von der Standardliste. Glaubt niemandem!`)
      : h("p", { class: "muted" }, `Ihr ratet einen Song von ${game.teams[opponentIdx()].name}: ${opponentIds().map(nameOf).join(", ")}`),
    h("button", { class: "primary big", onclick: () => act(drawTurn) }, "🎲 Song ziehen"),
    h("div", { style: "margin-top:24px" },
      h("button", { class: "ghost small", onclick: () => { stopPlayback(); renderSetup(); } }, "Zur Übersicht (Spiel bleibt gespeichert)"), " ",
      h("button", { class: "ghost small", onclick: async () => {
        if (!(await confirmDialog("Spiel beenden?", "Das Spiel wird abgeschlossen und kann nicht fortgesetzt werden.", { ok: "Beenden", danger: true }))) return;
        game.state.finished = true; act(async () => { await save(); renderSetup(); });
      } }, "Spiel beenden")),
  );
}

async function drawTurn() {
  const playedNow = new Set(st().playedNow);
  const wantDecoy = isBluffMode() && Math.random() * 100 < game.settings.bluffDecoyPercent;
  let song = (wantDecoy && pickDecoy(decoySongs, pool, playedNow)) || pickSong(pool, isFfa() ? allGameIds() : opponentIds(), playedNow);
  if (!song) {
    toast(isFfa() ? "Es gibt keine ungespielten Songs mehr." : `${game.teams[opponentIdx()].name} hat keine ungespielten Songs mehr.`, "error");
    return;
  }
  const event = drawEvent(isFfa() ? ffaSettings(game.settings) : game.settings);
  // Summen/Singen: Die Seite lost aus, wer vorführt. Manchmal („Heimspiel“) kommt
  // der Song dann aus dem eigenen Team (nie von der vorführenden Person selbst):
  // Wem er gehört, muss den eigenen Song erkennen.
  let performer = null, home = false;
  if (!isFfa() && (event === "summen" || event === "singen") && game.settings.homePercent > 0) {
    const own = game.teams[st().turnTeam].playerIds;
    performer = own[Math.floor(Math.random() * own.length)];
    if (Math.random() * 100 < game.settings.homePercent) {
      const homeSong = pickSong(pool, own.filter((id) => id !== performer), playedNow);
      if (homeSong) { song = homeSong; home = true; }
    }
  }
  st().current = {
    phase: event ? "event" : "guess",
    event, song, performer, home,
    titleAnswered: false, struck: [], bet: 0, guess: [], geheim: false, noChips: false,
    distorter: event === "verzerrer" ? pickDistorter(game.settings) : null,
    karaoke: null,
  };
  // Karaoke-Version suchen: Karaoke-Karte immer, Singen je nach Einstellung.
  const c = st().current;
  const mode = game.settings.singenMode;
  const wantSingKaraoke = event === "singen" && (mode === "karaoke" || (mode === "beide" && Math.random() < 0.5));
  if (event === "karaoke" || wantSingKaraoke) {
    c.karaoke = await findKaraoke(song);
    if (!c.karaoke && event === "karaoke") {
      toast("Keine Karaoke-Version für diesen Song gefunden. Normaler Zug.");
      c.event = null; c.phase = "guess";
      logHistory(`Karaoke-Karte: keine Karaoke-Version zu „${song.title}“ gefunden, normaler Zug`);
    } else if (!c.karaoke) {
      toast("Keine Karaoke-Version gefunden. Gesungen wird ohne Musik.");
    }
  }
  // Singen: ganzen Songtext zum Mitlesen holen (falls eingestellt).
  if (event === "singen" && game.settings.singenLyrics) {
    c.singLyrics = await fetchPlainLyrics(song);
    if (!c.singLyrics) toast("Keinen Songtext gefunden. Gesungen wird ohne Text.");
  }
  // Lyrics-Karte: Songtext holen und Zeilen ohne Titel auswählen.
  if (event === "lyrics") {
    const lines = await findLyrics(song, game.settings.lyricsLines);
    if (lines) { c.lyrics = lines; c.lyricsShown = Math.min(game.settings.lyricsLines, lines.length); }
    else {
      toast("Keinen Songtext gefunden. Normaler Zug.");
      c.event = null; c.phase = "guess";
      logHistory(`Lyrics-Karte: kein Songtext zu „${song.title}“ gefunden, normaler Zug`);
    }
  }
  try { await syncPlayer(); } catch (e) { toast("Player: " + e.message, "error"); }
  await save();
  renderGame();
}

// Sucht bei Spotify eine Karaoke- oder Instrumental-Version des Songs.
async function findKaraoke(song) {
  const artist = song.artist.split(",")[0];
  for (const q of [`${song.title} ${artist} karaoke`, `${song.title} karaoke`, `${song.title} ${artist} instrumental`]) {
    try {
      const hit = pickKaraoke(song, await searchSpotify(q));
      if (hit) return { spotify_id: hit.spotify_id, title: hit.title, artist: hit.artist };
    } catch (e) { console.warn("[karaoke]", e); }
  }
  return null;
}

// Holt den Songtext bei LRCLIB (kostenlos, ohne Konto; Spotify gibt keine Lyrics heraus).
// Gibt ausgewählte Zeilen zurück oder null.
const LRCLIB = "https://lrclib.net/api";
let lrclibHeader = true;   // fällt auf „ohne Header“ zurück, falls der Browser ihn nicht durchlässt
async function lrclib(path, params) {
  const url = `${LRCLIB}/${path}?${new URLSearchParams(params)}`;
  let res;
  try {
    res = await fetch(url, lrclibHeader ? { headers: { "Lrclib-Client": "WerHoertDennSowas/1.0" } } : {});
  } catch (e) {
    if (!lrclibHeader) throw e;
    lrclibHeader = false;
    res = await fetch(url);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  return res.json();
}
async function findLyrics(song, count) {
  const plain = await fetchPlainLyrics(song);
  return plain ? pickLyricLines(plain, song.title, count) : null;
}
// Ganzer Songtext (ohne Zeitstempel) oder null.
async function fetchPlainLyrics(song) {
  const artist = song.artist.split(",")[0].trim();
  const usable = (r) => r && !r.instrumental && r.plainLyrics ? r.plainLyrics : null;
  let plain = null;
  try {
    const params = { track_name: song.title, artist_name: artist };
    if (song.duration_ms) params.duration = Math.round(song.duration_ms / 1000);
    plain = usable(await lrclib("get", params));
    if (!plain && params.duration) { delete params.duration; plain = usable(await lrclib("get", params)); }
    if (!plain) {
      const list = await lrclib("search", { track_name: song.title, artist_name: artist });
      plain = usable((list || []).find((r) => usable(r)));
    }
  } catch (e) { console.warn("[lyrics]", e); return null; }
  return plain ? plain.slice(0, 8000) : null;
}

// Lädt in den Player, was gerade laufen soll: die Karaoke-Version (Karaoke-Karte
// beim Raten, Singen mit Karaoke) oder sonst das Original.
let loadedId = null;
async function syncPlayer() {
  const c = cur();
  if (!c?.song || !player) return;
  const useKaraoke = c.karaoke && ((c.phase === "guess" && c.event === "karaoke") || (c.phase === "timed" && c.event === "singen"));
  const id = useKaraoke ? c.karaoke.spotify_id : c.song.spotify_id;
  if (id === loadedId) return;
  loadedId = id;
  await player.load(id);
}

// ---- event: Ereigniskarte zeigen ------------------------------------
function viewEvent() {
  const card = EVENT_CARDS.find((c) => c.id === cur().event);
  return h("div", { class: "eventcard" },
    h("div", { class: "icon-big" }, card.icon),
    h("h2", {}, `Ereigniskarte: ${card.name}`),
    h("p", {}, cardText(card)),
    card.timed ? h("p", { class: "muted" }, `Ihr habt ${secondsFor(card.id)} Sekunden.`) : null,
    cur().performer ? h("p", {}, h("b", {}, `${card.id === "singen" ? "🎤 Es singt" : "🎶 Es summt"}: ${nameOf(cur().performer)}`)) : null,
    cur().performer ? h("p", { class: "hint" }, "🏠 Achtung: Der Song kann auch aus eurem eigenen Team kommen. Ist es deiner, erkennst du ihn? Dann sag laut „Das ist meiner!“ und den Titel.") : null,
    card.id === "singen" ? h("p", {}, cur().karaoke
      ? "🎧 Diesmal mit Karaoke-Version: Kopfhörer bereitlegen, nur die singende Person hört die Musik."
      : "🙊 Diesmal ganz ohne Musik.") : null,
    card.id === "singen" && cur().singLyrics ? h("p", {}, "📜 Mit Songtext zum Mitlesen: Bildschirm zur singenden Person drehen.") : null,
    h("button", { class: "primary big", onclick: () => {
      cur().phase = card.timed ? "timed" : "guess";
      save(); renderGame();
    } }, "Los geht's"),
  );
}

// ---- timed: Pantomime / Singen / Summen ------------------------------
// Pantomime und Singen (showTitle): Titel kurz anzeigen, nicht geschafft = Song zurück.
// Summen: Song über Kopfhörer, nicht geschafft = ohne Hören zuordnen.
function secondsFor(id) {
  const s = game.settings;
  return id === "pantomime" ? s.pantomimeSeconds : id === "singen" ? s.singenSeconds : s.summenSeconds;
}

function viewTimed() {
  const c = cur();
  const card = cardOf(c);
  const isPanto = !!card.showTitle;
  const secs = secondsFor(c.event);
  const timerEl = h("div", { class: "timer" }, secs);
  const startBtn = h("button", { class: "secondary big", onclick: () => {
    startBtn.disabled = true;
    startTimer(timerEl, secs);
  } }, "⏱ Zeit starten");
  return h("div", {},
    h("h2", {}, `${card.icon} ${card.name}`, c.performer ? ` · ${nameOf(c.performer)}` : ""),
    c.performer ? h("p", { class: "hint" }, "🏠 Der Song kann auch aus eurem eigenen Team sein. Wem er gehört, muss ihn selbst erkennen.") : null,
    isPanto
      ? h("div", {},
          h("p", {}, c.event !== "singen"
            ? "Nur die darstellende Person schaut hin. Alle anderen: wegschauen!"
            : c.singLyrics
              ? `Bildschirm zur singenden Person drehen, alle anderen schauen weg. ${c.karaoke ? "Kopfhörer einstecken und oben ▶ drücken (Karaoke-Version). " : "Ohne Musik. "}Dann Titel und Songtext anzeigen und mitlesen.`
            : c.karaoke
              ? "Nur die singende Person schaut hin. Alle anderen: wegschauen! Kopfhörer einstecken, dann oben ▶: Die Karaoke-Version läuft nur für die singende Person."
              : "Nur die singende Person schaut hin. Alle anderen: wegschauen! Der Song wird nicht abgespielt."),
          c.event === "singen" && c.karaoke ? h("p", { class: "hint" }, "Läuft der Ton noch über den Lautsprecher? Dann am Laptop die Audioausgabe auf die Kopfhörer stellen.") : null,
          c.event === "singen" && c.singLyrics
            ? h("button", { class: "big", onclick: () => showSingOverlay(c, timerEl, startBtn, secs) }, "👁 Titel und Songtext anzeigen")
            : h("button", { class: "big", onclick: () => showTitleOverlay(c.song) }, `👁 Titel ${game.settings.titleShowSeconds} s anzeigen`))
      : h("div", {},
          h("p", {}, "Kopfhörer einstecken (nur die summende Person hört). Dann oben ▶ drücken."),
          h("p", { class: "hint" }, "Läuft der Ton noch über den Lautsprecher? Dann am Laptop die Audioausgabe auf die Kopfhörer stellen.")),
    timerEl,
    startBtn,
    h("div", { class: "row", style: "justify-content:center;margin-top:16px" },
      h("button", { class: "okb big", onclick: () => {
        stopTimer(); stopPlayback(); hideOverlay();
        if (c.home) { c.phase = "home"; c.homeGuessed = true; save(); renderGame(); return; }
        c.phase = "guess"; c.noChips = true; c.titleAnswered = true;
        save(); renderGame();
      } }, "✓ Titel erraten"),
      isPanto
        ? h("button", { class: "badb big", onclick: () => act(failTimed) }, "✗ Nicht geschafft")
        : h("button", { class: "badb big", onclick: () => {
            // Summen nicht erraten: trotzdem zuordnen, aber ohne den Song zu
            // hören und ohne die summende Person (nur wer das Summen kennt).
            stopTimer(); stopPlayback();
            if (c.home) { c.phase = "home"; c.homeGuessed = false; save(); renderGame(); return; }
            c.phase = "guess"; c.noChips = true; c.titleAnswered = true; c.hummedOnly = true;
            logHistory(`${game.teams[st().turnTeam].name}: Summen nicht erraten, ordnet ohne den Song zu`);
            save(); renderGame();
          } }, "✗ Titel nicht erraten")),
  );
}

// ---- Heimspiel: Song aus dem eigenen Team (Summen/Singen) ---------------
function viewHome() {
  const c = cur();
  const song = c.song;
  const owners = song.owners.map(nameOf).join(" + ");
  const k = game.settings.homeCards;
  return h("div", {},
    h("div", { class: "verdict ok" }, "🏠 Heimspiel!"),
    h("div", { class: "reveal" },
      song.cover_url ? h("img", { src: song.cover_url, alt: "" }) : null,
      h("div", { style: "text-align:left" },
        h("h2", { style: "margin:0" }, song.title),
        h("div", { class: "muted" }, song.artist),
        song.year ? h("div", { class: "muted" }, `📅 ${song.year}`) : null,
        h("p", {}, "Der Song ist aus eurem eigenen Team, er gehört ", h("b", {}, owners), "."))),
    c.homeDone
      ? h("ul", { class: "lines" }, c.homeLines.map((l) => h("li", {}, l)))
      : c.homeGuessed
        ? h("div", { class: "box", style: "text-align:center" },
            h("b", {}, `Hat ${owners} den eigenen Song selbst erkannt?`),
            h("p", { class: "hint" }, "Zählt nur, wenn die Person ihn als Erste erkannt und den Titel gesagt hat."),
            h("div", { class: "row", style: "justify-content:center" },
              h("button", { class: "okb big", onclick: () => act(() => finishHome(true)) }, `✓ Ja (+${k} Karte${k !== 1 ? "n" : ""})`),
              h("button", { class: "badb big", onclick: () => act(() => finishHome(false)) }, "✗ Nein")))
        : h("div", { class: "box", style: "text-align:center" },
            h("p", {}, `Den eigenen Song nicht erkannt? 😅 Keine Karte.`),
            h("button", { class: "secondary", onclick: () => act(() => finishHome(false)) }, "OK")),
    c.homeDone ? h("button", { class: "primary big", onclick: () => act(async () => {
      stopPlayback();
      if (st().winner != null) { st().current = null; await save(); renderGame(); }
      else nextTurn();
    }) }, st().winner != null ? "Weiter" : "Nächster Zug ➜") : null,
    c.homeDone && st().winner != null ? h("div", { class: "winner" }, `🏆 ${game.teams[st().winner].name} gewinnt!`) : null,
  );
}

async function finishHome(recognized) {
  const c = cur();
  const team = game.teams[st().turnTeam];
  const k = game.settings.homeCards;
  const owners = c.song.owners.map(nameOf).join(" + ");
  if (recognized && k) st().teamsState[st().turnTeam].cards += k;
  c.homeLines = [recognized
    ? `${owners} hat den eigenen Song erkannt: +${k} Karte${k !== 1 ? "n" : ""} für ${team.name}`
    : `${owners} hat den eigenen Song nicht erkannt: keine Karte`];
  c.homeDone = true;
  c.phase = "home";
  logHistory(`${team.name}: Heimspiel bei ${cardOf(c).name}, „${c.song.title}“ von ${owners} ${recognized ? `erkannt, +${k} Karte(n)` : "nicht erkannt"}`);
  // Der Song ist jetzt bekannt: als gespielt markieren.
  st().playedNow.push(c.song.spotify_id);
  await rpc("game_mark_played", { p_game_id: game.id, p_spotify_id: c.song.spotify_id, p_is_test: game.is_test });
  for (const p of pool) for (const s of p.songs) if (s.spotify_id === c.song.spotify_id) s.played = true;
  checkWinner();
  await save();
  renderGame();
}

async function failTimed() {
  stopTimer(); stopPlayback(); hideOverlay();
  const c = cur();
  if (c.home) { c.phase = "home"; c.homeGuessed = false; await save(); renderGame(); return; }
  const card = EVENT_CARDS.find((x) => x.id === c.event);
  logHistory(`${game.teams[st().turnTeam].name}: ${card.name} nicht geschafft, keine Karte (Song kommt zurück in den Stapel)`);
  nextTurn();
}

// Singen mit Songtext: bleibt offen, bis man ihn schließt. Zeigt die Zeit mit an.
function showSingOverlay(c, timerEl, startBtn, secs) {
  const o = $("titleOverlay");
  const mirror = h("div", { class: "timer mini" }, timerEl.textContent);
  timerMirrors.add(mirror);
  const close = () => { timerMirrors.delete(mirror); o.hidden = true; o.classList.remove("sing"); };
  const start = h("button", { class: "secondary", disabled: !!timerHandle, onclick: () => {
    start.disabled = true; startBtn.disabled = true; startTimer(timerEl, secs);
  } }, "⏱ Zeit starten");
  const lines = c.singLyrics.split(/\r?\n/).map((l) => l.trim());
  o.replaceChildren(h("div", { class: "singview", onclick: (e) => e.stopPropagation() },
    h("div", { class: "singhead" },
      h("div", {}, h("div", { class: "t" }, c.song.title), h("div", { class: "a" }, c.song.artist)),
      mirror,
      h("div", { class: "row" }, start, h("button", { class: "ghost", onclick: close }, "🙈 Verbergen"))),
    h("div", { class: "singtext" }, lines.map((l) => l
      ? h("div", { class: /^\[.*\]$|^\(.*\)$/.test(l) ? "sec" : "" }, l)
      : h("div", { class: "gap" })))));
  o.onclick = null;
  o.classList.add("sing");
  o.hidden = false;
}
function hideOverlay() { const o = $("titleOverlay"); o.hidden = true; o.classList.remove("sing"); timerMirrors.clear(); }

function showTitleOverlay(song) {
  const o = $("titleOverlay");
  let left = game.settings.titleShowSeconds;
  const info = h("div", { class: "hint" }, `${left} s`);
  o.replaceChildren(h("div", {}, h("div", { class: "t" }, song.title), h("div", { class: "a" }, song.artist), info));
  o.hidden = false;
  const iv = setInterval(() => { left--; info.textContent = `${left} s`; if (left <= 0) close(); }, 1000);
  const close = () => { clearInterval(iv); o.hidden = true; };
  o.onclick = close;
}

const timerMirrors = new Set();   // weitere Anzeigen derselben Zeit (z. B. im Songtext-Fenster)
function startTimer(el, seconds) {
  stopTimer();
  let left = seconds;
  const show = (text, low) => {
    for (const x of [el, ...timerMirrors]) { x.textContent = text; x.classList.toggle("low", low); }
  };
  show(left, false);
  timerHandle = setInterval(() => {
    left--;
    show(Math.max(0, left), left <= 5);
    if (left <= 0) { stopTimer(); beep(); show("Zeit um!", true); }
  }, 1000);
}
function stopTimer() { if (timerHandle) clearInterval(timerHandle); timerHandle = null; }

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = 660; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.3, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
    o.start(); o.stop(ctx.currentTime + 0.8);
  } catch { /* egal */ }
}

function stopPlayback() { player?.pause().catch(() => {}); stopFilter(); }

// ---- Filterkarten ---------------------------------------------------
// filter = { key, status: "loading" | "ready" | "error", sound, error }
let filter = null;
const cardOf = (c) => EVENT_CARDS.find((x) => x.id === c?.event);
// Filter aktiv = Filterkarte gezogen und (noch) nicht gescheitert.
function filterActive(c) { return !!(cardOf(c)?.filter && !c.filterFailed); }
function stopFilter() { filter?.sound?.stop(); }

function ensureFilter(c) {
  const key = `${st().turnNo}:${c.song.spotify_id}:${c.event}:${c.distorter}`;
  if (filter?.key === key) return filter;
  stopFilter();
  filter = { key, status: "loading" };
  const mine = filter;
  prepareFilter(c.song, c.event, c.distorter, { turbo: game.settings.turboRate, slow: game.settings.slowRate }).then((sound) => {
    if (filter !== mine) return;
    mine.status = "ready"; mine.sound = sound;
    sound.onended = () => renderGame();
    renderGame();
  }).catch((e) => {
    if (filter !== mine) return;
    mine.status = "error"; mine.error = e.message;
    renderGame();
  });
  return filter;
}

function filterBox(c) {
  const card = cardOf(c);
  const f = ensureFilter(c);
  return h("div", { class: "box filterbox" },
    h("b", {}, `${card.icon} ${card.name}`), " ", h("span", { class: "muted" }, card.text),
    f.status === "loading" ? h("p", {}, "⏳ Hörprobe wird geladen und verfremdet …")
    : f.status === "error" ? h("div", {},
        h("p", {}, `⚠️ Dieser Filter klappt bei diesem Song nicht: ${f.error}`),
        h("button", { class: "secondary", onclick: () => {
          c.filterFailed = true;
          logHistory(`${card.name}: Filter ging nicht, Song läuft normal`);
          save(); renderGame();
        } }, "Normal weiterspielen (ohne Filter)"))
    : h("div", { class: "row", style: "justify-content:center;margin-top:8px" },
        f.sound.playing
          ? h("button", { class: "big", onclick: () => { f.sound.stop(); renderGame(); } }, "⏹ Stopp")
          : h("button", { class: "primary big", onclick: () => { player?.pause().catch(() => {}); f.sound.play(); renderGame(); } }, "▶ Mit Filter abspielen"),
        h("span", { class: "muted" }, `ca. ${Math.round(f.sound.duration)} s`)),
  );
}

// Lyrics-Karte: Zeilen zeigen, auf Wunsch eine weitere.
function lyricsBox(c) {
  const card = cardOf(c);
  const left = c.lyrics.length - c.lyricsShown;
  const more = (n) => { c.lyricsShown = Math.min(c.lyrics.length, c.lyricsShown + n); save(); renderGame(); };
  return h("div", { class: "box lyricsbox" },
    h("b", {}, `${card.icon} ${card.name}`), " ", h("span", { class: "muted" }, card.text),
    h("blockquote", { class: "lyrics" }, c.lyrics.slice(0, c.lyricsShown).map((l) => h("div", {}, l))),
    left > 0 ? h("div", { class: "row", style: "justify-content:center" },
      h("button", { class: "ghost small", onclick: () => more(1) }, "＋ Noch eine Zeile"),
      left > 1 ? h("button", { class: "ghost small", onclick: () => more(5) }, `＋ Noch ${Math.min(5, left)} Zeilen`) : null,
      h("span", { class: "hint" }, `noch ${left} Zeile${left > 1 ? "n" : ""} bis zum Ende`))
      : h("p", { class: "hint" }, "Das war der ganze Rest des Songtexts."),
  );
}

// Bluff-Modus: Pokerrunde vor dem Tipp. Das andere Team darf alles behaupten.
let pokerTick = null;
function pokerBox(c) {
  const secs = game.settings.pokerSeconds;
  const left = () => Math.ceil((c.pokerEnd - Date.now()) / 1000);
  const show = (el) => {
    const l = left();
    el.textContent = l > 0 ? l : "Zeit um!";
    el.classList.toggle("low", l <= 5);
    if (l <= 0 && !c.pokerBeeped) { c.pokerBeeped = true; beep(); }
    return l > 0;
  };
  const timerEl = h("div", { class: "timer mini", id: "pokertimer" }, secs);
  if (c.pokerEnd) {
    show(timerEl);
    // Eigener Takt, damit die Zeit weiterläuft, auch wenn ihr währenddessen schon Personen antippt.
    if (!pokerTick) pokerTick = setInterval(() => {
      const el = document.getElementById("pokertimer");
      if (!el || !show(el)) { clearInterval(pokerTick); pokerTick = null; }
    }, 500);
  }
  return h("div", { class: "box pokerbox" },
    h("b", {}, "🃏 Pokerrunde"),
    h("p", {}, `Jetzt darf ${game.teams[opponentIdx()].name} bluffen: „Der ist meiner!“, „Von mir ist der sicher nicht!“, „Den hat niemand von uns.“ Alles darf gelogen sein, auch die Wahrheit kann ein Bluff sein. Ihr dürft Fragen stellen.`),
    h("div", { class: "row", style: "justify-content:center;align-items:center" },
      c.pokerEnd ? null : h("button", { class: "secondary", onclick: () => { c.pokerEnd = Date.now() + secs * 1000; save(); renderGame(); } }, `⏱ Pokerrunde starten (${secs} s)`),
      timerEl),
    h("p", { class: "hint" }, `Lasst ihr euch täuschen (falsche Person oder „niemand“ bei einem echten Song), bekommt ${game.teams[opponentIdx()].name} ${game.settings.bluffFooledCards} Karte${game.settings.bluffFooledCards !== 1 ? "n" : ""}.`));
}

// Chips für Titel + Interpret (Werte aus den Einstellungen).
function titleGain(c) {
  const s = game.settings;
  const card = cardOf(c);
  if (c.event === "intro") return s.introTitleChips;
  if ((card?.filter && !c.filterFailed) || (c.event === "karaoke" && c.karaoke) || (c.event === "lyrics" && c.lyrics)) return s.filterTitleChips;
  return s.titleChips;
}

// ---- guess: hören, Titel, Chips, Tipp -------------------------------
function viewGuess() {
  const c = cur();
  const s = game.settings;
  const ts = st().teamsState[st().turnTeam];
  const teamColor = TEAM_COLORS[opponentIdx()];
  const isIntro = c.event === "intro";
  const card = EVENT_CARDS.find((x) => x.id === c.event);

  // Titel und Interpret – getrennt vom Zuordnen. Entweder jetzt auflösen
  // (nur Titel und Interpret, nicht wem der Song gehört) oder später:
  // dann fragt die Auflösung am Ende nochmal nach.
  const titleBox = c.titleAnswered || c.titleLater ? null : h("div", { class: "box" },
    h("b", {}, isIntro ? `Intro: Für Titel und Interpret zählen nur die ersten ${s.introSeconds} Sekunden!` : "Titel und Interpret"),
    isIntro && !c.titleShown ? h("div", { style: "margin:8px 0" },
      h("button", { class: "secondary", onclick: () => act(async () => {
        await player.playFromStart();
        setTimeout(() => player.pause().catch(() => {}), s.introSeconds * 1000 + 300);
      }) }, `▶ Intro abspielen (${s.introSeconds} s)`)) : null,
    !c.titleShown
      ? h("div", {},
          h("p", { class: "hint" }, "Sagt laut, was ihr glaubt. Dann auflösen – angezeigt werden nur Titel und Interpret, nicht wem der Song gehört."),
          h("div", { class: "row" },
            h("button", { class: "secondary", onclick: () => { c.titleShown = true; save(); renderGame(); } }, "🔍 Titel und Interpret auflösen"),
            h("button", { class: "ghost", onclick: () => { c.titleLater = true; save(); renderGame(); } }, "Erst nach dem Zuordnen")))
      : h("div", {},
          h("div", { class: "titlereveal" }, h("div", { class: "t" }, c.song.title), h("div", { class: "a" }, c.song.artist)),
          titleButtons(c, ts)),
  );

  // Personen zum Zuordnen. Normal genau eine Person; mit dem Schalter
  // „gehört mehreren“ mehrere: jede richtige Person = 1 Karte, eine falsche = nichts.
  const people = h("div", { class: "people", style: `--tc:${teamColor}` }, opponentIds().map((id) => {
    const struck = c.struck.includes(id);
    return h("button", {
      class: `${c.guess.includes(id) ? "sel" : ""} ${struck ? "struck" : ""}`,
      disabled: struck,
      onclick: () => {
        c.guess = c.guess.filter((x) => x !== NOBODY);
        if (c.multi) c.guess = c.guess.includes(id) ? c.guess.filter((x) => x !== id) : [...c.guess, id];
        else c.guess = c.guess.includes(id) ? [] : [id];
        renderGame();
      },
    }, nameOf(id));
  }), isBluffMode() ? h("button", {
    class: `nobody ${c.guess.includes(NOBODY) ? "sel" : ""}`,
    onclick: () => { c.multi = false; c.guess = c.guess.includes(NOBODY) ? [] : [NOBODY]; renderGame(); },
  }, "🎭 Gehört niemandem") : null);
  const multiToggle = h("div", { class: `multitoggle ${c.multi ? "on" : ""}`, onclick: () => {
    c.multi = !c.multi;
    c.guess = c.guess.filter((x) => x !== NOBODY);
    if (!c.multi) c.guess = c.guess.slice(0, 1);
    renderGame();
  } },
    h("span", { class: "switch" }, h("span", {})),
    h("div", {},
      h("b", {}, "Der Song gehört mehreren Personen"),
      h("div", { class: "hint" }, c.multi
        ? "Tippt an, wem er gehört. Jede richtige Person = 1 Karte. Ist auch nur eine falsche Person dabei, gibt es gar nichts."
        : "Einschalten, wenn ihr sicher seid, dass mehrere diesen Song haben.")));

  const cost = game.settings.strikeCost;
  const canStrike = !c.noChips && ts.chips >= cost && strikeOption(opponentIds(), c.song.owners, c.struck, () => 0) !== null;
  const maxBet = Math.min(s.maxBet, ts.chips);
  if (c.bet > maxBet) c.bet = maxBet;

  return h("div", {},
    card && !card.timed && !card.filter && !card.lyrics ? h("p", {}, h("span", { class: "badge" }, `${card.icon} ${card.name}`), " ", card.text) : null,
    c.hummedOnly
      ? h("div", { class: "box" }, h("span", { class: "badge" }, "🎶 Summen nicht erraten"),
          " Ihr dürft trotzdem zuordnen, aber der Song wird nicht abgespielt. Es entscheiden nur die, die bloß das Summen gehört haben – die summende Person hält sich raus.")
      : card?.timed ? h("p", {}, h("span", { class: "badge ok" }, `${card.icon} ${card.name} geschafft`),
          c.event === "summen" ? " Jetzt dürfen alle den Song hören (oben ▶) und dann zuordnen." : " Jetzt zuordnen.") : null,
    filterActive(c) ? filterBox(c) : c.lyrics ? lyricsBox(c) : !card?.timed ? h("p", { class: "muted" }, "Oben ▶ drücken zum Abspielen.") : null,
    c.song.anecdotes?.length ? h("p", {}, h("span", { class: "badge anecdote" }, "📖 Anekdote"),
      ` Zu diesem Song gibt es eine Anekdote. Nach der Auflösung dürft ihr sie erraten (${ANECDOTE_REWARDS[game.settings.anecdoteReward]?.label || "2 Chips"}).`) : null,
    isBluffMode() ? pokerBox(c) : null,
    titleBox,
    h("h2", {}, "Wem gehört der Song?"),
    people,
    multiToggle,
    c.noChips ? null : h("div", { class: "row", style: "justify-content:center" },
      h("button", { disabled: !canStrike, onclick: () => {
        const id = strikeOption(opponentIds(), c.song.owners, c.struck);
        if (!id) return;
        ts.chips -= cost; c.struck.push(id); c.guess = c.guess.filter((x) => x !== id);
        logHistory(`${game.teams[st().turnTeam].name} streicht ${nameOf(id)} (−${cost} Chip${cost !== 1 ? "s" : ""})`);
        save(); renderGame();
      } }, `✂ Person streichen (−${cost} Chip${cost !== 1 ? "s" : ""})`),
      h("span", { class: "stepper" }, "Wette:",
        h("button", { class: "small", disabled: c.bet <= 0, onclick: () => { c.bet--; renderGame(); } }, "−"),
        h("b", {}, c.bet),
        h("button", { class: "small", disabled: c.bet >= maxBet, onclick: () => { c.bet++; renderGame(); } }, "+"),
        h("span", { class: "muted" }, `Chips (max. ${maxBet})`))),
    c.event === "geheim" ? h("label", { style: "text-align:center" },
      h("input", { type: "checkbox", checked: c.geheim, onchange: (e) => (c.geheim = e.target.checked) }),
      " Alle haben verdeckt dasselbe getippt") : null,
    h("div", { style: "margin-top:16px" },
      h("button", { class: "primary big", disabled: !c.guess.length || (c.multi && c.guess.length < 2), onclick: () => act(submitGuess) },
        c.guess.length > 1 ? `Tipp abgeben: ${c.guess.map(nameOf).join(" + ")}` : "Tipp abgeben")),
  );
}

// Knöpfe „gewusst / nicht gewusst“ (vor dem Zuordnen oder in der Auflösung).
function titleButtons(c, ts) {
  const gain = titleGain(c);
  return h("div", { class: "row", style: "justify-content:center;margin-top:8px" },
    h("button", { class: "okb", onclick: () => {
      ts.chips += gain; c.titleAnswered = true; c.titleKnown = true;
      logHistory(`${game.teams[st().turnTeam].name}: Titel und Interpret gewusst, +${gain} Chip${gain > 1 ? "s" : ""}`);
      save(); renderGame();
    } }, `✓ Beides gewusst (+${gain} Chip${gain > 1 ? "s" : ""})`),
    h("button", { onclick: () => { c.titleAnswered = true; save(); renderGame(); } }, "✗ Nicht gewusst"));
}

async function submitGuess() {
  const c = cur();
  const gi = st().turnTeam, oi = opponentIdx();
  const res = evaluateGuess({
    owners: c.song.owners, guessIds: c.guess, isDecoy: !!c.song.decoy,
    decoyFoundCards: game.settings.decoyFoundCards, decoyFooledCards: game.settings.decoyFooledCards,
    fooledCards: isBluffMode() ? game.settings.bluffFooledCards : 0,
    jokerOwners: c.song.jokerOwners, isBluff: c.song.bluffOwners.length > 0,
    bet: c.noChips ? 0 : c.bet, geheimUnanimous: c.event === "geheim" && c.geheim,
    guiltyMultiplier: game.settings.guiltyMultiplier, plotTwistCards: game.settings.plotTwistCards,
    plotTwistChips: game.settings.plotTwistChips, geheimChips: game.settings.geheimChips,
  });
  const g = st().teamsState[gi], o = st().teamsState[oi];
  g.cards += res.cards;
  g.chips = Math.max(0, g.chips + res.guessChips);
  o.cards += res.otherCards;
  c.result = res;
  c.phase = "reveal";
  st().playedNow.push(c.song.spotify_id);
  logHistory(`${game.teams[gi].name} tippt ${c.guess.map(nameOf).join(" + ")} für „${c.song.title}“${c.song.year ? ` [${c.song.year}]` : ""} (${c.song.decoy ? "Standardliste" : c.song.owners.map(nameOf).join(" + ")}): ${res.correct ? "richtig" : "falsch"}, +${res.cards} Karte(n)${res.otherCards ? `; +${res.otherCards} Karte${res.otherCards !== 1 ? "n" : ""} für ${game.teams[oi].name}` : ""}`);
  checkWinner();
  // In der Datenbank für alle Besitzer als gespielt markieren …
  await rpc("game_mark_played", { p_game_id: game.id, p_spotify_id: c.song.spotify_id, p_is_test: game.is_test });
  // … und lokal ebenso, damit er in diesem Spiel nicht nochmal kommt.
  for (const p of pool) for (const s of p.songs) if (s.spotify_id === c.song.spotify_id) s.played = true;
  for (const s of decoySongs) if (s.spotify_id === c.song.spotify_id) s.played = true;
  await save();
  renderGame();
}

// ---- reveal: Auflösung ----------------------------------------------
function viewReveal() {
  const c = cur();
  const r = c.result;
  const song = c.song;
  return h("div", {},
    h("div", { class: `verdict ${r.correct ? "ok" : "bad"}` }, r.correct ? "✓ Richtig!" : "✗ Leider falsch"),
    h("div", { class: "reveal" },
      song.cover_url ? h("img", { src: song.cover_url, alt: "" }) : null,
      h("div", { style: "text-align:left" },
        h("h2", { style: "margin:0" }, song.title),
        h("div", { class: "muted" }, song.artist),
        song.year ? h("div", { class: "muted", title: "Erscheinungsjahr des Albums bei Spotify – bei Best-of-Alben oder Remastern kann es später sein als das Original." }, `📅 ${song.year}`) : null,
        song.decoy
          ? h("p", {}, "Gehört: ", h("b", {}, "niemandem"), h("br"), h("span", { class: "badge bluff" }, "🎭 Fremdsong von der Standardliste"))
          : h("p", {}, "Gehört: ", h("b", {}, song.owners.map(nameOf).join(" + "))),
        song.jokerOwners.length ? h("span", { class: "badge joker" }, `😳 Guilty Pleasure von ${song.jokerOwners.map(nameOf).join(", ")}`) : null,
        song.bluffOwners.length ? h("span", { class: "badge bluff" }, `🔀 Plot Twist von ${song.bluffOwners.map(nameOf).join(", ")}`) : null,
      )),
    h("ul", { class: "lines" }, r.lines.map((l) => h("li", {}, l)),
      c.titleKnown ? h("li", {}, `Titel und Interpret gewusst: +${titleGain(c)} Chip${titleGain(c) > 1 ? "s" : ""}`) : null,
      c.event === "karaoke" && c.karaoke ? h("li", {}, `Gehört habt ihr die Karaoke-Version „${c.karaoke.title}“ (${c.karaoke.artist}). Jetzt läuft das Original.`) : null,
      c.event === "lyrics" && c.lyrics ? h("li", {}, `Gelesen habt ihr ${c.lyricsShown} Zeile${c.lyricsShown > 1 ? "n" : ""} Songtext. Jetzt läuft der Song.`) : null,
      filterActive(c) ? h("li", {}, `Filter: ${cardOf(c).icon} ${cardOf(c).name}${c.distorter ? ` (Verzerrer: ${DISTORTERS.find((d) => d.id === c.distorter)?.name})` : ""}. Jetzt läuft der Song normal.`) : null),
    !c.titleAnswered ? h("div", { class: "box", style: "text-align:center" },
      h("b", {}, "Hattet ihr Titel und Interpret richtig?"),
      titleButtons(c, st().teamsState[st().turnTeam])) : null,
    anecdoteBox(c),
    st().winner != null
      ? h("div", { class: "winner" }, `🏆 ${game.teams[st().winner].name} gewinnt!`)
      : null,
    h("button", { class: "primary big", onclick: () => act(async () => {
      stopPlayback();
      if (st().winner != null) { st().current = null; await save(); renderGame(); }
      else nextTurn();
    }) }, st().winner != null ? "Weiter" : "Nächster Zug ➜"),
  );
}

// Anekdoten raten (nach der Auflösung). Je Anekdote: zeigen, dann erraten / nicht erraten.
function anecdoteBox(c) {
  const list = c.song.anecdotes || [];
  if (!list.length) return null;
  c.anecdote = c.anecdote || {};
  const reward = ANECDOTE_REWARDS[game.settings.anecdoteReward] || ANECDOTE_REWARDS["2chips"];
  const ts = st().teamsState[st().turnTeam];
  return h("div", { class: "box anecdotebox" },
    h("b", {}, `📖 Anekdote erraten (${reward.label})`),
    list.map((a, i) => {
      const state = c.anecdote[i] || "hidden";
      return h("div", { style: "margin-top:8px" },
        h("div", { class: "muted" }, `Von ${nameOf(a.owner)}. Was glaubt ihr, welche Geschichte steckt hinter dem Song? Sagt es laut, dann aufdecken.`),
        state === "hidden"
          ? h("button", { class: "secondary", onclick: () => { c.anecdote[i] = "shown"; save(); renderGame(); } }, "📖 Anekdote aufdecken")
          : h("blockquote", { class: "anecdote" }, a.text),
        state === "shown" ? h("div", { class: "row", style: "justify-content:center" },
          h("button", { class: "okb", onclick: () => {
            ts.chips += reward.chips; ts.cards += reward.cards;
            c.anecdote[i] = "won";
            logHistory(`${game.teams[st().turnTeam].name}: Anekdote von ${nameOf(a.owner)} erraten, +${reward.label}`);
            checkWinner(); save(); renderGame();
          } }, `✓ Erraten (+${reward.label})`),
          h("button", { onclick: () => { c.anecdote[i] = "lost"; save(); renderGame(); } }, "✗ Nicht erraten")) : null,
        state === "won" ? h("div", { class: "badge ok" }, `Erraten: +${reward.label}`) : null,
        state === "lost" ? h("div", { class: "muted" }, "Nicht erraten.") : null);
    }));
}

function nextTurn() {
  st().current = null;
  if (!isFfa()) st().turnTeam = 1 - st().turnTeam;
  st().turnNo += 1;
  save();
  renderGame();
}

// ---- Jeder gegen jeden: zeigen, auflösen, Punkte ---------------------
function viewFfaGuess() {
  const c = cur();
  const card = cardOf(c);
  return h("div", {},
    card && !card.filter && !card.lyrics ? h("p", {}, h("span", { class: "badge" }, `${card.icon} ${card.name}`), " ", cardText(card)) : null,
    filterActive(c) ? filterBox(c) : c.lyrics ? lyricsBox(c) : h("p", { class: "muted" }, "Oben ▶ drücken zum Abspielen."),
    c.song.anecdotes?.length ? h("p", {}, h("span", { class: "badge anecdote" }, "📖 Anekdote"), " Zu diesem Song gibt es eine Anekdote. Sie wird nach der Auflösung vorgelesen.") : null,
    h("div", { class: "box", style: "text-align:center" },
      h("h2", { style: "margin-top:0" }, "Wem gehört der Song?"),
      h("p", {}, "Überlegt kurz, dann zählt laut bis drei und ", h("b", {}, "alle zeigen gleichzeitig"), " auf die Person, der der Song gehört."),
      h("p", { class: "hint" }, "Wem der Song gehört, zeigt zum Bluffen auch auf jemanden und verrät nichts. Merkt euch, wer auf wen gezeigt hat."),
      h("button", { class: "primary big", onclick: () => act(ffaReveal) }, "🔍 Auflösen")),
  );
}

async function ffaReveal() {
  const c = cur();
  stopFilter();
  c.phase = "reveal"; c.right = []; c.scored = false;
  st().playedNow.push(c.song.spotify_id);
  await rpc("game_mark_played", { p_game_id: game.id, p_spotify_id: c.song.spotify_id, p_is_test: game.is_test });
  for (const p of pool) for (const s of p.songs) if (s.spotify_id === c.song.spotify_id) s.played = true;
  for (const s of decoySongs) if (s.spotify_id === c.song.spotify_id) s.played = true;
  await save();
  renderGame();
}

function viewFfaReveal() {
  const c = cur();
  const song = c.song;
  const ids = allGameIds();
  const guessers = ids.filter((id) => !song.owners.includes(id));
  return h("div", {},
    h("div", { class: "reveal" },
      song.cover_url ? h("img", { src: song.cover_url, alt: "" }) : null,
      h("div", { style: "text-align:left" },
        h("h2", { style: "margin:0" }, song.title),
        h("div", { class: "muted" }, song.artist),
        song.year ? h("div", { class: "muted" }, `📅 ${song.year}`) : null,
        song.decoy
          ? h("p", {}, "Gehört: ", h("b", {}, "niemandem"), h("br"), h("span", { class: "badge bluff" }, "🎭 Fremdsong von der Standardliste"))
          : h("p", {}, "Gehört: ", h("b", {}, song.owners.map(nameOf).join(" + "))),
        song.jokerOwners.length ? h("span", { class: "badge joker" }, `😳 Guilty Pleasure von ${song.jokerOwners.map(nameOf).join(", ")}`) : null,
        song.bluffOwners.length ? h("span", { class: "badge bluff" }, `🔀 Plot Twist von ${song.bluffOwners.map(nameOf).join(", ")}`) : null)),
    !c.scored
      ? h("div", { class: "box", style: "text-align:center" },
          h("b", {}, song.decoy ? "Wer hat auf „niemand“ gezeigt?" : `Wer hat auf ${song.owners.map(nameOf).join(" oder ")} gezeigt?`),
          h("div", { class: "people" }, guessers.map((id) => h("button", {
            class: c.right.includes(id) ? "sel" : "",
            onclick: () => { c.right = c.right.includes(id) ? c.right.filter((x) => x !== id) : [...c.right, id]; renderGame(); },
          }, nameOf(id)))),
          h("button", { class: "primary big", onclick: () => act(ffaScore) }, `Karten verteilen (${c.right.length} richtig)`))
      : h("div", {},
          h("ul", { class: "lines" }, c.lines.map((l) => h("li", {}, l))),
          c.lyrics ? h("p", { class: "hint" }, `Gelesen habt ihr ${c.lyricsShown} Zeile${c.lyricsShown > 1 ? "n" : ""} Songtext.`) : null,
          filterActive(c) ? h("p", { class: "hint" }, `Filter: ${cardOf(c).icon} ${cardOf(c).name}. Jetzt läuft der Song normal.`) : null,
          song.anecdotes?.length ? h("div", { class: "box anecdotebox" }, h("b", {}, "📖 Anekdote"),
            song.anecdotes.map((a) => h("blockquote", { class: "anecdote" }, a.text, h("div", { class: "hint" }, `– ${nameOf(a.owner)}`)))) : null,
          st().winner != null ? h("div", { class: "winner" }, `🏆 ${game.teams[st().winner].name} gewinnt!`) : null,
          h("button", { class: "primary big", onclick: () => act(async () => {
            stopPlayback();
            if (st().winner != null) { st().current = null; await save(); renderGame(); }
            else nextTurn();
          }) }, st().winner != null ? "Weiter" : "Nächster Song ➜")),
  );
}

async function ffaScore() {
  const c = cur();
  const ids = allGameIds();
  const res = evaluateFfa({
    owners: c.song.owners, jokerOwners: c.song.jokerOwners, isDecoy: !!c.song.decoy, rightIds: c.right, playerIds: ids,
    guiltyMultiplier: game.settings.guiltyMultiplier, foolCards: game.settings.ffaFoolCards,
  });
  const lines = [...res.lines];
  for (const [id, n] of Object.entries(res.gains)) {
    const i = game.teams.findIndex((t) => t.playerIds.includes(id));
    if (i >= 0) st().teamsState[i].cards += n;
    lines.push(`${nameOf(id)}: +${n} Karte${n !== 1 ? "n" : ""}`);
  }
  c.lines = lines; c.scored = true;
  logHistory(`„${c.song.title}“${c.song.year ? ` [${c.song.year}]` : ""} (${c.song.decoy ? "Standardliste" : c.song.owners.map(nameOf).join(" + ")}): richtig ${res.right.map(nameOf).join(", ") || "niemand"}`);
  checkWinner();
  await save();
  renderGame();
}

// ---- winner ---------------------------------------------------------
function viewWinner() {
  const w = st().winner;
  return h("div", {},
    h("div", { class: "winner" }, `🏆 ${game.teams[w].name} gewinnt!`),
    h("p", {}, game.teams.map((t, i) => `${t.name}: ${st().teamsState[i].cards} Karten${isFfa() ? "" : `, ${st().teamsState[i].chips} Chips`}`).join(" · ")),
    h("div", { class: "row", style: "justify-content:center" },
      h("button", { class: "primary", onclick: () => act(async () => {
        game.state.finished = true; await save(); renderSetup();
      }) }, "Spiel abschließen"),
      h("button", { onclick: () => {
        // Falls eine Karte falsch gezählt wurde: über „Korrigieren“ anpassen und weiterspielen.
        st().winner = null; save(); renderGame();
      } }, "Doch weiterspielen")),
  );
}
