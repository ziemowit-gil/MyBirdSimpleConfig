#!/bin/sh
# Buduje wszystkie wtyczki do folderu dist/.
cd "$(dirname "$0")" || exit 1
mkdir -p dist
pack() {
  out="$PWD/dist/$2.xpi"
  rm -f "$out"
  (cd "$1" && zip -q -r -X "$out" . -x '*.DS_Store' -x 'build.sh' -x 'README.md' -x 'theme/*' -x 'theme-plus/*') && echo "dist/$2.xpi"
}
pack SearchListView searchlistview
pack QuickActionFromKeyboard quickactionfromkeyboard
pack betterbird-to-todoist betterbird-to-todoist
pack pokaz-nieprzeczytane pokaz-nieprzeczytane
pack poczta-chmura feer-poczta-chmura
pack emclient-look emclient-look
pack emclient-look/theme/light emclient-theme-light
pack emclient-look/theme/dark emclient-theme-dark
pack emclient-look/theme-plus emclient-theme-icons
