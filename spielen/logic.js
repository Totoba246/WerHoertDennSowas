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
];

export const DEFAULT_SETTINGS = {
  targetCards: 10,        // Zielanzahl Karten, gleich für beide Teams
  eventChance: 25,        // Prozent Wahrscheinlichkeit für eine Ereigniskarte pro Zug
  events: { pantomime: true, summen: true, intro: true, einwort: true, geheim: false },
  eventSeconds: 30,       // Zeit für Pantomime und Summen
  introSeconds: 5,        // So lange läuft das Intro
  titleShowSeconds: 4,    // So lange wird der Titel bei Pantomime angezeigt
  startChips: 2,
  maxBet: 3,
  exchange: false,        // Chips gegen Karten tauschen erlaubt?
  exchangeRate: 5,        // so viele Chips für 1 Karte
};

export function mergeSettings(s) {
  return { ...DEFAULT_SETTINGS, ...(s || {}), events: { ...DEFAULT_SETTINGS.events, ...(s?.events || {}) } };
}

// Zieht (oder nicht) eine Ereigniskarte. rng() liefert 0..1.
export function drawEvent(settings, rng = Math.random) {
  const enabled = EVENT_CARDS.filter((c) => settings.events?.[c.id]);
  if (!enabled.length) return null;
  if (rng() * 100 >= settings.eventChance) return null;
  return enabled[Math.floor(rng() * enabled.length)].id;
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
  for (const p of pool) {
    if (!opponentIds.includes(p.id)) continue;
    const s = p.songs.find((x) => x.spotify_id === spotifyId);
    if (!s) continue;
    base = base || s;
    owners.push(p.id);
    if (s.is_joker) jokerOwners.push(p.id);
    if (s.is_bluff) bluffOwners.push(p.id);
  }
  if (!base) return null;
  return {
    spotify_id: spotifyId, title: base.title, artist: base.artist, album: base.album,
    cover_url: base.cover_url, preview_url: base.preview_url,
    owners, jokerOwners, bluffOwners,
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
