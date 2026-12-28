#!/bin/bash
# Isolated headless GNOME Shell (own HOME + dbus; your session is untouched).
# Usage: scripts/smoke.sh [timeout]   Env: PASTEL_VARIANTS=dark,river  PASTEL_TABS=calendar,timer
#        PASTEL_WITH_BMS=1  PASTEL_WITH_DOCK=1  PASTEL_SECOND=1280x800  (add your installed Blur my Shell / Dash to Dock, a second monitor)
#        PASTEL_WITH_MINE=1  (all the extensions you have enabled, with your settings)
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${PASTEL_WORK:-${XDG_CACHE_HOME:-$HOME/.cache}/pastel-os/smoke}"
H="$WORK/home"; OUT="$WORK/out"; LOG="$WORK/shell.log"
# in your own cache, not a guessable name in /tmp that someone else could have made first
rm -rf "$WORK" && mkdir -p "$(dirname "$WORK")" && mkdir -m 700 "$WORK" || exit 1
mkdir -p "$H/.local/share/gnome-shell/extensions" "$H/.cache" "$H/.config" "$OUT" "$H/.local/share/pastel-os/jobs" || exit 1
for e in "$ROOT"/extensions/*@pastel-os; do cp -r "$e" "$H/.local/share/gnome-shell/extensions/"; done
cp -r "$ROOT/devtools/harness" "$H/.local/share/gnome-shell/extensions/harness@pastel-os"
BMS="$HOME/.local/share/gnome-shell/extensions/blur-my-shell@aunetx"
[ -n "${PASTEL_WITH_BMS:-}" ] && [ -d "$BMS" ] && cp -rL "$BMS" "$H/.local/share/gnome-shell/extensions/"
DOCK="$HOME/.local/share/gnome-shell/extensions/dash-to-dock@micxgx.gmail.com"
[ -d "$DOCK" ] || DOCK=/usr/share/gnome-shell/extensions/dash-to-dock@micxgx.gmail.com
[ -n "${PASTEL_WITH_DOCK:-}" ] && [ -d "$DOCK" ] && cp -rL "$DOCK" "$H/.local/share/gnome-shell/extensions/"
# PASTEL_WITH_MINE=1: every extension you have enabled, with your settings for it
if [ -n "${PASTEL_WITH_MINE:-}" ]; then
    for u in $(gsettings get org.gnome.shell enabled-extensions | tr -d "[]',"); do
        case $u in *@pastel-os) continue;; esac
        for d in "$HOME/.local/share/gnome-shell/extensions/$u" "/usr/share/gnome-shell/extensions/$u"; do
            [ -d "$d" ] && [ ! -d "$H/.local/share/gnome-shell/extensions/$u" ] && cp -rL "$d" "$H/.local/share/gnome-shell/extensions/" && MINE="${MINE:-}, '$u'"
        done
    done
    mkdir -p "$H/.config/glib-2.0/settings"
    dconf dump /org/gnome/shell/extensions/ | awk '/^\[/ {keep = !/^\[(pastel-drop|sqsy)/; sub(/^\[/, "[org/gnome/shell/extensions/")} keep' > "$H/.config/glib-2.0/settings/keyfile"
    cp "$HOME/.face" "$H/.face" 2>/dev/null
fi
NOW=$(date +%s)
printf '{"id":"build","title":"Build phase 3","agent":"rexy","status":"running","progress":0.6,"updated":%s}\n' "$NOW" > "$H/.local/share/pastel-os/jobs/build.json"
printf '{"id":"review","title":"Review settings app","agent":"claude","status":"queued","updated":%s}\n' "$NOW" > "$H/.local/share/pastel-os/jobs/review.json"
# calendar sync: an .ics dropped in the feed folder must show up merged in the Calendar page
mkdir -p "$H/.local/share/pastel-os/calendars"
TODAY=$(date +%Y%m%d)
printf 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:harness@pastel-os\r\nDTSTART:%sT090000\r\nDTEND:%sT100000\r\nSUMMARY:Harness sync event\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n' "$TODAY" "$TODAY" > "$H/.local/share/pastel-os/calendars/harness.ics"
# agent safeguard: a decoy "agent" (renamed sleep) with a 1 MB limit must get paused; real agents are never matched
DECOY_NAME="decoy-$$"    # its own name, so runs side by side leave each other alone
mkdir -p "$H/.config/pastel-os"; cp "$(command -v sleep)" "$WORK/$DECOY_NAME"
printf '{"processNames":["%s"],"guard":{"enabled":true,"action":"pause","maxMemoryMb":1}}\n' "$DECOY_NAME" > "$H/.config/pastel-os/agents.json"
"$WORK/$DECOY_NAME" 600 & DECOY=$!
export HOME="$H" XDG_DATA_HOME="$H/.local/share" XDG_CONFIG_HOME="$H/.config" XDG_CACHE_HOME="$H/.cache"
export GSETTINGS_BACKEND=keyfile PASTEL_OUT="$OUT"
# its own runtime folder: GNOME keeps a "disable extensions after a crash" marker there, which must never be yours
export XDG_RUNTIME_DIR="$WORK/run"; mkdir -m 700 "$XDG_RUNTIME_DIR" || exit 1
unset WAYLAND_DISPLAY DISPLAY
EXTS="'pastel-drop@pastel-os', 'harness@pastel-os'"
[ -d "$ROOT/extensions/sqsy-theme@pastel-os" ] && EXTS="'sqsy-theme@pastel-os', $EXTS"
[ -d "$H/.local/share/gnome-shell/extensions/blur-my-shell@aunetx" ] && EXTS="'blur-my-shell@aunetx', $EXTS"
[ -d "$H/.local/share/gnome-shell/extensions/dash-to-dock@micxgx.gmail.com" ] && EXTS="$EXTS, 'dash-to-dock@micxgx.gmail.com'"
[ -n "${MINE:-}" ] && EXTS="'pastel-drop@pastel-os', 'harness@pastel-os', 'sqsy-theme@pastel-os'$MINE"
cat > "$WORK/inner.sh" <<IN
gsettings set org.gnome.shell enabled-extensions "[$EXTS]"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.desktop.interface enable-animations true
exec gnome-shell --headless --wayland --no-x11 --wayland-display=pastel-$$ --virtual-monitor 1600x1000 ${PASTEL_SECOND:+--virtual-monitor $PASTEL_SECOND} --force-animations
IN
timeout "${1:-240}" dbus-run-session -- bash "$WORK/inner.sh" > "$LOG" 2>&1
fail=0
grep -q '\[pastel-harness\] DONE' "$LOG" || { echo "FAIL: harness did not finish"; fail=1; }
grep -q '\[pastel-harness\] FAIL' "$LOG" && { echo "FAIL: harness checks"; fail=1; }
# touching destroyed widgets is a bug too; the shell's own shutdown (after DONE) is not
if sed '/\[pastel-harness\] DONE/q' "$LOG" | grep -A5 -E 'already disposed|sweeping phase' | grep -oE '(pastel-drop|sqsy-theme)@pastel-os/[a-zA-Z/]+\.js:[0-9]+' | sort | uniq -c | head -10 | grep .; then echo "FAIL: used after destroy"; fail=1; fi
if grep -E 'JS ERROR|JS WARNING|Extension [a-z-]+@pastel-os|TypeError|ReferenceError' "$LOG" | grep -v '\[pastel-harness\]' | head -30 | grep .; then echo "FAIL: errors in log"; fail=1; fi
DSTATE=$(awk '{print $3}' /proc/$DECOY/stat 2>/dev/null); kill -CONT $DECOY 2>/dev/null; kill $DECOY 2>/dev/null
if [ "$DSTATE" = T ] && grep -q '"action":"pause"' "$H/.local/share/pastel-os/agent-guard.jsonl" 2>/dev/null; then echo "  agent guard: decoy paused + logged"
else echo "FAIL: agent guard did not pause decoy (state=$DSTATE)"; fail=1; fi
grep '\[pastel-harness\]' "$LOG" | grep -v ' shot ' | sed 's/.*\[pastel-harness\]/  /'
[ $fail = 0 ] && echo "SMOKE PASS ($OUT)" || echo "SMOKE FAIL (log $LOG)"
exit $fail
