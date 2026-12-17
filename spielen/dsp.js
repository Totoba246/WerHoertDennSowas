// =====================================================================
//  Audio-Rechnungen für die Filterkarten (reines JavaScript, ohne
//  Browser). Getestet mit tests/dsp.test.mjs.
// =====================================================================

// Umgedrehte Kopie jedes Kanals.
export function reverseChannels(channels) {
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0, n = ch.length; i < n; i++) out[i] = ch[n - 1 - i];
    return out;
  });
}

// Lautstärke angleichen (Spitze auf target), damit gefilterte Signale nicht zu leise sind.
export function normalize(channels, target = 0.9) {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak < 1e-6) return channels;
  const g = target / peak;
  return channels.map((ch) => ch.map((v) => v * g));
}

// Zeitdehnung ohne Tonhöhenänderung (WSOLA): Länge × factor.
// Kurze Stücke werden überlappend aneinandergelegt, jeweils dort, wo sie am
// besten zum vorherigen Stück passen (sonst knackt und flattert es).
export function timeStretch(channels, factor, { win = 2048, tol = 512 } = {}) {
  const n = channels[0].length;
  const hopS = win / 2;              // Abstand der Stücke in der Ausgabe
  const hopA = hopS / factor;        // Abstand der Stücke im Original
  const outLen = Math.floor(n * factor);
  const w = new Float32Array(win);
  for (let i = 0; i < win; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win);
  const mono = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i];
  const out = channels.map(() => new Float32Array(outLen + win));
  const at = (i) => (i >= 0 && i < n ? mono[i] : 0);
  let prev = 0;
  for (let k = 0; k * hopS < outLen; k++) {
    const nominal = Math.round(k * hopA);
    let start = nominal;
    if (k > 0) {
      // Ziel: das Stück, das auf das vorige natürlich folgen würde.
      const target = prev + hopS;
      let best = -Infinity;
      for (let d = -tol; d <= tol; d += 4) {
        const cand = nominal + d;
        let c = 0;
        for (let i = 0; i < hopS; i += 4) c += at(target + i) * at(cand + i);
        if (c > best) { best = c; start = cand; }
      }
    }
    const o = k * hopS;
    for (let ch = 0; ch < channels.length; ch++) {
      const src = channels[ch], dst = out[ch];
      for (let i = 0; i < win; i++) {
        const idx = start + i;
        if (idx >= 0 && idx < n) dst[o + i] += src[idx] * w[i];
      }
    }
    prev = start;
  }
  return out.map((ch) => ch.subarray(0, outLen));
}

// Lineares Umrechnen auf eine andere Länge (schneller abspielen = höher).
function resample(ch, newLen) {
  const out = new Float32Array(newLen);
  const step = (ch.length - 1) / Math.max(1, newLen - 1);
  for (let i = 0; i < newLen; i++) {
    const x = i * step, j = Math.floor(x), f = x - j;
    out[i] = ch[j] * (1 - f) + (ch[j + 1] ?? ch[j]) * f;
  }
  return out;
}

// Tonhöhe ändern, Tempo bleibt gleich. factor 2 = eine Oktave höher, 0.5 = tiefer.
export function pitchShift(channels, factor) {
  const n = channels[0].length;
  return timeStretch(channels, factor).map((ch) => resample(ch, n));
}
