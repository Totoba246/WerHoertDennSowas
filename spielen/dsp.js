// =====================================================================
//  Audio-Rechnungen für die Filterkarten (reines JavaScript, ohne
//  Browser). Getestet mit tests/dsp.test.mjs.
// ---------------------------------------------------------------------
//  Gesang und Musik lassen sich ohne KI nicht sauber trennen. Wir nutzen
//  einen bekannten Trick: Gesang ist fast immer genau in der Mitte
//  abgemischt (links und rechts gleich), viele Instrumente nicht.
//  Was links und rechts gleich klingt, ist „Mitte“ → Gesang.
//  Das klappt bei manchen Songs sehr gut, bei anderen nur halb.
// =====================================================================

// Umgedrehte Kopie jedes Kanals.
export function reverseChannels(channels) {
  return channels.map((ch) => {
    const out = new Float32Array(ch.length);
    for (let i = 0, n = ch.length; i < n; i++) out[i] = ch[n - 1 - i];
    return out;
  });
}

// Iterative Radix-2-FFT (in place). inverse = true für die Rücktransformation (ohne 1/N).
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inverse ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

// Teilt ein Stereo-Signal in „Mitte“ (≈ Gesang) und den Rest (≈ Musik).
//  left, right: Float32Array, sampleRate in Hz
//  Ergebnis: { vocals: Float32Array (mono), instL, instR }
//  Nur Frequenzen zwischen lowHz und highHz zählen als Gesang, damit Bass
//  und Schlagzeug-Becken (auch oft in der Mitte) in der Musik bleiben.
export function splitVocals(left, right, sampleRate, { size = 2048, lowHz = 150, highHz = 7500, sharpness = 3 } = {}) {
  const n = left.length;
  const hop = size / 4;
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  // Hann-Fenster mit 75 % Überlappung addieren sich zu 2 → am Ende halbieren.
  const norm = 0.5;
  const lowBin = Math.floor((lowHz * size) / sampleRate);
  const highBin = Math.ceil((highHz * size) / sampleRate);

  const center = new Float32Array(n + size);
  const lr = new Float64Array(size), li = new Float64Array(size);
  const rr = new Float64Array(size), ri = new Float64Array(size);
  const cr = new Float64Array(size), ci = new Float64Array(size);

  for (let start = -size + hop; start < n; start += hop) {
    for (let i = 0; i < size; i++) {
      const idx = start + i;
      const inside = idx >= 0 && idx < n;
      lr[i] = inside ? left[idx] * win[i] : 0; li[i] = 0;
      rr[i] = inside ? right[idx] * win[i] : 0; ri[i] = 0;
    }
    fft(lr, li, false); fft(rr, ri, false);
    cr.fill(0); ci.fill(0);
    for (let k = lowBin; k <= highBin && k <= size / 2; k++) {
      // Ähnlichkeit von links und rechts in diesem Frequenzband: 1 = gleich, 0 = verschieden.
      const dot = lr[k] * rr[k] + li[k] * ri[k];
      const pow = lr[k] * lr[k] + li[k] * li[k] + rr[k] * rr[k] + ri[k] * ri[k] + 1e-12;
      const m = Math.pow(Math.max(0, (2 * dot) / pow), sharpness);
      cr[k] = m * 0.5 * (lr[k] + rr[k]);
      ci[k] = m * 0.5 * (li[k] + ri[k]);
      if (k > 0 && k < size / 2) { cr[size - k] = cr[k]; ci[size - k] = -ci[k]; }
    }
    fft(cr, ci, true);
    for (let i = 0; i < size; i++) {
      const idx = start + i;
      if (idx >= 0 && idx < n) center[idx] += (cr[i] / size) * norm;
    }
  }

  const vocals = center.subarray(0, n);
  const instL = new Float32Array(n), instR = new Float32Array(n);
  for (let i = 0; i < n; i++) { instL[i] = left[i] - vocals[i]; instR[i] = right[i] - vocals[i]; }
  return { vocals: Float32Array.from(vocals), instL, instR };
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
