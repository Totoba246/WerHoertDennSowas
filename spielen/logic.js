// =====================================================================
//  Spielregeln als reine Funktionen (ohne Bildschirm, ohne Datenbank).
// ---------------------------------------------------------------------
//  Alles, was „wer bekommt wie viele Karten/Chips“ entscheidet, steht
//  hier. Dadurch lässt es sich mit tests/logic.test.mjs prüfen
//  (node tests/logic.test.mjs) und Fehler sind leichter zu finden.
// =====================================================================

export const EVENT_CARDS = [
  {
    id: "pantomime", name: "Pantomime", icon: "🤹",
    text: "Eine Person aus eurem Team lässt sich den Titel kurz anzeigen (alle anderen schauen weg) und stellt ihn pantomimisch dar. Ohne Sprechen, ohne Summen. Nur wenn ihr den Titel in der Zeit erratet, dürft ihr zuordnen.",
    timed: true, showTitle: true,
  },
  {
    id: "summen", name: "Summen", icon: "🎶",
    text: "Eine Person aus eurem Team hört den Song allein über Kopfhörer und summt die Melodie, ohne Worte. Erratet ihr den Titel in der Zeit, hören alle den Song und ihr ordnet ihn zu. Schafft ihr es nicht, dürft ihr trotzdem zuordnen, aber ohne den Song zu hören, und nur die Personen, die bloß das Summen kennen. Die summende Person hält sich raus.",
    timed: true, headphones: true,
  },
  {
    id: "singen", name: "Singen", icon: "🎤", timed: true, showTitle: true,
    text: "Eine Person aus eurem Team lässt sich den Titel kurz anzeigen (alle anderen schauen weg) und singt den Song. Den Songtext kann sie mitlesen (Bildschirm zu ihr drehen). Nur den Titel singen gilt nicht. Je nach Einstellung singt sie ganz ohne Musik oder hört über Kopfhörer die Karaoke-Version. Nur wenn ihr den Titel in der Zeit erratet, dürft ihr zuordnen.",
  },
  {
    id: "intro", name: "Intro", icon: "⏱️",
    text: "Für Titel und Interpret zählen nur die ersten Sekunden. Wer es dann schon weiß, bekommt 2 Chips statt 1. Danach läuft der Song normal weiter.",
  },
  {
    id: "einwort", name: "Ein-Wort-Hinweis", icon: "💬",
    text: "Jede Person aus dem anderen Team sagt reihum ein Wort, warum der Song zu ihr passt. Nur wem der Song gehört, meint es ehrlich, alle anderen bluffen.",
  },
  {
    id: "geheim", name: "Geheimabstimmung", icon: "🤫",
    text: "Jede Person aus eurem Team tippt verdeckt (z. B. auf Zetteln). Ihr müsst den Mehrheitstipp nehmen. Haben alle gleich und richtig getippt, gibt es 1 Chip extra.",
  },
  // ---- Filterkarten: Ihr hört nur die 30-Sekunden-Hörprobe, verfremdet.
  // Titel und Interpret erkannt = settings.filterTitleChips. Bei der Auflösung läuft der Song normal.
  {
    id: "rueckwaerts", name: "Rückwärts", icon: "⏪", filter: true,
    text: "Der Song läuft rückwärts. Erkennt ihr ihn trotzdem?",
  },
  {
    id: "schneller", name: "Turbo", icon: "⏩", filter: true,
    text: "Der Song läuft viel zu schnell (und dadurch auch höher).",
  },
  {
    id: "langsamer", name: "Zeitlupe", icon: "🐌", filter: true,
    text: "Der Song läuft viel zu langsam (und dadurch auch tiefer).",
  },
  {
    id: "verzerrer", name: "Stimmverzerrer", icon: "🤖", filter: true,
    text: "Der Song läuft durch einen zufälligen Verzerrer, z. B. viel höher, viel tiefer oder wie ein Quietsch-Spielzeug. Welcher es ist, verrät die Auflösung.",
  },
  {
    id: "lyrics", name: "Lyrics", icon: "📜", lyrics: true,
    text: "Ihr hört nichts, sondern lest ein paar Zeilen aus dem Songtext (der Titel ist geschwärzt). Weitere Zeilen gibt es auf Knopfdruck. Erkennt ihr den Song? In der Auflösung läuft er normal.",
  },
  {
    id: "karaoke", name: "Karaoke-Version", icon: "🎸", karaoke: true,
    text: "Ihr hört eine Karaoke-Version des Songs: die Musik ohne Gesang. In der Auflösung läuft das Original.",
  },
];

// Verzerrer für „Stimmverzerrer“ und „Gesang + Verzerrer“. Einer wird zufällig gezogen.
export const DISTORTERS = [
  { id: "hoch", name: "Viel höher" },
  { id: "tief", name: "Viel tiefer" },
  { id: "baby", name: "Baby" },
  { id: "kaktus", name: "Quietsch-Kaktus" },
  { id: "alien", name: "Alien" },
  { id: "wackel", name: "Wackelkassette" },
];

export const DEFAULT_SETTINGS = {
  targetCards: 10,        // Zielanzahl Karten, gleich für beide Teams
  // Wahrscheinlichkeit pro Zug in Prozent, je Ereigniskarte. 0 = Karte aus.
  // Der Rest bis 100 % ist „keine Ereigniskarte“.
  eventWeights: {
    pantomime: 4, summen: 4, singen: 4, intro: 4, einwort: 4, geheim: 0,
    rueckwaerts: 2, schneller: 2, langsamer: 2, verzerrer: 3, karaoke: 3, lyrics: 3,
  },
  // Zeiten (Sekunden)
  pantomimeSeconds: 30,
  singenSeconds: 30,
  summenSeconds: 30,
  introSeconds: 5,        // So lange läuft das Intro
  titleShowSeconds: 4,    // So lange wird der Titel bei Pantomime/Singen angezeigt
  // Chips
  startChips: 2,
  titleChips: 1,          // Titel + Interpret gewusst (normal)
  introTitleChips: 2,     // … bei der Intro-Karte
  filterTitleChips: 2,    // … bei Filter-, Karaoke- und Lyrics-Karten
  strikeCost: 1,          // Person streichen kostet
  maxBet: 3,
  exchange: false,        // Chips gegen Karten tauschen erlaubt?
  exchangeRate: 5,        // so viele Chips für 1 Karte
  // Wertung
  guiltyMultiplier: 2,    // Guilty Pleasure erraten: Karten × dieser Wert
  plotTwistCards: 1,      // Plot Twist nicht durchschaut: Karten fürs Besitzer-Team
  plotTwistChips: 1,      // Plot Twist durchschaut: Chips fürs ratende Team
  geheimChips: 1,         // Geheimabstimmung einstimmig und richtig
  anecdoteReward: "2chips", // Anekdote erraten: "1chip", "2chips" oder "1card"
  // Filter und Singen
  turboRate: 1.6,         // Turbo: so viel schneller
  slowRate: 0.6,          // Zeitlupe: so viel langsamer
  distorters: { hoch: true, tief: true, baby: true, kaktus: true, alien: true, wackel: true },
  lyricsLines: 4,         // Lyrics-Karte: so viele Zeilen werden zuerst gezeigt (Rest bis zum Ende auf Knopfdruck)
  ffaFoolCards: 1,        // Jeder gegen jeden: Karten für den Besitzer pro getäuschter Person
  // Spielmodus Bluff (Teams, das andere Team pokert, dazu Fremdsongs):
  bluffDecoyPercent: 25,  // so viel % der Songs kommen von der Standardliste
  bluffFooledCards: 1,    // falsch getippt (getäuscht): Karten fürs andere Team
  pokerSeconds: 60,       // Länge der Pokerrunde
  decoyFoundCards: 1,     // „Gehört niemandem“ richtig erkannt: Karten
  decoyFooledCards: 1,    // auf einen Fremdsong reingefallen: Karten fürs andere Team
  homePercent: 25,        // Summen/Singen: so oft kommt ein Song aus dem eigenen Team („Heimspiel“), 0 = nie
  homeCards: 1,           // Heimspiel: Besitzer erkennt den eigenen Song → Karten
  singenLyrics: true,     // Singen: Songtext zum Mitlesen anzeigen
  singenMode: "beide",    // "ohne" (ohne Musik), "karaoke" (Karaoke über Kopfhörer) oder "beide" (zufällig)
};

export const ANECDOTE_REWARDS = {
  "1chip": { label: "1 Chip", chips: 1, cards: 0 },
  "2chips": { label: "2 Chips", chips: 2, cards: 0 },
  "1card": { label: "1 Karte", chips: 0, cards: 1 },
};

export function mergeSettings(s) {
  const out = { ...DEFAULT_SETTINGS, ...(s || {}) };
  if (s?.eventWeights) {
    out.eventWeights = { ...DEFAULT_SETTINGS.eventWeights, ...s.eventWeights };
  } else if (s?.events || s?.eventChance != null) {
    // Ältere Spiele: eine Gesamt-Wahrscheinlichkeit + Schalter je Karte.
    // Umrechnen: gleichmäßig auf die eingeschalteten Karten verteilen, neue Karten aus.
    const on = Object.keys(s.events || {}).filter((id) => s.events[id]);
    const chance = s.eventChance ?? 25;
    out.eventWeights = Object.fromEntries(EVENT_CARDS.map((c) => [c.id, on.includes(c.id) ? chance / on.length : 0]));
  } else {
    out.eventWeights = { ...DEFAULT_SETTINGS.eventWeights };
  }
  // Karte „Wenig Gesang“ (instrumental) heißt seit 17.12. „Karaoke-Version“.
  if (out.eventWeights.instrumental != null && s?.eventWeights?.karaoke == null) out.eventWeights.karaoke = out.eventWeights.instrumental;
  delete out.eventWeights.instrumental;
  // Früher eine gemeinsame Zeit für Pantomime und Summen.
  if (s?.eventSeconds != null) {
    for (const k of ["pantomimeSeconds", "singenSeconds", "summenSeconds"]) if (s[k] == null) out[k] = s.eventSeconds;
  }
  out.distorters = { ...DEFAULT_SETTINGS.distorters, ...(s?.distorters || {}) };
  delete out.events; delete out.eventChance; delete out.eventSeconds;
  return out;
}

// Summe der Wahrscheinlichkeiten aller Ereigniskarten (in %).
export function eventTotal(settings) {
  return EVENT_CARDS.reduce((sum, c) => sum + Math.max(0, Number(settings.eventWeights?.[c.id]) || 0), 0);
}

// Zieht (oder nicht) eine Ereigniskarte. rng() liefert 0..1.
// Jede Karte hat ihre eigene Wahrscheinlichkeit pro Zug. Ist die Summe
// über 100 %, kommt in jedem Zug eine Karte, anteilig nach den Werten.
export function drawEvent(settings, rng = Math.random) {
  const total = eventTotal(settings);
  if (total <= 0) return null;
  let r = rng() * Math.max(100, total);
  for (const c of EVENT_CARDS) {
    const w = Math.max(0, Number(settings.eventWeights?.[c.id]) || 0);
    if (r < w) return c.id;
    r -= w;
  }
  return null;
}

// Zufälliger Verzerrer (nur aus den eingeschalteten).
export function pickDistorter(settings, rng = Math.random) {
  const on = DISTORTERS.filter((d) => settings?.distorters?.[d.id] !== false);
  const list = on.length ? on : DISTORTERS;
  return list[Math.floor(rng() * list.length)].id;
}

// Sucht aus Spotify-Suchtreffern die passende Karaoke-/Instrumental-Version.
// Gibt den besten Treffer zurück oder null.
const norm = (t) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/\(.*?\)|\[.*?\]/g, " ").replace(/ - .*$/, " ").replace(/feat\..*$/, " ")
  .replace(/[^a-z0-9ß ]+/g, " ").replace(/\s+/g, " ").trim();
// Wählt aus einem Songtext eine zufällige Stelle, ab der count Zeilen ohne
// Titel folgen, und gibt alle Zeilen ab dort bis zum Ende zurück (die ersten
// count werden zuerst gezeigt, der Rest auf Knopfdruck). Spätere Zeilen mit
// dem Titel werden geschwärzt. Gibt null zurück, wenn es keine solche Stelle gibt.
export const TITLE_MASK = "▁▁▁▁";
export function pickLyricLines(plain, title, count = 4, rng = Math.random) {
  const core = norm(title);
  const lines = (plain || "").split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l));
  if (lines.length < count) return null;
  const hasTitle = (l) => core.length >= 3 && norm(l).includes(core);
  const starts = [];
  for (let i = 0; i + count <= lines.length; i++) {
    if (!lines.slice(i, i + count).some(hasTitle)) starts.push(i);
  }
  if (!starts.length) return null;
  // Lieber Stellen, nach denen noch etwas kommt (für „noch mehr Zeilen“).
  const roomy = starts.filter((i) => lines.length - i >= count + 8);
  const pool = roomy.length ? roomy : starts;
  const start = pool[Math.floor(rng() * pool.length)];
  return lines.slice(start).map((l) => (hasTitle(l) ? maskTitle(l, title, hasTitle) : l));
}

// Ersetzt den Titel in einer Zeile durch Striche (z. B. „Oh ▁▁▁▁, yeah“).
function maskTitle(line, title, hasTitle) {
  const words = norm(title).split(" ").filter(Boolean);
  if (words.length) {
    const esc = (w) => w.split("").map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\u0300-\\u036f]?");
    const re = new RegExp(words.map(esc).join("[^\\p{L}\\p{N}]+"), "giu");
    const masked = line.normalize("NFD").replace(re, TITLE_MASK).normalize("NFC");
    if (!hasTitle(masked)) return masked;
  }
  return `${TITLE_MASK} (Zeile mit dem Titel)`;
}

export function pickKaraoke(song, results) {
  const core = norm(song.title);
  const artist = norm(song.artist.split(",")[0]);
  let best = null, bestScore = 0;
  for (const r of results || []) {
    if (!r || r.spotify_id === song.spotify_id) continue;
    const all = `${r.title} ${r.artist} ${r.album || ""}`.toLowerCase();
    if (!/karaoke|instrumental/.test(all)) continue;
    if (!core || !norm(r.title).includes(core)) continue;
    let score = 1;
    if (/karaoke|instrumental/.test(r.title.toLowerCase())) score += 2;
    if (artist && all.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9ß ]+/g, " ").replace(/\s+/g, " ").includes(artist)) score += 1;     // „Originally performed by …“
    if (/live|remix|cover/.test(r.title.toLowerCase())) score -= 1;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  return best;
}

// pool: [{id, display_name, songs:[{id, spotify_id, title, artist, played, is_joker, is_bluff, ...}]}]
// opponentIds: Personen des Teams, das NICHT rät.
// playedNow: Set von spotify_ids, die in diesem Spiel schon liefen
//            (zusätzlich zu "played" aus der Datenbank).
// Liefert {spotify_id, title, artist, album, cover_url, preview_url, pickedFrom, owners:[ids]} oder null.
export function pickSong(pool, opponentIds, playedNow = new Set(), rng = Math.random) {
  const opp = pool.filter((p) => opponentIds.includes(p.id));
  const available = (p) => p.songs.filter((s) => !s.played && !playedNow.has(s.spotify_id));
  const candidates = opp.filter((p) => available(p).length > 0);
  if (!candidates.length) return null;
  // Erst die Person zufällig, dann ihr Song: so ist jede Person gleich oft dran.
  const person = candidates[Math.floor(rng() * candidates.length)];
  const list = available(person);
  const song = list[Math.floor(rng() * list.length)];
  return { ...describeSong(pool, opponentIds, song.spotify_id), pickedFrom: person.id };
}

// Alle Besitzer (im Gegnerteam) eines Songs, plus Guilty-Pleasure-/Plot-Twist-Infos.
export function describeSong(pool, opponentIds, spotifyId) {
  const owners = [];
  let base = null, jokerOwners = [], bluffOwners = [];
  const anecdotes = [];
  for (const p of pool) {
    if (!opponentIds.includes(p.id)) continue;
    const s = p.songs.find((x) => x.spotify_id === spotifyId);
    if (!s) continue;
    base = base || s;
    owners.push(p.id);
    if (s.is_joker) jokerOwners.push(p.id);
    if (s.is_bluff) bluffOwners.push(p.id);
    if (s.anecdote) anecdotes.push({ owner: p.id, text: s.anecdote });
  }
  if (!base) return null;
  return {
    spotify_id: spotifyId, title: base.title, artist: base.artist, album: base.album,
    cover_url: base.cover_url, preview_url: base.preview_url, year: base.year || null,
    owners, jokerOwners, bluffOwners, anecdotes,
  };
}

// Streicht eine zufällige falsche Person. Es bleiben immer mindestens 2 übrig.
// Gibt die gestrichene id zurück oder null, wenn nicht (mehr) möglich.
export function strikeOption(opponentIds, owners, struck, rng = Math.random) {
  const remaining = opponentIds.filter((id) => !struck.includes(id));
  if (remaining.length <= 2) return null;
  const wrong = remaining.filter((id) => !owners.includes(id));
  if (!wrong.length) return null;
  return wrong[Math.floor(rng() * wrong.length)];
}

// Plot Twists: höchstens einer pro PLOT_TWIST_EVERY Songs in der Liste
// (mindestens einer). Bei 15 Songs also 2, bei 21 Songs 3.
// Die Datenbank (set_song_flag) prüft dieselbe Grenze – Zahl dort mit ändern.
export const PLOT_TWIST_EVERY = 7;

// ---- Bluff-Modus: Fremdsongs von der Standardliste --------------------
export const DECOY_USERNAME = "standardliste";
export const NOBODY = "__niemand";
// Zieht einen Fremdsong, der niemandem im Spiel gehört (und noch nicht dran war).
export function pickDecoy(decoySongs, pool, playedNow = new Set(), rng = Math.random) {
  const owned = new Set(pool.flatMap((p) => p.songs.map((s) => s.spotify_id)));
  const list = (decoySongs || []).filter((s) => !s.played && !playedNow.has(s.spotify_id) && !owned.has(s.spotify_id));
  if (!list.length) return null;
  const s = list[Math.floor(rng() * list.length)];
  return {
    spotify_id: s.spotify_id, title: s.title, artist: s.artist, album: s.album,
    cover_url: s.cover_url, preview_url: s.preview_url, year: s.year || null,
    owners: [], jokerOwners: [], bluffOwners: [], anecdotes: [], decoy: true,
  };
}
export function maxPlotTwists(songCount) {
  return Math.max(1, Math.floor(songCount / PLOT_TWIST_EVERY));
}

// Wertet einen Tipp aus.
//  owners:      wem der Song (im Gegnerteam) gehört
//  guessIds:    wen das Team genannt hat (eine oder mehrere Personen)
//  jokerOwners: bei wem der Song als Guilty Pleasure markiert ist
//  isBluff:     Song ist bei einem Besitzer Plot-Twist-Song
//  bet:         gesetzte Chips (0 = keine Wette)
//  geheimUnanimous: bei Geheimabstimmung, ob alle dasselbe getippt haben
// Regel: Jede genannte Person, der der Song gehört, bringt 1 Karte
// (2 Karten, wenn es ihr Guilty Pleasure ist). Ist auch nur eine
// genannte Person falsch, gibt es gar nichts.
// Plot Twist: durchschaut → ratendes Team +1 Chip; nicht durchschaut →
// das Team, dem der Song gehört, bekommt 1 Karte.
// Ergebnis: { correct, cards, guessChips, otherCards, lines:[Text] }
export function evaluateGuess({ owners, guessIds, jokerOwners = [], isBluff = false, bet = 0, geheimUnanimous = false,
  guiltyMultiplier = 2, plotTwistCards = 1, plotTwistChips = 1, geheimChips = 1,
  isDecoy = false, decoyFoundCards = 1, decoyFooledCards = 1, fooledCards = 0 }) {
  const lines = [];
  const guess = [...new Set(guessIds)];
  const saidNobody = guess.includes(NOBODY);
  const correct = isDecoy ? saidNobody : guess.length > 0 && !saidNobody && guess.every((g) => owners.includes(g));

  let cards = 0, guessChips = 0, otherCards = 0;
  if (isDecoy) {
    if (correct) { cards = decoyFoundCards; lines.push(`Fremdsong enttarnt, er gehört wirklich niemandem: +${decoyFoundCards} Karte${decoyFoundCards !== 1 ? "n" : ""}`); }
    else { otherCards = decoyFooledCards; lines.push(`Auf den Fremdsong reingefallen: +${decoyFooledCards} Karte${decoyFooledCards !== 1 ? "n" : ""} für das andere Team`); }
  } else if (saidNobody) {
    lines.push("Der Song gehört doch jemandem: keine Karte");
    if (fooledCards) { otherCards += fooledCards; lines.push(`Getäuscht: +${fooledCards} Karte${fooledCards !== 1 ? "n" : ""} für das andere Team`); }
  } else if (correct) {
    cards = guess.length;
    lines.push(guess.length > 1 ? `${guess.length} richtige Personen genannt: +${guess.length} Karten` : "Richtig zugeordnet: +1 Karte");
    const gp = guess.filter((g) => jokerOwners.includes(g)).length;
    const extra = gp * Math.max(0, guiltyMultiplier - 1);
    if (gp && extra) { cards += extra; lines.push(`Guilty Pleasure erraten: zählt ${guiltyMultiplier}-fach (+${extra} Karte${extra !== 1 ? "n" : ""})`); }
    if (owners.length > guess.length) lines.push(`Der Song gehört ${owners.length} Personen – ihr habt ${guess.length} davon genannt.`);
  } else {
    lines.push(guess.length > 1 ? "Mindestens eine genannte Person ist falsch: keine Karte" : "Falsch zugeordnet: keine Karte");
    if (fooledCards) { otherCards += fooledCards; lines.push(`Getäuscht: +${fooledCards} Karte${fooledCards !== 1 ? "n" : ""} für das andere Team`); }
  }
  if (isBluff) {
    if (correct) { guessChips += plotTwistChips; lines.push(`Plot Twist durchschaut: +${plotTwistChips} Chip${plotTwistChips !== 1 ? "s" : ""}`); }
    else { otherCards += plotTwistCards; lines.push(`Auf den Plot Twist reingefallen: +${plotTwistCards} Karte${plotTwistCards !== 1 ? "n" : ""} für das andere Team`); }
  }
  if (bet > 0) {
    if (correct) { guessChips += bet; lines.push(`Wette gewonnen: +${bet} Chips`); }
    else { guessChips -= bet; lines.push(`Wette verloren: −${bet} Chips`); }
  }
  if (geheimUnanimous && correct && geheimChips) { guessChips += geheimChips; lines.push(`Geheimabstimmung einstimmig: +${geheimChips} Chip${geheimChips !== 1 ? "s" : ""}`); }
  return { correct, cards, guessChips, otherCards, lines };
}

// ---- Spielmodus „Jeder gegen jeden“ ------------------------------------
// Keine Teams: Songs kommen von allen, alle zeigen gleichzeitig auf eine Person.
// Karten, die dort Sinn ergeben (ohne Chips und ohne Vorführen):
export const FFA_EVENTS = ["einwort", "rueckwaerts", "schneller", "langsamer", "verzerrer", "karaoke", "lyrics"];
export function ffaSettings(settings) {
  const w = Object.fromEntries(Object.entries(settings.eventWeights || {}).map(([k, v]) => [k, FFA_EVENTS.includes(k) ? v : 0]));
  return { ...settings, eventWeights: w };
}
// rightIds: wer richtig gezeigt hat. Gibt Karten pro Person zurück.
export function evaluateFfa({ owners, jokerOwners = [], isDecoy = false, rightIds, playerIds, guiltyMultiplier = 2, foolCards = 1 }) {
  const gains = {};
  const lines = [];
  const guessers = playerIds.filter((id) => !owners.includes(id));
  const right = guessers.filter((id) => rightIds.includes(id));
  const per = !isDecoy && jokerOwners.length ? guiltyMultiplier : 1;
  for (const id of right) gains[id] = (gains[id] || 0) + per;
  if (right.length) lines.push(`${right.length} von ${guessers.length} lagen richtig: je +${per} Karte${per !== 1 ? "n" : ""}${per > 1 ? " (Guilty Pleasure)" : ""}`);
  else lines.push("Niemand lag richtig.");
  const fooled = guessers.length - right.length;
  if (!isDecoy && fooled && foolCards) {
    for (const id of owners) gains[id] = (gains[id] || 0) + fooled * foolCards;
    lines.push(`${fooled} Person${fooled !== 1 ? "en" : ""} getäuscht: +${fooled * foolCards} Karte${fooled * foolCards !== 1 ? "n" : ""} für ${owners.length > 1 ? "jeden Besitzer" : "den Besitzer"}`);
  }
  return { gains, lines, right, guessers };
}

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
