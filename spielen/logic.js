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
  // Titel und Interpret erkannt = 2 Chips statt 1. Bei der Auflösung läuft der Song normal.
  {
    id: "rueckwaerts", name: "Rückwärts", icon: "⏪", filter: true, titleChips: 2,
    text: "Der Song läuft rückwärts. Erkennt ihr ihn trotzdem?",
  },
  {
    id: "schneller", name: "Turbo", icon: "⏩", filter: true, titleChips: 2,
    text: "Der Song läuft viel zu schnell (und dadurch auch höher).",
  },
  {
    id: "langsamer", name: "Zeitlupe", icon: "🐌", filter: true, titleChips: 2,
    text: "Der Song läuft viel zu langsam (und dadurch auch tiefer).",
  },
  {
    id: "verzerrer", name: "Stimmverzerrer", icon: "🤖", filter: true, titleChips: 2,
    text: "Der Song läuft durch einen zufälligen Verzerrer. Welcher es ist, verrät die Auflösung.",
  },
  {
    id: "instrumental", name: "Nur Instrumental", icon: "🎸", filter: true, titleChips: 2,
    text: "Der Gesang wird so gut es geht herausgefiltert. Ihr hört (fast) nur die Musik.",
  },
  {
    id: "gesang", name: "Nur Gesang", icon: "🎤", filter: true, titleChips: 2,
    text: "Die Musik wird so gut es geht herausgefiltert. Ihr hört (fast) nur die Stimme.",
  },
  {
    id: "gesangverzerrt", name: "Gesang + Verzerrer", icon: "👽", filter: true, titleChips: 2,
    text: "Nur die Stimme, und die läuft auch noch durch einen zufälligen Verzerrer. Viel Glück!",
  },
];

// Verzerrer für „Stimmverzerrer“ und „Gesang + Verzerrer“. Einer wird zufällig gezogen.
export const DISTORTERS = [
  { id: "roboter", name: "Roboter" },
  { id: "alien", name: "Alien" },
  { id: "telefon", name: "Altes Telefon" },
  { id: "unterwasser", name: "Unterwasser" },
  { id: "megafon", name: "Megafon" },
  { id: "wackel", name: "Wackelkassette" },
  { id: "halle", name: "Riesenhalle" },
];

export const DEFAULT_SETTINGS = {
  targetCards: 10,        // Zielanzahl Karten, gleich für beide Teams
  // Wahrscheinlichkeit pro Zug in Prozent, je Ereigniskarte. 0 = Karte aus.
  // Der Rest bis 100 % ist „keine Ereigniskarte“.
  eventWeights: {
    pantomime: 5, summen: 4, intro: 4, einwort: 4, geheim: 0,
    rueckwaerts: 2, schneller: 2, langsamer: 2, verzerrer: 2, instrumental: 2, gesang: 2, gesangverzerrt: 1,
  },
  eventSeconds: 30,       // Zeit für Pantomime und Summen
  introSeconds: 5,        // So lange läuft das Intro
  titleShowSeconds: 4,    // So lange wird der Titel bei Pantomime angezeigt
  startChips: 2,
  maxBet: 3,
  exchange: false,        // Chips gegen Karten tauschen erlaubt?
  exchangeRate: 5,        // so viele Chips für 1 Karte
  anecdoteReward: "2chips", // Anekdote erraten: "1chip", "2chips" oder "1card"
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
  delete out.events; delete out.eventChance;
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

// Zufälliger Verzerrer (für die Verzerrer-Karten).
export function pickDistorter(rng = Math.random) {
  return DISTORTERS[Math.floor(rng() * DISTORTERS.length)].id;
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
    cover_url: base.cover_url, preview_url: base.preview_url,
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
export function evaluateGuess({ owners, guessIds, jokerOwners = [], isBluff = false, bet = 0, geheimUnanimous = false }) {
  const lines = [];
  const guess = [...new Set(guessIds)];
  const correct = guess.length > 0 && guess.every((g) => owners.includes(g));

  let cards = 0, guessChips = 0, otherCards = 0;
  if (correct) {
    cards = guess.length;
    lines.push(guess.length > 1 ? `${guess.length} richtige Personen genannt: +${guess.length} Karten` : "Richtig zugeordnet: +1 Karte");
    const gp = guess.filter((g) => jokerOwners.includes(g)).length;
    if (gp) { cards += gp; lines.push(`Guilty Pleasure erraten: zählt doppelt (+${gp} Karte${gp > 1 ? "n" : ""})`); }
    if (owners.length > guess.length) lines.push(`Der Song gehört ${owners.length} Personen – ihr habt ${guess.length} davon genannt.`);
  } else if (guess.length > 1) {
    lines.push("Mindestens eine genannte Person ist falsch: keine Karte");
  } else {
    lines.push("Falsch zugeordnet: keine Karte");
  }
  if (isBluff) {
    if (correct) { guessChips += 1; lines.push("Plot Twist durchschaut: +1 Chip"); }
    else { otherCards += 1; lines.push("Auf den Plot Twist reingefallen: +1 Karte für das andere Team"); }
  }
  if (bet > 0) {
    if (correct) { guessChips += bet; lines.push(`Wette gewonnen: +${bet} Chips`); }
    else { guessChips -= bet; lines.push(`Wette verloren: −${bet} Chips`); }
  }
  if (geheimUnanimous && correct) { guessChips += 1; lines.push("Geheimabstimmung einstimmig: +1 Chip"); }
  return { correct, cards, guessChips, otherCards, lines };
}

export function shuffle(arr, rng = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
