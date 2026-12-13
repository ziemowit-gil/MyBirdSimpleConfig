#!/bin/sh
# Buduje quickactionfromkeyboard.xpi z plików wtyczki.
cd "$(dirname "$0")" || exit 1
rm -f quickactionfromkeyboard.xpi
zip -q -r quickactionfromkeyboard.xpi manifest.json background.js logo-icon.svg api LICENSE
echo "Gotowe: quickactionfromkeyboard.xpi"
