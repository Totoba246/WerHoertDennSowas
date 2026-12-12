// =====================================================================
//  Abspielen beim Spielen. Zwei Varianten mit gleicher Bedienung:
//
//  EmbedPlayer  (Standard, ohne Einrichtung)
//    Nutzt den offiziellen Spotify-Embed-Player über die iFrame-API.
//    Der Player liegt unter einer Abdeckung, damit niemand Titel und
//    Cover sieht. Ist man im selben Browser bei open.spotify.com mit
//    Premium eingeloggt, laufen ganze Songs, sonst ~30 s Vorschau.
//
//  SdkPlayer  (optional, „Spotify-Player (Premium)“)
//    Nutzt das Spotify Web Playback SDK: der Browser wird selbst zu
//    einem Spotify-Gerät. Braucht SPOTIFY_CLIENT_ID in config.js, ein
//    Premium-Konto und einmal „Mit Spotify verbinden“. Liegt ganz ohne
//    sichtbare Spotify-Oberfläche.
//
//  Beide melden über onUpdate({position, duration, paused}) in ms.
// =====================================================================
import { CONFIG } from "../assets/config.js";

// ---------------------------------------------------------------------
export class EmbedPlayer {
  constructor(hostEl) {
    this.name = "Spotify-Embed";
    this.host = hostEl;
    this.controller = null;
    this.listeners = [];
    this.state = { position: 0, duration: 0, paused: true };
    this.loadedId = null;
  }

  init() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const fail = (msg) => { clearTimeout(timeout); this.ready = null; reject(new Error(msg)); };
      const timeout = setTimeout(() => fail("Spotify-Embed lädt nicht. Internet ok? Werbeblocker aus?"), 15000);
      const create = (IFrameAPI) => {
        const el = document.createElement("div");
        this.host.replaceChildren(el);
        IFrameAPI.createController(el, { width: "100%", height: 80, uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }, (c) => {
          clearTimeout(timeout);
          this.controller = c;
          c.addListener("playback_update", (e) => {
            this.state = { position: e.data.position, duration: e.data.duration, paused: e.data.isPaused };
            this.listeners.forEach((fn) => fn(this.state));
          });
          resolve();
        });
      };
      if (window.__spotifyIframeApi) return create(window.__spotifyIframeApi);
      window.onSpotifyIframeApiReady = (api) => { window.__spotifyIframeApi = api; create(api); };
      const s = document.createElement("script");
      s.src = "https://open.spotify.com/embed/iframe-api/v1";
      s.async = true;
      s.onerror = () => { s.remove(); fail("Spotify-Embed konnte nicht geladen werden. Internet ok? Werbeblocker aus?"); };
      document.head.appendChild(s);
    });
    return this.ready;
  }

  onUpdate(fn) { this.listeners.push(fn); }

  async load(spotifyId) {
    await this.init();
    if (this.loadedId === spotifyId) return;
    this.controller.loadUri(`spotify:track:${spotifyId}`);
    this.loadedId = spotifyId;
    this.state = { position: 0, duration: 0, paused: true };
    await new Promise((r) => setTimeout(r, 400)); // Embed braucht einen Moment
  }
  async playFromStart() { await this.init(); this.controller.play(); }
  async pause() { await this.init(); this.controller.pause(); }
  async resume() { await this.init(); this.controller.resume(); }
  async toggle() { await this.init(); this.controller.togglePlay(); }
  async seek(sec) { await this.init(); this.controller.seek(sec); }
}

// ---------------------------------------------------------------------
//  Spotify Web Playback SDK mit Login (Authorization Code + PKCE).
//  PKCE braucht kein Client Secret, deshalb geht das im Browser.
// ---------------------------------------------------------------------
const SDK_TOKEN_KEY = "whds.spotify";
const SCOPES = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state";

function redirectUri() {
  // Muss exakt so im Spotify-Dashboard eingetragen sein.
  return location.origin + location.pathname.replace(/index\.html$/, "");
}
function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function sdkAvailable() { return !!CONFIG.SPOTIFY_CLIENT_ID; }
export function sdkConnected() { return !!localStorage.getItem(SDK_TOKEN_KEY); }
export function sdkDisconnect() { localStorage.removeItem(SDK_TOKEN_KEY); }

export async function sdkLogin() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  sessionStorage.setItem("whds.pkce", verifier);
  const p = new URLSearchParams({
    response_type: "code", client_id: CONFIG.SPOTIFY_CLIENT_ID, scope: SCOPES,
    code_challenge_method: "S256", code_challenge: challenge, redirect_uri: redirectUri(),
  });
  location.href = `https://accounts.spotify.com/authorize?${p}`;
}

// Nach der Rückkehr von Spotify (?code=...) das Token holen.
export async function sdkHandleRedirect() {
  const params = new URLSearchParams(location.search);
  const code = params.get("code");
  if (params.get("error")) {
    history.replaceState(null, "", redirectUri());
    throw new Error("Spotify-Verbindung abgebrochen: " + params.get("error"));
  }
  if (!code) return false;
  const verifier = sessionStorage.getItem("whds.pkce");
  history.replaceState(null, "", redirectUri());
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri(),
      client_id: CONFIG.SPOTIFY_CLIENT_ID, code_verifier: verifier,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Spotify-Token fehlgeschlagen: " + (data.error_description || data.error));
  saveToken(data);
  return true;
}

function saveToken(data, oldRefresh) {
  localStorage.setItem(SDK_TOKEN_KEY, JSON.stringify({
    access: data.access_token,
    refresh: data.refresh_token || oldRefresh,
    expires: Date.now() + data.expires_in * 1000,
  }));
}

async function sdkToken() {
  const t = JSON.parse(localStorage.getItem(SDK_TOKEN_KEY) || "null");
  if (!t) throw new Error("Nicht mit Spotify verbunden.");
  if (t.expires > Date.now() + 60_000) return t.access;
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh, client_id: CONFIG.SPOTIFY_CLIENT_ID }),
  });
  const data = await res.json();
  if (!res.ok) { sdkDisconnect(); throw new Error("Spotify-Verbindung abgelaufen. Bitte neu verbinden."); }
  saveToken(data, t.refresh);
  return data.access_token;
}

export class SdkPlayer {
  constructor() {
    this.name = "Spotify-Player (Premium)";
    this.listeners = [];
    this.state = { position: 0, duration: 0, paused: true };
    this.loadedId = null;
    this.started = false;
  }

  init() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Spotify-Player startet nicht.")), 20000);
      const setup = () => {
        const player = new window.Spotify.Player({
          name: "Wer hört denn sowas?",
          getOAuthToken: (cb) => sdkToken().then(cb).catch((e) => console.error(e)),
          volume: 0.9,
        });
        this.player = player;
        player.addListener("ready", ({ device_id }) => { clearTimeout(timeout); this.deviceId = device_id; resolve(); });
        player.addListener("not_ready", () => console.warn("[sdk] Gerät offline"));
        player.addListener("initialization_error", ({ message }) => reject(new Error("Spotify: " + message)));
        player.addListener("authentication_error", ({ message }) => { sdkDisconnect(); reject(new Error("Spotify-Login: " + message)); });
        player.addListener("account_error", () => reject(new Error("Dafür braucht es ein Spotify-Premium-Konto.")));
        player.addListener("playback_error", ({ message }) => console.error("[sdk] playback", message));
        player.addListener("player_state_changed", (s) => {
          if (!s) return;
          this.state = { position: s.position, duration: s.duration, paused: s.paused };
          this.listeners.forEach((fn) => fn(this.state));
        });
        player.connect();
      };
      if (window.Spotify) return setup();
      window.onSpotifyWebPlaybackSDKReady = setup;
      const s = document.createElement("script");
      s.src = "https://sdk.scdn.co/spotify-player.js";
      document.head.appendChild(s);
    });
    // Position regelmäßig nachführen (das SDK meldet nur bei Änderungen).
    setInterval(async () => {
      if (!this.player || this.state.paused) return;
      const s = await this.player.getCurrentState();
      if (s) { this.state = { position: s.position, duration: s.duration, paused: s.paused }; this.listeners.forEach((fn) => fn(this.state)); }
    }, 500);
    return this.ready;
  }

  onUpdate(fn) { this.listeners.push(fn); }

  async api(path, body) {
    const res = await fetch(`https://api.spotify.com/v1${path}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${await sdkToken()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 204) throw new Error(`Spotify-Fehler ${res.status}: ${await res.text()}`);
  }

  async load(spotifyId) {
    await this.init();
    this.loadedId = spotifyId;
    this.started = false;
  }
  async playFromStart() {
    await this.init();
    await this.player.activateElement?.();
    await this.api(`/me/player/play?device_id=${this.deviceId}`, { uris: [`spotify:track:${this.loadedId}`], position_ms: 0 });
    this.started = true;
  }
  async pause() { await this.init(); await this.player.pause(); }
  async resume() { if (!this.started) return this.playFromStart(); await this.player.resume(); }
  async toggle() { if (!this.started) return this.playFromStart(); await this.player.togglePlay(); }
  async seek(sec) { await this.init(); await this.player.seek(sec * 1000); }
}
