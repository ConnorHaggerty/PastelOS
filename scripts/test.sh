#!/bin/bash
# Quick unit tests, about 5 seconds; nothing touches your session or settings. scripts/smoke.sh is the full test.
set -u
cd "$(dirname "$0")/.."
export GSETTINGS_BACKEND=memory
LIB="$(dirname "$(ls -d /usr/lib*/gnome-shell/girepository-1.0 /usr/lib/*/gnome-shell/girepository-1.0 2>/dev/null | head -1)")"
glib-compile-schemas extensions/pastel-drop@pastel-os/schemas
FEED="$(mktemp -d)"
PORT="${PASTEL_TEST_PORT:-18765}"
printf 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:t@pastel-os\r\nDTSTART:20260601T090000\r\nDTEND:20260601T100000\r\nSUMMARY:URL sync event\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n' > "$FEED/feed.ics"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$FEED" >/dev/null 2>&1 & SERVER=$!
trap 'kill $SERVER; rm -rf "$FEED"' EXIT
fail=0
for t in devtools/test-*.js; do
    case $t in *test-weather.js) continue;; esac    # asks open-meteo.com: run it by hand
    if out=$(GI_TYPELIB_PATH="$LIB/girepository-1.0" LD_LIBRARY_PATH="$LIB" PASTEL_TEST_PORT="$PORT" timeout 30 gjs -m "$t" 2>&1); then echo "ok   $t"
    else echo "FAIL $t"; echo "$out" | grep -v 'Gtk-WARNING' | tail -8; fail=1; fi
done
if (cd app && python3 -m compileall -q pastel_settings && python3 -m pastel_settings --list-pages >/dev/null 2>&1); then echo "ok   Pastel Settings loads"
else echo "FAIL Pastel Settings"; fail=1; fi
exit $fail
