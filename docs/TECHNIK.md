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
| `regeln/index.html` | Spielregeln für alle Mitspieler (Webseite, im Menü verlinkt) |
| `regeln/Wer-hoert-denn-sowas_Spielanleitung.pdf` | Dieselben Regeln als PDF, erzeugt mit `tools/pdf.sh` |
| `assets/config.js` | Supabase-URL, Publishable key, Mindestzahl Songs, optional Spotify Client ID |
| `assets/api.js` | Gemeinsamer Code: `rpc()` für Datenbank-Aufrufe, Login, Suche, Menüleiste, Dialoge |
| `assets/style.css` | Aussehen aller Seiten |
| `anlegen/anlegen.js` | Songliste: suchen, reinhören, hinzufügen, Guilty Pleasure/Plot Twist, Passwort ändern |
| `admin/admin.js` | Admin-Bereich: Übersicht (#uebersicht), Konten (#konten), Testmodus (#test) |
| `admin/testdata.js` | Namen der Testspieler und Suchbegriffe für Testsongs |
| `spielen/spielen.js` | Ablauf am Spieleabend (Bildschirme, Knöpfe, Speichern) |
| `spielen/logic.js` | **Die Spielregeln** als reine Funktionen (wer bekommt was) |
| `spielen/player.js` | Abspielen: Spotify-Embed oder Web Playback SDK |
| `spielen/effects.js` | Filterkarten: Apple-Hörprobe laden und mit der Web Audio API verfremden (Tempo, Verzerrer) |
| `spielen/dsp.js` | Audio-Rechnungen ohne Browser: rückwärts, Tonhöhe ändern ohne Tempo (WSOLA) |
| `supabase/schema.sql` | Tabellen, Funktionen, Rechte |
| `supabase/functions/spotify-search/index.ts` | Edge Function für die Suche |
| `tests/` | Lokale Tests (siehe unten) |

## Datenmodell

| Tabelle | Inhalt |
| --- | --- |
| `accounts` | Konten: Benutzername, Anzeigename, verschlüsseltes Passwort, Rolle (`admin`/`player`), `is_test` |
| `sessions` | Login-Tokens (60 Tage gültig) |
| `songs` | Songs je Konto: Spotify-ID, Titel, Interpret, Cover, `is_joker`, `is_bluff`, `anecdote` (optional, max. 500 Zeichen, gespeichert über `set_song_anecdote`), `year` (Erscheinungsjahr des Albums aus der Spotify-Suche, beim Anlegen gespeichert, für alte Songs über `set_song_year` / Admin „Jahre nachtragen“) |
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

- `drawEvent` zieht eine Ereigniskarte. Jede Karte hat in
  `settings.eventWeights` ihre eigene Wahrscheinlichkeit pro Zug in Prozent
  (0 = aus). Ist die Summe über 100, kommt immer eine Karte, anteilig.
  Ältere Spielstände (eine Gesamtchance + Schalter) rechnet `mergeSettings` um.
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

Filterkarten (`filter: true` in `EVENT_CARDS`): Spotify gibt den Ton wegen
Kopierschutz nicht heraus, deshalb lädt `effects.js` die 30-Sekunden-Hörprobe
von Apple (dieselbe wie beim Reinhören auf der Anlegen-Seite) per `fetch` und
bearbeitet sie mit der Web Audio API. Gesang/Musik selbst zu trennen war ein Näherungs-
verfahren gewesen und klang schlecht; seit 17.12. gibt es stattdessen die
Karte „Karaoke-Version“: `findKaraoke` (spielen.js) sucht über die normale
Spotify-Suche nach „Titel Interpret karaoke“ usw., `pickKaraoke` (logic.js)
wählt den passenden Treffer (Titel enthält den Originaltitel und
„karaoke“/„instrumental“). `syncPlayer` lädt je nach Phase Karaoke oder Original.
Heimspiel: Bei Summen/Singen lost `drawTurn` die vorführende Person (`c.performer`) aus; mit `settings.homePercent` kommt der Song aus dem eigenen Team ohne diese Person (`c.home`), Ansicht `viewHome`, Wertung `finishHome` (`homeCards`).
Singen mit Karaoke (`settings.singenMode`) nutzt dieselbe Suche. Mit `settings.singenLyrics` (Standard an) holt `drawTurn` den ganzen Songtext (`fetchPlainLyrics`, LRCLIB) nach `c.singLyrics`; `showSingOverlay` zeigt ihn mit Titel und Zeit, bis man ihn schließt.

Karte „Lyrics“: Spotify gibt keine Songtexte heraus. `findLyrics` (spielen.js)
fragt deshalb [LRCLIB](https://lrclib.net/docs) (kostenlos, ohne Konto, CORS
erlaubt): erst `/api/get?track_name&artist_name`, sonst `/api/search`. Header
`Lrclib-Client: WerHoertDennSowas/1.0` (ohne Header, falls der Browser ihn
nicht durchlässt). `pickLyricLines` (logic.js) wählt eine zufällige Stelle mit
`settings.lyricsLines` Zeilen ohne Titel und liefert alles ab dort bis zum
Ende; der Titel wird in späteren Zeilen geschwärzt (`TITLE_MASK`). Weitere
Zeilen per „+1“ / „+5“. Kein Text oder Instrumental → normaler Zug. Titel erkannt =
`filterTitleChips`.
Verzerrer: Liste `DISTORTERS` in logic.js. Höher/tiefer/Baby/Kaktus ändern
die Tonhöhe vorab (`pitchShift`, Faktoren in `PITCH` in effects.js), der Rest
des Klangs entsteht in `buildDistorter` (effects.js). Titel und Interpret erkannt = `titleChips` (2).

Anekdoten: `describeSong` liefert `anecdotes: [{owner, text}]`. Beim Raten
steht nur, dass es eine gibt; aufgedeckt wird sie in der Auflösung
(`anecdoteBox` in spielen.js). Belohnung: `settings.anecdoteReward`
(`ANECDOTE_REWARDS` in logic.js).

Einstellungen: alle Werte und ihre Standards stehen in `DEFAULT_SETTINGS`
(logic.js), die Eingabefelder in `renderSetup` (spielen.js). Neue Einstellung =
Standardwert dort ergänzen, Feld in `renderSetup`, dann im Code
`game.settings.<name>` benutzen. `mergeSettings` ergänzt fehlende Werte in
älteren Spielständen automatisch.

Neue Ereigniskarte? In `EVENT_CARDS` (logic.js) eintragen und in
`DEFAULT_SETTINGS.eventWeights` eine Wahrscheinlichkeit ergänzen. Braucht sie eigenes
Verhalten, in `spielen.js` bei `viewGuess`/`viewTimed` ergänzen.

## Spielmodi

- **Bluff (`state.mode = "bluff"`):** Teamspiel plus Pokerrunde
  (`pokerBox`, `settings.pokerSeconds`, Zeit in `c.pokerEnd`), Fremdsongs mit
  `settings.bluffDecoyPercent`, und jede Täuschung gibt dem anderen Team
  `bluffFooledCards` (`evaluateGuess`, Parameter `fooledCards`).
  Fremdsongs: Konto mit Benutzername `standardliste`
  (`DECOY_USERNAME`, normales Spielerkonto, wird überall herausgefiltert).
  `loadPool` (spielen.js) trennt es vom Pool; im Testspiel wird es über
  `admin_list_accounts` + `my_songs` geholt. `pickDecoy` (logic.js) nimmt nur
  Songs, die keiner Person im Pool gehören. Raten „niemand“ = `NOBODY`,
  Wertung in `evaluateGuess` (`isDecoy`, `decoyFoundCards`, `decoyFooledCards`).
  Admin-Werkzeug `fillDecoy` (admin.js), Suchbegriffe in `admin/decoydata.js`
  (bekannte Hits + Zufallssuchen `genre:"…" year:…`, davon je 2 zufällige Treffer),
  Fortschritt in `localStorage` (`whds_decoy_query_index`).
- **Jeder gegen jeden:** `state.mode = "ffa"`; jede Person ist ein „Team“
  aus einer Person (Spielliste und Speichern bleiben gleich, `turnTeam = -1`).
  Songs von allen (`allGameIds`), nur Karten aus `FFA_EVENTS`
  (`ffaSettings`), Ansichten `viewFfaGuess`/`viewFfaReveal`, Wertung
  `evaluateFfa` (richtig: +1 bzw. Guilty-Pleasure-Faktor, Besitzer:
  `ffaFoolCards` pro getäuschter Person). Keine Chips.

## Spielregeln ändern

Die Regeln für Mitspieler stehen in `regeln/index.html`. Nach einer Änderung
`tools/pdf.sh` ausführen (braucht Chrome), damit die PDF daneben neu entsteht,
und beide Dateien committen. Die Einladung verlinkt die Regeln-Seite, so sind
alle automatisch auf dem neuesten Stand.

## Datenbank-Updates

Ändert sich eine Datenbank-Funktion, liegt in `supabase/updates/` eine kleine
Datei mit Datum. Die einmal komplett in Supabase → **SQL Editor** einfügen und
**Run** drücken. `schema.sql` ist immer schon auf dem neuesten Stand (für eine
frische Einrichtung reicht also `schema.sql` allein).

- `2026-12-13_plot_twist.sql`: Plot-Twist-Grenze 1 pro 7 Songs statt fest 2.
- `2026-12-17_anekdoten.sql`: Spalte `anecdote` und Funktion `set_song_anecdote`.
- `2026-12-18_500_songs.sql`: bis zu 500 Songs pro Liste (vorher 100). Nur eine Schutzgrenze, keine Spielregel.
- `2026-12-18_jahr.sql`: Spalte `year`, `add_song` speichert das Jahr, `_songs_json` liefert es, neue Funktion `set_song_year`. Enthält auch die 500er-Grenze.

## Spotify-Kontingent (429)

Seit 2026 zählt Spotify im Development Mode ein nicht veröffentlichtes
Kontingent pro Entwicklerkonto (alle Apps zusammen, auch das Web Playback SDK).
Ist es aufgebraucht, kommt 429 mit `reason: QUOTA_EXCEEDED` und einem
`Retry-After`, das viele Stunden betragen kann. Am 18.12.2026 passierte das
nach „Jahre nachtragen“ über alle Konten. Deshalb:
- `searchSpotify` (assets/api.js) cacht Suchen, versucht kurze 429 einmal neu
  und merkt sich bei Kontingent-Sperre in `localStorage`
  (`whds_spotify_blocked_until`, mind. 15 min), dass gar nicht gefragt wird.
- Die Anlegen-Seite sucht erst ab 3 Zeichen und 0,9 s nach dem Tippen (Enter sofort).
- Die Edge Function cacht Suchen, merkt sich die Sperre und gibt
  `retry_after`/`reason` zurück (ab der Version vom 18.12.2026).
- „Jahre nachtragen“ macht 1,5 s Pause pro Suche und hält bei 429 an.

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
- `node tests/dsp.test.mjs` prüft die Audio-Filter (rückwärts, Tonhöhe) mit künstlichen Tönen.
- `tests/db_test.sql` prüft die Datenbank-Funktionen gegen ein **lokales**
  Postgres (nicht in Supabase ausführen!).

## Sicherheit

- Passwörter werden mit bcrypt (pgcrypto) gespeichert, nie im Klartext.
- Im Code stehen nur öffentliche Werte (Project URL, Publishable key,
  Spotify Client ID). Secrets liegen nur in Supabase.
- Guilty Pleasure und Plot Twist einer Person sieht nur die Person selbst und der Admin.
- Interne Namen: Guilty Pleasure heißt im Code/in der Datenbank `joker` (`is_joker`), Plot Twist heißt `bluff` (`is_bluff`). Nur die Anzeige wurde umbenannt.
  Auf der Spielen-Seite erscheinen sie erst bei der Auflösung.
