#!/bin/sh
# Buduje quickactionfromkeyboard.xpi z plików wtyczki.
cd "$(dirname "$0")" || exit 1
rm -f quickactionfromkeyboard.xpi
zip -q -r quickactionfromkeyboard.xpi manifest.json background.js options.html options.js logo-icon.svg api LICENSE
[ -f things.local.json ] && zip -q quickactionfromkeyboard.xpi things.local.json
echo "Gotowe: quickactionfromkeyboard.xpi"
