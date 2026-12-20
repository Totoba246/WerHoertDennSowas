// Tests für die Spielregeln. Ausführen mit:  node tests/logic.test.mjs
import assert from "node:assert/strict";
import {
  evaluateGuess, pickSong, describeSong, strikeOption, drawEvent, mergeSettings, maxPlotTwists, eventTotal, EVENT_CARDS, pickKaraoke, pickDistorter, pickLyricLines, TITLE_MASK, pickDecoy, NOBODY, evaluateFfa, ffaSettings,
} from "../spielen/logic.js";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok -", name); };

const song = (spotify_id, extra = {}) => ({ id: spotify_id + "-row", spotify_id, title: spotify_id, artist: "X", played: false, is_joker: false, is_bluff: false, ...extra });
const pool = [
  { id: "anna", display_name: "Anna", songs: [song("A1"), song("SHARED"), song("J", { is_joker: true })] },
  { id: "ben", display_name: "Ben", songs: [song("B1", { is_bluff: true }), song("SHARED")] },
  { id: "cem", display_name: "Cem", songs: [song("C1", { played: true })] },
  { id: "dora", display_name: "Dora", songs: [song("SHARED"), song("D1")] }, // anderes Team
];
const opp = ["anna", "ben", "cem"];

test("eine Person, richtig", () => {
  const r = evaluateGuess({ owners: ["anna"], guessIds: ["anna"] });
  assert.equal(r.correct, true); assert.equal(r.cards, 1);
});
test("eine Person, falsch", () => {
  const r = evaluateGuess({ owners: ["anna"], guessIds: ["ben"] });
  assert.equal(r.correct, false); assert.equal(r.cards, 0);
});
test("geteilter Song, eine richtige Person reicht", () => {
  const r = evaluateGuess({ owners: ["anna", "ben"], guessIds: ["ben"] });
  assert.equal(r.correct, true); assert.equal(r.cards, 1);
});
test("geteilter Song, beide genannt = 2 Karten", () => {
  const r = evaluateGuess({ owners: ["anna", "ben"], guessIds: ["ben", "anna"] });
  assert.equal(r.correct, true); assert.equal(r.cards, 2);
});
test("Song gehört 3, zwei genannt = 2 Karten, alle drei = 3", () => {
  assert.equal(evaluateGuess({ owners: ["a", "b", "c"], guessIds: ["a", "b"] }).cards, 2);
  assert.equal(evaluateGuess({ owners: ["a", "b", "c"], guessIds: ["a", "b", "c"] }).cards, 3);
});
test("eine falsche Person dabei = gar nichts", () => {
  const r = evaluateGuess({ owners: ["anna"], guessIds: ["anna", "ben"] });
  assert.equal(r.correct, false); assert.equal(r.cards, 0);
  assert.equal(evaluateGuess({ owners: ["a", "b", "c"], guessIds: ["a", "b", "d"] }).cards, 0);
});
test("Guilty Pleasure zählt doppelt, nur bei der Person, die ihn markiert hat", () => {
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["anna"], jokerOwners: ["anna"] }).cards, 2);
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["ben"], jokerOwners: ["anna"] }).cards, 0);
  assert.equal(evaluateGuess({ owners: ["anna", "ben"], guessIds: ["anna", "ben"], jokerOwners: ["anna"] }).cards, 3);
  assert.equal(evaluateGuess({ owners: ["anna", "ben"], guessIds: ["ben"], jokerOwners: ["anna"] }).cards, 1);
});
test("Bluff: Chip für das richtige Team", () => {
  const ok = evaluateGuess({ owners: ["ben"], guessIds: ["ben"], isBluff: true });
  assert.equal(ok.guessChips, 1); assert.equal(ok.otherCards, 0); assert.equal(ok.cards, 1);
  const bad = evaluateGuess({ owners: ["ben"], guessIds: ["anna"], isBluff: true });
  assert.equal(bad.guessChips, 0); assert.equal(bad.otherCards, 1); assert.equal(bad.cards, 0);
});
test("Wette", () => {
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["anna"], bet: 3 }).guessChips, 3);
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["ben"], bet: 2 }).guessChips, -2);
});
test("Geheimabstimmung nur bei richtig und einstimmig", () => {
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["anna"], geheimUnanimous: true }).guessChips, 1);
  assert.equal(evaluateGuess({ owners: ["anna"], guessIds: ["ben"], geheimUnanimous: true }).guessChips, 0);
});
test("describeSong zählt nur Besitzer im Gegnerteam", () => {
  const d = describeSong(pool, opp, "SHARED");
  assert.deepEqual(d.owners.sort(), ["anna", "ben"]);
});
test("pickSong nimmt keine gespielten Songs", () => {
  for (let i = 0; i < 200; i++) {
    const s = pickSong(pool, ["cem"], new Set());
    assert.equal(s, null); // Cem hat nur einen gespielten Song
  }
  const seen = new Set();
  for (let i = 0; i < 300; i++) seen.add(pickSong(pool, opp, new Set(["A1"])).spotify_id);
  assert.ok(!seen.has("A1") && !seen.has("C1"));
  assert.ok(seen.has("SHARED") && seen.has("B1") && seen.has("J"));
});
test("strikeOption lässt mindestens 2 übrig und streicht nie den Besitzer", () => {
  for (let i = 0; i < 100; i++) {
    const s = strikeOption(opp, ["anna"], []);
    assert.ok(s === "ben" || s === "cem");
  }
  assert.equal(strikeOption(opp, ["anna"], ["ben"]), null);
  assert.equal(strikeOption(["a", "b", "c", "d"], ["a", "b"], ["c"]), "d");
  assert.equal(strikeOption(["a", "b", "c"], ["a", "b", "c"], []), null);
});
test("drawEvent: Wahrscheinlichkeit je Karte", () => {
  const off = mergeSettings({ eventWeights: Object.fromEntries(EVENT_CARDS.map((c) => [c.id, 0])) });
  for (let i = 0; i < 50; i++) assert.equal(drawEvent(off), null);
  const only = mergeSettings({ eventWeights: { ...Object.fromEntries(EVENT_CARDS.map((c) => [c.id, 0])), rueckwaerts: 100 } });
  for (let i = 0; i < 50; i++) assert.equal(drawEvent(only), "rueckwaerts");
  // 30 % Pantomime, 10 % Turbo, Rest nichts: grob prüfen mit festen Zufallszahlen
  const mix = mergeSettings({ eventWeights: { ...Object.fromEntries(EVENT_CARDS.map((c) => [c.id, 0])), pantomime: 30, schneller: 10 } });
  assert.equal(drawEvent(mix, () => 0.10), "pantomime");
  assert.equal(drawEvent(mix, () => 0.35), "schneller");
  assert.equal(drawEvent(mix, () => 0.50), null);
  // Summe über 100 %: immer eine Karte
  const over = mergeSettings({ eventWeights: { ...Object.fromEntries(EVENT_CARDS.map((c) => [c.id, 0])), intro: 80, karaoke: 80 } });
  assert.equal(drawEvent(over, () => 0.99), "karaoke");
  assert.equal(eventTotal(over), 160);
});

test("alte Einstellungen (Schalter + Gesamtchance) werden umgerechnet", () => {
  const s = mergeSettings({ eventChance: 20, events: { pantomime: true, summen: false, intro: true, einwort: false, geheim: false } });
  assert.equal(s.eventWeights.pantomime, 10); assert.equal(s.eventWeights.intro, 10);
  assert.equal(s.eventWeights.summen, 0); assert.equal(s.eventWeights.rueckwaerts, 0);
  assert.equal(s.events, undefined);
});

test("Anekdoten landen in describeSong", () => {
  const p2 = [{ id: "x", songs: [song("S", { anecdote: "Lief bei meiner Hochzeit" })] }, { id: "y", songs: [song("S")] }];
  const d = describeSong(p2, ["x", "y"], "S");
  assert.deepEqual(d.anecdotes, [{ owner: "x", text: "Lief bei meiner Hochzeit" }]);
});

test("Plot Twists: 1 pro 7 Songs, mindestens 1", () => {
  assert.equal(maxPlotTwists(0), 1); assert.equal(maxPlotTwists(13), 1);
  assert.equal(maxPlotTwists(14), 2); assert.equal(maxPlotTwists(15), 2);
  assert.equal(maxPlotTwists(21), 3); assert.equal(maxPlotTwists(28), 4);
});

test("Karaoke-Version finden", () => {
  const song = { spotify_id: "ORIG", title: "Mr. Brightside", artist: "The Killers" };
  const res = [
    { spotify_id: "ORIG", title: "Mr. Brightside", artist: "The Killers" },
    { spotify_id: "LIVE", title: "Mr. Brightside - Live", artist: "The Killers" },
    { spotify_id: "OTHER", title: "Somebody Told Me (Karaoke Version)", artist: "Karaoke Hits" },
    { spotify_id: "K1", title: "Mr. Brightside (Karaoke Version)", artist: "Sing2Piano", album: "Karaoke Hits" },
    { spotify_id: "K2", title: "Mr. Brightside (Karaoke Version) [Originally Performed by The Killers]", artist: "Ameritz" },
  ];
  assert.equal(pickKaraoke(song, res).spotify_id, "K2");
  assert.equal(pickKaraoke(song, res.slice(0, 3)), null);
});

test("Einstellbare Wertung", () => {
  const r = evaluateGuess({ owners: ["a"], guessIds: ["a"], jokerOwners: ["a"], guiltyMultiplier: 3 });
  assert.equal(r.cards, 3);
  const p = evaluateGuess({ owners: ["a"], guessIds: ["b"], isBluff: true, plotTwistCards: 2 });
  assert.equal(p.otherCards, 2);
  const s = mergeSettings({ eventSeconds: 45, eventWeights: { instrumental: 7 } });
  assert.equal(s.singenSeconds, 45); assert.equal(s.eventWeights.karaoke, 7); assert.equal(s.eventWeights.instrumental, undefined);
  const only = mergeSettings({ distorters: { hoch: false, tief: false, baby: false, kaktus: false, alien: false } });
  for (let i = 0; i < 20; i++) assert.equal(pickDistorter(only), "wackel");
});

test("lange Listen kommen nicht öfter dran", () => {
  const many = { id: "viel", songs: Array.from({ length: 200 }, (_, i) => song("V" + i)) };
  const few = { id: "wenig", songs: Array.from({ length: 15 }, (_, i) => song("W" + i)) };
  const count = { viel: 0, wenig: 0 };
  for (let i = 0; i < 4000; i++) count[pickSong([many, few], ["viel", "wenig"]).pickedFrom]++;
  assert.ok(Math.abs(count.viel - count.wenig) < 400, JSON.stringify(count));
});

test("Lyrics: Start ohne Titel, danach alles bis zum Ende, Titel geschwärzt", () => {
  const text = "[Verse 1]\nZeile eins\nZeile zwei\nZeile drei\nZeile vier\nZeile fünf\n\n[Chorus]\nOh Mein Lied, mein Lied\nZeile sechs\nMEIN-LIED!";
  for (let k = 0; k < 30; k++) {
    const l = pickLyricLines(text, "Mein Lied (Remastered 2011)", 3);
    assert.ok(l.length >= 3, String(l.length));
    assert.ok(l.slice(0, 3).every((x) => !x.includes(TITLE_MASK)), l.join("|"));
    assert.ok(l.every((x) => !/mein\W+lied/i.test(x) && !x.startsWith("[")), l.join("|"));
    assert.equal(l[l.length - 1], `${TITLE_MASK}!`);
  }
  const l = pickLyricLines(text, "Mein Lied", 3, () => 0);
  assert.deepEqual(l, ["Zeile eins", "Zeile zwei", "Zeile drei", "Zeile vier", "Zeile fünf", `Oh ${TITLE_MASK}, ${TITLE_MASK}`, "Zeile sechs", `${TITLE_MASK}!`]);
  assert.equal(pickLyricLines("Mein Lied\nMein Lied", "Mein Lied", 1), null);
  assert.equal(pickLyricLines("", "X"), null);
  assert.deepEqual(pickLyricLines("Café del Mar hier\nNix\nNix2", "Cafe del Mar", 1, () => 0), ["Nix", "Nix2"]);
});

test("Bluff-Modus: Fremdsongs", () => {
  const decoys = [song("A1"), song("X1"), song("X2", { played: true })];
  for (let k = 0; k < 20; k++) {
    const d = pickDecoy(decoys, pool, new Set());
    assert.equal(d.spotify_id, "X1"); assert.equal(d.decoy, true); assert.deepEqual(d.owners, []);
  }
  assert.equal(pickDecoy(decoys, pool, new Set(["X1"])), null);
  let r = evaluateGuess({ owners: [], guessIds: [NOBODY], isDecoy: true, bet: 2 });
  assert.equal(r.correct, true); assert.equal(r.cards, 1); assert.equal(r.guessChips, 2); assert.equal(r.otherCards, 0);
  r = evaluateGuess({ owners: [], guessIds: ["anna"], isDecoy: true, bet: 1, decoyFooledCards: 2 });
  assert.equal(r.correct, false); assert.equal(r.cards, 0); assert.equal(r.otherCards, 2); assert.equal(r.guessChips, -1);
  r = evaluateGuess({ owners: ["anna"], guessIds: [NOBODY] });
  assert.equal(r.correct, false); assert.equal(r.cards, 0); assert.equal(r.otherCards, 0);
  assert.equal(mergeSettings({}).bluffDecoyPercent, 25);
  // Bluff-Modus: getäuscht = Karte fürs andere Team, auch bei echten Songs
  r = evaluateGuess({ owners: ["anna"], guessIds: ["ben"], fooledCards: 1 });
  assert.equal(r.otherCards, 1); assert.equal(r.cards, 0);
  r = evaluateGuess({ owners: ["anna"], guessIds: [NOBODY], fooledCards: 1 });
  assert.equal(r.otherCards, 1);
  r = evaluateGuess({ owners: ["anna"], guessIds: ["anna"], fooledCards: 1 });
  assert.equal(r.otherCards, 0); assert.equal(r.cards, 1);
  r = evaluateGuess({ owners: ["anna"], guessIds: ["ben"] });
  assert.equal(r.otherCards, 0);
});

test("Jeder gegen jeden: Wertung", () => {
  const ids = ["a", "b", "c", "d", "e"];
  let r = evaluateFfa({ owners: ["a"], rightIds: ["b", "c", "a"], playerIds: ids });
  assert.deepEqual(r.gains, { b: 1, c: 1, a: 2 });
  r = evaluateFfa({ owners: ["a"], jokerOwners: ["a"], rightIds: ["b"], playerIds: ids, guiltyMultiplier: 3, foolCards: 2 });
  assert.deepEqual(r.gains, { b: 3, a: 6 });
  r = evaluateFfa({ owners: ["a", "b"], rightIds: [], playerIds: ids });
  assert.deepEqual(r.gains, { a: 3, b: 3 });
  r = evaluateFfa({ owners: [], isDecoy: true, rightIds: ["e"], playerIds: ids });
  assert.deepEqual(r.gains, { e: 1 });
  const fs = ffaSettings({ eventWeights: { pantomime: 5, lyrics: 3, singen: 4 } });
  assert.deepEqual(fs.eventWeights, { pantomime: 0, lyrics: 3, singen: 0 });
});

console.log(`\nAlle ${n} Regel-Tests OK`);
