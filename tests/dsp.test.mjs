// Tests für die Audio-Filter (node tests/dsp.test.mjs)
import assert from "node:assert/strict";
import { reverseChannels, normalize, pitchShift, timeStretch } from "../spielen/dsp.js";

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

test("normalize hebt leise Signale an", () => {
  const [a] = normalize([Float32Array.from([0.1, -0.2])], 0.8);
  assert.ok(Math.abs(a[1] + 0.8) < 1e-6);
});

test("Tonhöhe: höher und tiefer bei gleicher Länge", () => {
  const t = tone(440, 2);
  const t0 = Date.now();
  const [up] = pitchShift([t], 2);
  const [down] = pitchShift([t], 0.5);
  console.log(`   (2 s Mono hoch+runter in ${Date.now() - t0} ms)`);
  assert.equal(up.length, t.length); assert.equal(down.length, t.length);
  assert.ok(level(up, 880) > 0.3, "880 Hz nach oben " + level(up, 880));
  assert.ok(level(up, 440) < 0.05, "440 Hz weg " + level(up, 440));
  assert.ok(level(down, 220) > 0.3, "220 Hz nach unten " + level(down, 220));
  const [long] = timeStretch([t], 1.5);
  assert.equal(long.length, Math.floor(t.length * 1.5));
});

console.log(`\nAlle ${n} Filter-Tests OK`);
