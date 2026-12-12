// =====================================================================
//  Einstellungen der Website. Nichts hiervon ist geheim:
//  Project URL und Publishable key dürfen öffentlich im Code stehen.
//  Geheime Schlüssel (Spotify Client Secret, Supabase Secret key)
//  gehören NIE in diese Datei.
// =====================================================================
export const CONFIG = {
  // Supabase → Project Settings → Data API / API Keys
  SUPABASE_URL: "https://cpvavjpjcyrhgtswgfno.supabase.co",
  SUPABASE_KEY: "sb_publishable_heuR05KHJ-nu-frT8KyWpA_oriYyYKi",

  // Name der Edge Function in der URL (…/functions/v1/<NAME>).
  // Steht in Supabase → Edge Functions in der Spalte URL am Ende.
  SEARCH_FUNCTION: "smooth-processor",

  // Nur für die Spielen-Seite, Modus "Spotify-Player (Premium)".
  // Die Client ID aus dem Spotify-Dashboard (nicht das Secret!).
  // Leer lassen, wenn nur der einfache Embed-Player genutzt wird.
  SPOTIFY_CLIENT_ID: "d45f0808d6ed45a5b911b97fd306bca0",

  // So viele Songs braucht jede Liste mindestens.
  MIN_SONGS: 15,
};
