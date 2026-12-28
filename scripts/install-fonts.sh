#!/bin/bash
# Installs the Sqsy typefaces for the current user: DM Sans (interface), Fraunces (headings),
# IBM Plex Mono (code). All SIL Open Font License, fetched from the google/fonts repository.
# Usage: scripts/install-fonts.sh [--uninstall]
set -euo pipefail
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/fonts/sqsy"
if [ "${1:-}" = "--uninstall" ]; then
    rm -rf "$DEST"; fc-cache -f >/dev/null 2>&1 || true; echo "Sqsy fonts removed."; exit 0
fi
B=https://raw.githubusercontent.com/google/fonts/main/ofl
FILES=(
  "dmsans/DMSans%5Bopsz,wght%5D.ttf|DMSans[opsz,wght].ttf"
  "dmsans/DMSans-Italic%5Bopsz,wght%5D.ttf|DMSans-Italic[opsz,wght].ttf"
  "dmsans/OFL.txt|OFL-DMSans.txt"
  "fraunces/Fraunces%5BSOFT,WONK,opsz,wght%5D.ttf|Fraunces[SOFT,WONK,opsz,wght].ttf"
  "fraunces/Fraunces-Italic%5BSOFT,WONK,opsz,wght%5D.ttf|Fraunces-Italic[SOFT,WONK,opsz,wght].ttf"
  "fraunces/OFL.txt|OFL-Fraunces.txt"
  "ibmplexmono/IBMPlexMono-Regular.ttf|IBMPlexMono-Regular.ttf"
  "ibmplexmono/IBMPlexMono-Italic.ttf|IBMPlexMono-Italic.ttf"
  "ibmplexmono/IBMPlexMono-Medium.ttf|IBMPlexMono-Medium.ttf"
  "ibmplexmono/IBMPlexMono-SemiBold.ttf|IBMPlexMono-SemiBold.ttf"
  "ibmplexmono/IBMPlexMono-Bold.ttf|IBMPlexMono-Bold.ttf"
  "ibmplexmono/OFL.txt|OFL-IBMPlexMono.txt"
)
mkdir -p "$DEST"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
for entry in "${FILES[@]}"; do
    src="${entry%%|*}"; name="${entry##*|}"
    [ -s "$DEST/$name" ] && continue
    curl -fsSL --retry 2 -o "$TMP/$name" "$B/$src"
    mv "$TMP/$name" "$DEST/$name"
done
fc-cache -f "$DEST" >/dev/null 2>&1 || true
echo "Sqsy fonts installed to $DEST (DM Sans, Fraunces, IBM Plex Mono)."
