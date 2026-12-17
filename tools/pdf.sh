#!/bin/sh
# Erzeugt die Spielanleitung als PDF aus regeln/index.html.
# Nach jeder Regeländerung ausführen und beide Dateien committen.
# Braucht Google Chrome oder Chromium.
cd "$(dirname "$0")/../regeln" || exit 1
CHROME=$(command -v google-chrome || command -v chromium || command -v chromium-browser)
"$CHROME" --headless=new --no-sandbox --disable-gpu --no-pdf-header-footer \
  --print-to-pdf=Wer-hoert-denn-sowas_Spielanleitung.pdf index.html
