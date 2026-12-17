// =====================================================================
//  Filterkarten: spielt die 30-Sekunden-Hörprobe eines Songs verfremdet ab.
// ---------------------------------------------------------------------
//  Spotify lässt keinen Zugriff auf den Ton zu (Kopierschutz), deshalb
//  nehmen wir die frei verfügbare Hörprobe von Apple (iTunes) und
//  bearbeiten sie im Browser mit der Web Audio API.
//  Klappt das nicht (keine Hörprobe gefunden, Browser blockt), meldet
//  prepare() einen Fehler und das Spiel läuft mit dem normalen Song weiter.
// =====================================================================
import { applePreview } from "../assets/api.js";
import { reverseChannels, splitVocals, normalize } from "./dsp.js";

let ctx = null;
function audioCtx() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

// Hörprobe holen und dekodieren. Ergebnis wird je Song gemerkt.
const decoded = new Map();
async function loadPreview(song) {
  if (decoded.has(song.spotify_id)) return decoded.get(song.spotify_id);
  // Erst die bei Spotify gespeicherte Hörprobe (gibt es oft nicht mehr), dann die von Apple.
  let data = null, lastErr = "keine Hörprobe gefunden";
  const tryUrl = async (url) => {
    if (!url || data) return;
    try {
      const res = await fetch(url, { mode: "cors" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      data = await res.arrayBuffer();
    } catch (e) { lastErr = e.message; }
  };
  await tryUrl(song.preview_url);
  if (!data) await tryUrl(await applePreview(song.title, song.artist));
  if (!data) throw new Error("Hörprobe konnte nicht geladen werden (" + lastErr + ").");
  const buf = await audioCtx().decodeAudioData(data);
  decoded.set(song.spotify_id, buf);
  return buf;
}

function toBuffer(channels, sampleRate) {
  const c = audioCtx();
  const out = c.createBuffer(channels.length, channels[0].length, sampleRate);
  channels.forEach((ch, i) => out.copyToChannel(ch, i));
  return out;
}

// Bereitet den verfremdeten Ton vor. effect = Karten-id, distorter = Verzerrer-id (oder null).
// Liefert ein Objekt mit play()/stop().
export async function prepare(song, effect, distorter) {
  const src = await loadPreview(song);
  const chans = Array.from({ length: src.numberOfChannels }, (_, i) => src.getChannelData(i));
  let buffer = src;
  if (effect === "rueckwaerts") {
    buffer = toBuffer(reverseChannels(chans), src.sampleRate);
  } else if (["instrumental", "gesang", "gesangverzerrt"].includes(effect)) {
    if (chans.length < 2) throw new Error("Die Hörprobe ist mono, Gesang und Musik lassen sich nicht trennen.");
    const { vocals, instL, instR } = splitVocals(chans[0], chans[1], src.sampleRate);
    buffer = effect === "instrumental"
      ? toBuffer(normalize([instL, instR]), src.sampleRate)
      : toBuffer(normalize([vocals, vocals]), src.sampleRate);
  }
  const rate = effect === "schneller" ? 1.6 : effect === "langsamer" ? 0.6 : 1;
  return new FilterSound(buffer, rate, distorter);
}

class FilterSound {
  constructor(buffer, rate, distorter) {
    this.buffer = buffer; this.rate = rate; this.distorter = distorter;
    this.nodes = []; this.source = null; this.onended = null;
  }
  get playing() { return !!this.source; }
  get duration() { return this.buffer.duration / this.rate; }

  play() {
    this.stop();
    const c = audioCtx();
    const src = c.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.rate;
    const out = c.createGain();
    out.gain.value = 0.9;
    const last = buildDistorter(c, src, this.distorter, this.nodes);
    last.connect(out); out.connect(c.destination);
    this.nodes.push(out);
    src.onended = () => { if (this.source === src) { this.source = null; this.onended?.(); } };
    src.start();
    this.source = src;
  }

  stop() {
    if (this.source) { const s = this.source; this.source = null; try { s.stop(); } catch { /* schon aus */ } }
    for (const n of this.nodes) { try { n.stop?.(); } catch { /* egal */ } try { n.disconnect(); } catch { /* egal */ } }
    this.nodes = [];
  }
}

// Baut die Kette für einen Verzerrer. Gibt den letzten Knoten zurück.
function buildDistorter(c, input, id, keep) {
  const osc = (type, freq) => { const o = c.createOscillator(); o.type = type; o.frequency.value = freq; o.start(); keep.push(o); return o; };
  const gain = (v) => { const g = c.createGain(); g.gain.value = v; keep.push(g); return g; };
  const filter = (type, freq, q = 1) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; keep.push(f); return f; };
  const shaper = (amount) => {
    const s = c.createWaveShaper(); const n = 2048; const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x)); }
    s.curve = curve; keep.push(s); return s;
  };
  // Ringmodulator: Ton wird mit einer Schwingung multipliziert → metallisch.
  const ring = (freq) => { const g = gain(0); osc("sine", freq).connect(g.gain); input.connect(g); return g; };

  switch (id) {
    case "roboter": { const r = ring(55); const d = c.createDelay(); d.delayTime.value = 0.012; keep.push(d);
      const fb = gain(0.5); r.connect(d); d.connect(fb); fb.connect(d); const m = gain(1); r.connect(m); d.connect(m); return m; }
    case "alien": return ring(420);
    case "telefon": { const hp = filter("highpass", 500); const lp = filter("lowpass", 2600); const sh = shaper(8);
      input.connect(hp); hp.connect(lp); lp.connect(sh); const g = gain(0.6); sh.connect(g); return g; }
    case "unterwasser": { const lp = filter("lowpass", 450, 6); const lfo = osc("sine", 0.7); const depth = gain(250);
      lfo.connect(depth); depth.connect(lp.frequency); input.connect(lp); return lp; }
    case "megafon": { const bp = filter("bandpass", 1500, 0.8); const sh = shaper(40); input.connect(bp); bp.connect(sh);
      const g = gain(0.5); sh.connect(g); return g; }
    case "wackel": { // Tonhöhe schwankt wie bei einer leiernden Kassette
      const d = c.createDelay(); d.delayTime.value = 0.03; keep.push(d);
      const lfo = osc("sine", 4.5); const depth = gain(0.012); lfo.connect(depth); depth.connect(d.delayTime);
      input.connect(d); return d; }
    case "halle": { const d = c.createDelay(1); d.delayTime.value = 0.28; keep.push(d); const fb = gain(0.62); const lp = filter("lowpass", 2500);
      const m = gain(0.8); input.connect(m); input.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(m); return m; }
    default: return input;
  }
}
