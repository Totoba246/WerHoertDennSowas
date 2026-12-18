// =====================================================================
//  Supabase Edge Function "spotify-search"
// ---------------------------------------------------------------------
//  Sucht Songs bei Spotify. Läuft auf dem Supabase-Server, damit das
//  Spotify Client Secret nie im Browser landet.
//
//  Aufruf (POST, JSON):  { "q": "blinding lights", "token": "<Login-Token>" }
//  Header:               apikey: <Supabase Publishable key>
//  Antwort:              { "tracks": [ { spotify_id, title, artist, album,
//                          cover_url, preview_url, duration_ms, year } ] }
//
//  Benötigte Secrets (Supabase → Edge Functions → Secrets):
//    SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET
//  SUPABASE_URL stellt Supabase automatisch bereit.
//
//  WICHTIG beim Anlegen im Dashboard: "Verify JWT" AUSSCHALTEN.
//  Wir prüfen stattdessen selbst das Login-Token über die Funktion "me".
// =====================================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// Spotify-Zugangstoken (Client Credentials). Wird zwischengespeichert,
// solange die Funktion "warm" ist; es gilt 1 Stunde.
let cachedToken: { value: string; expires: number } | null = null;

async function spotifyToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const id = Deno.env.get("SPOTIFY_CLIENT_ID");
  const secret = Deno.env.get("SPOTIFY_CLIENT_SECRET");
  if (!id || !secret) throw new Error("SPOTIFY_CLIENT_ID oder SPOTIFY_CLIENT_SECRET fehlt in den Secrets.");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + btoa(`${id}:${secret}`),
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`Spotify-Login fehlgeschlagen (${res.status}): ${await res.text()}`);
  const data = await res.json();
  cachedToken = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

// Prüft das Login-Token der Website über die Datenbank-Funktion "me".
async function checkLogin(apikey: string, token: string): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_URL");
  const res = await fetch(`${url}/rest/v1/rpc/me`, {
    method: "POST",
    headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token }),
  });
  return res.ok;
}

// Merkt sich eine Sperre von Spotify (429) und schon gesuchte Begriffe,
// solange diese Funktions-Instanz lebt.
let blockedUntil = 0;
let blockedReason = "";
// deno-lint-ignore no-explicit-any
const cache = new Map<string, any[]>();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Nur POST." }, 405);

  try {
    const { q, token } = await req.json();
    const apikey = req.headers.get("apikey") ?? "";
    if (!token || !(await checkLogin(apikey, token))) {
      return json({ error: "Nicht angemeldet." }, 401);
    }
    const query = String(q ?? "").trim().slice(0, 120);
    if (query.length < 2) return json({ tracks: [] });

    // Hat Spotify uns gerade gesperrt, gar nicht erst fragen (spart Kontingent).
    if (blockedUntil > Date.now()) {
      return json({ error: "Spotify-Suche fehlgeschlagen (429)", reason: blockedReason,
        retry_after: Math.ceil((blockedUntil - Date.now()) / 1000) }, 502);
    }
    const cached = cache.get(query.toLowerCase());
    if (cached) return json({ tracks: cached });

    const params = new URLSearchParams({ q: query, type: "track", limit: "10", market: "DE" });
    const res = await fetch(`https://api.spotify.com/v1/search?${params}`, {
      headers: { Authorization: `Bearer ${await spotifyToken()}` },
    });
    if (res.status === 401) cachedToken = null;  // beim nächsten Mal neu holen
    if (res.status === 429) {
      const detail = await res.text();
      const retryAfter = Number(res.headers.get("Retry-After")) || 30;
      blockedUntil = Date.now() + retryAfter * 1000;
      blockedReason = /QUOTA_EXCEEDED/.test(detail) ? "QUOTA_EXCEEDED" : "RATE_LIMITED";
      console.warn("Spotify 429", retryAfter, detail);
      return json({ error: "Spotify-Suche fehlgeschlagen (429)", reason: blockedReason, retry_after: retryAfter, detail }, 502);
    }
    if (!res.ok) return json({ error: `Spotify-Suche fehlgeschlagen (${res.status})`, detail: await res.text() }, 502);

    const data = await res.json();
    // deno-lint-ignore no-explicit-any
    const tracks = (data.tracks?.items ?? []).map((t: any) => ({
      spotify_id: t.id,
      title: t.name,
      artist: (t.artists ?? []).map((a: any) => a.name).join(", "),
      album: t.album?.name ?? null,
      cover_url: (t.album?.images ?? []).slice(-2)[0]?.url ?? null, // mittlere Größe
      preview_url: t.preview_url ?? null,
      duration_ms: t.duration_ms ?? null,
      year: (t.album?.release_date ?? "").slice(0, 4) || null,
    }));
    if (cache.size > 500) cache.clear();
    cache.set(query.toLowerCase(), tracks);
    return json({ tracks });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
