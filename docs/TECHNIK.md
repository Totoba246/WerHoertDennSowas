# Technik: So funktioniert „Wer hört denn sowas?“

Diese Seite erklärt, wie die Teile zusammenhängen, damit du Fehler selbst
finden kannst.

## Überblick

```
Browser (GitHub Pages)                    Supabase
┌───────────────────────┐   rpc/...      ┌──────────────────────────────┐
│ /anlegen/  Songliste   │ ─────────────▶ │ Datenbank-Funktionen         │
│ /admin/    Konten      │                │ (supabase/schema.sql)        │
│ /spielen/  Spielabend  │                │   prüfen Login-Token,        │
│                        │                │   lesen/schreiben Tabellen   │
│                        │ functions/...  ├──────────────────────────────┤
│                        │ ─────────────▶ │ Edge Function spotify-search │──▶ Spotify-Suche
└───────────────────────┘                └──────────────────────────────┘
        │ Spotify-Embed / Web Playback SDK (nur Abspielen)
        ▼
     Spotify
```

- **Die Website** besteht nur aus HTML/CSS/JavaScript ohne Build-Schritt.
  Was im Repo steht, ist genau das, was GitHub Pages ausliefert.
- **Die Datenbank** darf von der Website nicht direkt gelesen werden. Die
  Website ruft nur Funktionen auf (z. B. `add_song`), und jede Funktion prüft
  zuerst, wer eingeloggt ist.
- **Die Spotify-Suche** läuft über eine Edge Function, damit das Client
  Secret auf dem Server bleibt.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `index.html` | Startseite mit Links |
| `assets/config.js` | Supabase-URL, Publishable key, Mindestzahl Songs, optional Spotify Client ID |
| `assets/api.js` | Gemeinsamer Code: `rpc()` für Datenbank-Aufrufe, Login, Suche, Menüleiste, Dialoge |
| `assets/style.css` | Aussehen aller Seiten |
| `anlegen/anlegen.js` | Songliste: suchen, reinhören, hinzufügen, Guilty Pleasure/Plot Twist, Passwort ändern |
| `admin/admin.js` | Admin-Bereich: Übersicht (#uebersicht), Konten (#konten), Testmodus (#test) |
| `admin/testdata.js` | Namen der Testspieler und Suchbegriffe für Testsongs |
| `spielen/spielen.js` | Ablauf am Spieleabend (Bildschirme, Knöpfe, Speichern) |
| `spielen/logic.js` | **Die Spielregeln** als reine Funktionen (wer bekommt was) |
| `spielen/player.js` | Abspielen: Spotify-Embed oder Web Playback SDK |
| `supabase/schema.sql` | Tabellen, Funktionen, Rechte |
| `supabase/functions/spotify-search/index.ts` | Edge Function für die Suche |
| `tests/` | Lokale Tests (siehe unten) |

## Datenmodell

| Tabelle | Inhalt |
| --- | --- |
| `accounts` | Konten: Benutzername, Anzeigename, verschlüsseltes Passwort, Rolle (`admin`/`player`), `is_test` |
| `sessions` | Login-Tokens (60 Tage gültig) |
| `songs` | Songs je Konto: Spotify-ID, Titel, Interpret, Cover, `is_joker`, `is_bluff` |
| `games` | Spiele: Einstellungen, Teams, Spielstand als JSON, Status |
| `plays` | Welcher Song (welcher Person) gespielt wurde. Gilt über alle Spiele. |

Ein Song gilt als **gespielt**, sobald es einen Eintrag in `plays` gibt. Läuft
ein Song, markiert `game_mark_played` ihn bei **allen** Personen, die genau
diese Aufnahme haben (gleiche Spotify-ID). Ein Cover oder Remix hat eine
andere ID und zählt deshalb als eigener Song.

Testkonten (`is_test = true`) tauchen nur in Testspielen auf, echte Konten
nur in echten Spielen.

Die Daten kannst du in Supabase unter **Table Editor** ansehen. Ändere dort
besser nichts von Hand, außer du weißt genau, was du tust.

## Spielregeln im Code

Alle Regeln, die Karten und Chips verteilen, stehen in `spielen/logic.js`:

- `drawEvent` zieht (mit der eingestellten Wahrscheinlichkeit) eine
  Ereigniskarte aus den eingeschalteten Karten.
- `pickSong` wählt erst zufällig eine Person aus dem Gegnerteam, die noch
  ungespielte Songs hat, dann einen ihrer Songs.
- `strikeOption` streicht eine falsche Person; es bleiben immer mindestens 2.
- `evaluateGuess` wertet den Tipp aus: jede genannte Person, der der Song
  gehört → 1 Karte (2, wenn es ihr Guilty Pleasure ist). Ist auch nur eine
  genannte Person falsch → gar nichts. Plot Twist: durchschaut → ratendes
  Team +1 Chip; nicht durchschaut → das Team, dem der Song gehört, +1 Karte
  (`otherCards`). Wette: gewonnen +Einsatz, verloren −Einsatz.
- `maxPlotTwists(anzahlSongs)`: 1 Plot Twist pro 7 Songs, mindestens 1
  (`PLOT_TWIST_EVERY`). Dieselbe Grenze prüft `set_song_flag` in der
  Datenbank; wer die Zahl ändert, muss beide Stellen ändern.

Ereigniskarten mit Zeit (`viewTimed` in `spielen.js`): Pantomime nicht
geschafft → keine Karte, Song zurück in den Stapel. Summen nicht erraten →
trotzdem zuordnen, aber der Player bleibt versteckt (`hummedOnly`), keine
Chips für Titel, kein Streichen und keine Wette. Summen erraten → alle
hören den Song, dann zuordnen.

Neue Ereigniskarte? In `EVENT_CARDS` (logic.js) eintragen und in
`DEFAULT_SETTINGS.events` einen Schalter ergänzen. Braucht sie eigenes
Verhalten, in `spielen.js` bei `viewGuess`/`viewTimed` ergänzen.

## Datenbank-Updates

Ändert sich eine Datenbank-Funktion, liegt in `supabase/updates/` eine kleine
Datei mit Datum. Die einmal komplett in Supabase → **SQL Editor** einfügen und
**Run** drücken. `schema.sql` ist immer schon auf dem neuesten Stand (für eine
frische Einrichtung reicht also `schema.sql` allein).

- `2026-12-13_plot_twist.sql`: Plot-Twist-Grenze 1 pro 7 Songs statt fest 2.

## Fehlersuche

1. **Browser-Konsole** (F12 → Konsole): Jeder Datenbank-Aufruf erscheint als
   `[rpc] name ok` bzw. rot mit Fehlermeldung. Die Suche als `[spotify-search]`.
2. **Edge-Function-Logs:** Supabase → Edge Functions → `spotify-search` →
   **Logs**. Dort steht z. B., wenn Spotify das Token ablehnt.
3. **Datenbank-Logs:** Supabase → **Logs** → Postgres.
4. **Spielstand prüfen:** Table Editor → `games` → Spalte `state`
   (enthält Punkte, Verlauf und den aktuellen Zug).
5. **Login-Probleme:** Konto auf der Admin-Seite „Passwort neu“ geben. Das
   meldet das Konto überall ab.

## Lokale Tests (für Entwicklung)

- `node tests/logic.test.mjs` prüft die Spielregeln (kein Internet nötig).
- `tests/db_test.sql` prüft die Datenbank-Funktionen gegen ein **lokales**
  Postgres (nicht in Supabase ausführen!).

## Sicherheit

- Passwörter werden mit bcrypt (pgcrypto) gespeichert, nie im Klartext.
- Im Code stehen nur öffentliche Werte (Project URL, Publishable key,
  Spotify Client ID). Secrets liegen nur in Supabase.
- Guilty Pleasure und Plot Twist einer Person sieht nur die Person selbst und der Admin.
- Interne Namen: Guilty Pleasure heißt im Code/in der Datenbank `joker` (`is_joker`), Plot Twist heißt `bluff` (`is_bluff`). Nur die Anzeige wurde umbenannt.
  Auf der Spielen-Seite erscheinen sie erst bei der Auflösung.
