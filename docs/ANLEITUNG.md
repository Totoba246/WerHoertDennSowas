# Anleitung: So startest du „Wer hört denn sowas?“

Diese Anleitung bringt die Website einmalig zum Laufen. Danach brauchst du
nur noch die Abschnitte „Spieler einladen“ und „Spieleabend“.

Voraussetzung (schon erledigt): Spotify-App angelegt, Supabase-Projekt
angelegt, `SPOTIFY_CLIENT_ID` und `SPOTIFY_CLIENT_SECRET` als Supabase-Secrets
eingetragen.

Dauer: etwa 15 Minuten.

---

## 1. Datenbank einrichten (einmalig)

1. Öffne dein Supabase-Projekt → links **SQL Editor** → **New query**.
2. Öffne im GitHub-Repo die Datei [`supabase/schema.sql`](../supabase/schema.sql),
   klicke auf **Raw** und kopiere den kompletten Inhalt.
3. In den SQL Editor einfügen und **Run** klicken.
   Unten sollte „Success. No rows returned“ stehen.
4. Jetzt den **Admin-Account** anlegen. Neue Query, diese Zeile einfügen und
   Benutzername, Name und ein vorläufiges Passwort anpassen:

   ```sql
   select admin_bootstrap('admin', 'Spielleitung', 'vorlaeufiges-passwort');
   ```

   **Run** → Ergebnis: „Admin angelegt.“
5. Lösch diese Query danach im SQL Editor wieder (das Passwort steht sonst
   dort drin) und ändere das Passwort später auf der Website (Schritt 5).

Das Skript darf man später erneut ausführen (z. B. nach einem Update).
Vorhandene Konten und Listen bleiben dabei erhalten.

## 2. Suchfunktion hochladen (Edge Function, einmalig)

1. Supabase → links **Edge Functions** → **Deploy a new function** →
   **Via Editor**.
2. Als Namen genau `spotify-search` eintragen.
3. Den Beispielcode im Editor komplett löschen und den Inhalt von
   [`supabase/functions/spotify-search/index.ts`](../supabase/functions/spotify-search/index.ts)
   (über **Raw** kopieren) einfügen.
4. **Deploy function** klicken.
5. **Wichtig:** In der Funktion auf **Details** (bzw. **Settings**) gehen und
   **„Verify JWT“ / „Enforce JWT Verification“ ausschalten** und speichern.
   Sonst lehnt Supabase jede Suche ab, weil wir ein eigenes Login benutzen.

### Suchfunktion aktualisieren (Update 18.12.2026)

Die neue Version merkt sich Spotify-Sperren, spart Anfragen und sagt, wie
lange eine Sperre noch dauert (Admin → Übersicht → **Spotify-Suche: Jetzt prüfen**).
1. Supabase → **Edge Functions** → `smooth-processor` → Reiter **Code**.
2. Alles im Editor löschen, den aktuellen Inhalt von
   [`supabase/functions/spotify-search/index.ts`](https://raw.githubusercontent.com/Totoba246/WerHoertDennSowas/main/supabase/functions/spotify-search/index.ts)
   einfügen, **Deploy** klicken.
3. Danach kurz unter **Details** prüfen, dass **Verify JWT** weiterhin aus ist.

## 3. GitHub Pages einschalten (einmalig)

1. GitHub-Repo → **Settings** → **Pages**.
2. **Source:** „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, **Save**.
3. Nach 1 bis 2 Minuten ist die Seite da:
   <https://totoba246.github.io/WerHoertDennSowas/>

### Update 13.12.2026 (nur wenn die Datenbank schon vorher eingerichtet war)

Datei `supabase/updates/2026-12-13_plot_twist.sql` öffnen, alles kopieren,
in Supabase → **SQL Editor** einfügen und **Run** drücken. Ohne dieses Update
erlaubt die Datenbank weiterhin höchstens 2 Plot Twists, auch bei langen Listen.

### Update 17.12.2026: Anekdoten (nur wenn die Datenbank schon vorher eingerichtet war)

Genauso mit `supabase/updates/2026-12-17_anekdoten.sql`. Ohne dieses Update
läuft alles wie bisher, nur das Speichern einer Anekdote meldet
„Could not find the function set_song_anecdote“.

### Update 18.12.2026: mehr als 100 Songs

Genauso mit `supabase/updates/2026-12-18_500_songs.sql`. Danach sind bis zu
500 Songs pro Liste möglich. Ohne das Update bleibt es bei 100.

### Update 18.12.2026: Erscheinungsjahr

Genauso mit `supabase/updates/2026-12-18_jahr.sql`. Danach wird bei neuen
Songs das Jahr mitgespeichert und in den Listen und der Auflösung angezeigt.
Für Songs, die schon in den Listen stehen: im Admin-Bereich unter **Konten**
ganz unten auf **Jahre nachtragen** klicken (dauert etwa 3 Sekunden pro Song, damit Spotify nicht bremst;
zeigt nur Zahlen, keine Songs). Das Jahr ist das Erscheinungsjahr des Albums
bei Spotify, bei Best-of-Alben oder Remastern also manchmal später als das
Original.

## 4. Alles allein testen

1. Öffne <https://totoba246.github.io/WerHoertDennSowas/admin/> und logge dich
   mit dem Admin-Account ein.
2. Im Menü auf **🧪 Testmodus** und dort **Testspieler erzeugen** klicken. Das legt 7
   Testpersonen an und füllt ihre Listen mit bekannten Songs (dauert ca. eine
   Minute, weil jeder Song bei Spotify gesucht wird). Klappt das, funktioniert
   auch die Spotify-Suche.
3. Leg dir zusätzlich ein **Testkonto** zum Ausprobieren der Anlegen-Seite an:
   Menü **👥 Konten** → „Neues Konto“: einen Namen eingeben, **Testkonto** anhaken,
   **Konto anlegen**. Rechts erscheint der Einladungstext mit Passwort.
4. Öffne die Anlegen-Seite in einem **privaten Fenster** (damit du als Admin
   eingeloggt bleibst) und logge dich mit dem Testkonto ein. Suchen,
   reinhören, Songs hinzufügen, Guilty Pleasure und Plot Twist setzen.
5. Menü **🏠 Übersicht** → **Testspiel**, verteile die Testpersonen auf zwei Teams (anklicken:
   Team 1 → Team 2 → nicht dabei) und starte. Spiel ein paar Züge durch.
   Tipp: Unter „Regeln für dieses Spiel“ die Prozente der Ereigniskarten so
   hochsetzen, dass zusammen 100 % herauskommen, dann kommt in jedem Zug eine
   Karte. Eine einzelne Karte auf 100 % und alle anderen auf 0 % zeigt nur diese.
6. Danach unter **🧪 Testmodus** **Gespielt bei allen Testkonten zurücksetzen**,
   dann ist alles wieder wie neu. Laufende Testspiele kannst du auf der
   Spielen-Seite löschen.

## 5. Admin-Passwort ändern

Auf <https://totoba246.github.io/WerHoertDennSowas/anlegen/> mit dem
Admin-Account einloggen → ganz unten **Passwort ändern**.

## 6. Spieler einladen

1. Menü **👥 Konten** → **Neues Konto**: Name eingeben (der Benutzername wird
   automatisch vorgeschlagen), Passwort ist schon gewürfelt.
2. **Konto anlegen** → rechts steht ein fertiger Text mit Link,
   Benutzername und Passwort → **Text kopieren** und per WhatsApp o. Ä.
   verschicken.
3. Leg auch für dich selbst ein normales Spielerkonto an (nicht den
   Admin-Account nehmen – der Admin spielt nicht mit).
4. Auf der **🏠 Übersicht** siehst du unter „Wer ist bereit?“, wer schon wie
   viele Songs hat und ob Guilty Pleasure/Plot Twists gesetzt sind – nur Zahlen, keine Titel.
   Ein Klick auf eine Person zeigt nach einer Sicherheitsabfrage ihre Songs
   (für Monitoring; du spielst ja selbst mit).
5. Passwort vergessen? **Passwort neu** → neuer Einladungstext.

Die Spieler können sich jederzeit wieder einloggen und sehen immer ihre
aktuelle Liste. Doppelte Songs in der eigenen Liste verhindert die Seite.

## Spielmodus Bluff: Standardliste (optional)

Für Fremdsongs im Spielmodus 🃏 Bluff: Admin → **Konten** → **🎭 Standardliste** →
„Standardliste anlegen“. Das kopiert die Songs der Testkonten (ohne
Spotify-Suche). Mit „Weitere Songs bei Spotify suchen“ kommen bis zu 60
weitere Songs pro Klick dazu (langsam, damit Spotify nicht sperrt; am besten
an verschiedenen Tagen). Beim Spielstart „🃏 Bluff“ wählen, unter „Regeln“
lässt sich der Anteil Fremdsongs einstellen (Standard 25 %).

## 7. Spieleabend

1. Laptop an den Bluetooth-Lautsprecher, als Admin einloggen, auf der
   Übersicht **Neues Spiel starten**.
2. **Ganze Songs statt 30 Sekunden:** Im selben Browser vorher
   <https://open.spotify.com> öffnen und mit deinem Premium-Konto einloggen.
   Der Spotify-Player in der Seite spielt dann ganze Songs.
3. **Echtes Spiel** wählen, Teams einteilen, Regeln prüfen, **Spiel starten**.
4. Ablauf pro Zug: **Song ziehen** → evtl. Ereigniskarte → ▶ abspielen →
   Titel/Interpret abfragen → evtl. Person streichen oder wetten →
   Personen antippen → **Tipp abgeben** → Auflösung → **Nächster Zug**.
   Bei **🎶 Summen**: Titel erraten → alle hören den Song und ordnen zu.
   Nicht erraten → **✗ Titel nicht erraten** drücken: Ihr ordnet trotzdem
   zu, aber ohne den Song zu hören, und die summende Person hält sich raus.
   Bei **🎤 Singen** wie bei Pantomime: Titel kurz anzeigen, die Person singt.
   Je nach Einstellung ohne Musik oder mit Karaoke-Version über Kopfhörer
   (oben ▶, nur die singende Person hört). Nicht geschafft → Song zurück.
   Bei **🎸 Karaoke-Version** hören alle eine Karaoke-Version von Spotify (oben ▶),
   in der Auflösung das Original. Ohne Karaoke-Version wird es ein normaler Zug.
   **Alle Zahlen** (Zeiten, Chips, Wertung, Turbo-/Zeitlupe-Tempo, Verzerrer)
   stehen beim Spielstart unter „Regeln für dieses Spiel“ → „Alle weiteren
   Einstellungen“. Das Spiel merkt sich die zuletzt benutzten Regeln.
   Bei **Filterkarten** (⏪ Rückwärts, ⏩ Turbo, 🐌 Zeitlupe, 🤖 Stimmverzerrer,
   außerdem 🎸 Karaoke-Version): Der normale Player
   ist versteckt, stattdessen **▶ Mit Filter abspielen**. Das ist die
   30-Sekunden-Hörprobe von Apple, im Browser verfremdet. In der Auflösung läuft
   der Song normal. Klappt ein Filter nicht, erscheint **Normal weiterspielen**.
   Gibt es zu einem Song eine **📖 Anekdote**, steht das schon beim Raten da.
   In der Auflösung: erst laut raten, dann **Anekdote aufdecken**, dann
   **Erraten** oder **Nicht erraten**. Die Belohnung stellst du in den Regeln ein.
5. Falsch geklickt? Bei jedem Team gibt es **Korrigieren** (Karten/Chips ±1).
6. Seite neu geladen oder Laptop zugeklappt? Auf der Übersicht (oder unter
   🎲 Spielen) bei **Laufende Spiele** → **Fortsetzen**. Der Stand wird nach jedem Schritt
   gespeichert.

Gespielte Songs werden dauerhaft gespeichert und kommen in späteren Spielen
nicht wieder. Vor der nächsten Runde sollten alle in ihrer Liste nachsehen,
ob sie noch genug ungespielte Songs haben.

---

## Optional: Spotify-Player (Premium)

Falls der normale Player Probleme macht, gibt es einen zweiten Modus, der den
Browser direkt zu einem Spotify-Gerät macht (ganz ohne sichtbaren Player).

1. Spotify-Dashboard → deine App → **Settings** → **Edit**: bei den APIs
   zusätzlich **Web Playback SDK** anhaken. Prüfen, dass die Redirect-URI
   genau `https://totoba246.github.io/WerHoertDennSowas/spielen/` ist. Speichern.
2. Unter **User Management** dein eigenes Spotify-Konto (Name + E-Mail)
   eintragen.
3. Im Repo die Datei `assets/config.js` öffnen (Stift-Symbol) und bei
   `SPOTIFY_CLIENT_ID: ""` deine Client ID eintragen (nur die ID, nie das
   Secret!). Commit.
4. Spielen-Seite → **Wiedergabe** → **Spotify-Player (Premium)** →
   **Mit Spotify verbinden**.

---

## Wenn etwas nicht geht

| Problem | Ursache und Lösung |
| --- | --- |
| „Keine Verbindung zur Datenbank“ | URL oder Key in `assets/config.js` falsch, oder Schritt 1 fehlt. |
| Login: „Could not find the function …“ | `schema.sql` wurde noch nicht (vollständig) ausgeführt. Nochmal Schritt 1. |
| Suche: „gesperrt“ / 429 | Spotify-Kontingent unserer App ist aufgebraucht (gilt für alle, auch für „Mit Spotify verbinden“). Spotify nennt keine Zahlen; nach sehr vielen Suchen kann die Sperre bis etwa einen Tag dauern. Abwarten. Die Website fragt dann eine Weile gar nicht mehr nach, damit es nicht schlimmer wird. Gespeicherte Listen sind nicht betroffen. |
| Suche: „Nicht angemeldet“ (401) | „Verify JWT“ bei der Edge Function ist noch an (Schritt 2.5). |
| Suche: „Spotify-Login fehlgeschlagen“ | Secrets falsch geschrieben oder Client Secret falsch. Supabase → Edge Functions → Secrets prüfen. |
| Suche: „Failed to fetch“ | Edge Function heißt nicht genau `spotify-search` oder ist nicht deployt. |
| Player spielt nur 30 Sekunden | Im selben Browser bei open.spotify.com mit Premium einloggen. |
| Player lädt gar nicht | Werbeblocker für die Seite ausschalten. |
| Filterkarte: „Hörprobe konnte nicht geladen werden“ | Apple hat keine Hörprobe für den Song, oder der Browser/Werbeblocker blockt `itunes.apple.com`. „Normal weiterspielen“ drücken. Passiert es bei **jedem** Song, sag Bescheid. |

Mehr Details zur Fehlersuche: [TECHNIK.md](TECHNIK.md).
