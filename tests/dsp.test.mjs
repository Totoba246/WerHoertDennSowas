// Tests für die Audio-Filter (node tests/dsp.test.mjs)
import assert from "node:assert/strict";
import { reverseChannels, splitVocals, normalize } from "../spielen/dsp.js";

let n = 0;
const test = (name, fn) => { fn(); n++; console.log("ok -", name); };
const SR = 44100;
const tone = (f, secs = 1, amp = 0.5) => Float32Array.from({ length: SR * secs }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / SR));
const add = (a, b) => a.map((v, i) => v + b[i]);
// Stärke einer Frequenz (Goertzel), nur Mitte des Signals, um Ränder zu meiden
function level(sig, f) {
  const from = Math.floor(sig.length * 0.25), to = Math.floor(sig.length * 0.75);
  const w = (2 * Math.PI * f) / SR, c = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = from; i < to; i++) { const s0 = sig[i] + c * s1 - s2; s2 = s1; s1 = s0; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / ((to - from) / 2);
}

test("rückwärts", () => {
  const [r] = reverseChannels([Float32Array.from([1, 2, 3])]);
  assert.deepEqual([...r], [3, 2, 1]);
});

test("Mitte (Gesang) und Seite (Musik) werden getrennt", () => {
  const voice = tone(440), guitar = tone(1000), bass = tone(60);
  const L = add(add(voice, guitar), bass); // Gitarre nur links
  const R = add(voice, bass);
  const t0 = Date.now();
  const { vocals, instL, instR } = splitVocals(L, R, SR);
  const ms = Date.now() - t0;
  // Gesang: Stimme fast vollständig, Gitarre und Bass kaum
  assert.ok(level(vocals, 440) > 0.4, "Stimme im Gesang " + level(vocals, 440));
  assert.ok(level(vocals, 1000) < 0.08, "Gitarre im Gesang " + level(vocals, 1000));
  assert.ok(level(vocals, 60) < 0.05, "Bass im Gesang " + level(vocals, 60));
  // Musik: Gitarre und Bass bleiben, Stimme fast weg
  assert.ok(level(instL, 1000) > 0.4, "Gitarre in Musik " + level(instL, 1000));
  assert.ok(level(instL, 60) > 0.4, "Bass in Musik");
  assert.ok(level(instR, 440) < 0.08, "Stimme in Musik " + level(instR, 440));
  console.log(`   (1 s Stereo in ${ms} ms)`);
});

test("normalize hebt leise Signale an", () => {
  const [a] = normalize([Float32Array.from([0.1, -0.2])], 0.8);
  assert.ok(Math.abs(a[1] + 0.8) < 1e-6);
});

console.log(`\nAlle ${n} Filter-Tests OK`);
