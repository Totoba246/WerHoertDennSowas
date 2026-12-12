# Wer hört denn sowas?

Ein Partyspiel wie Hitster, nur anders: Statt Jahreszahlen ordnet ihr Songs
den Personen aus dem anderen Team zu. Jede Person legt vorher ihre eigene
Songliste an.

- Website: <https://totoba246.github.io/WerHoertDennSowas/>
  - Songliste anlegen: `/anlegen/`
  - Konten verwalten (Admin): `/admin/`
  - Spielen (Admin, auf dem Laptop): `/spielen/`

## Dokumentation

- **[Anleitung: Einrichten, Testen, Spielen](docs/ANLEITUNG.md)**: hier anfangen
- [Technik und Fehlersuche](docs/TECHNIK.md)

## Kurz zur Technik

Statische Website auf GitHub Pages, Daten in Supabase (Postgres), Spotify-Suche
über eine Supabase Edge Function, Abspielen über den Spotify-Embed-Player oder
optional das Web Playback SDK. Kein Build-Schritt.
