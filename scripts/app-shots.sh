#!/bin/bash
# Renders every Pastel Settings page inside an isolated headless GNOME Shell and saves PNGs.
# Usage: scripts/app-shots.sh [page ...]   (default: all)   Env: PASTEL_VARIANT=river
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${PASTEL_WORK:-${XDG_CACHE_HOME:-$HOME/.cache}/pastel-os/app-shots}"; H="$WORK/home"; OUT="$WORK/out"
# in your own cache, not a guessable name in /tmp that someone else could have made first
rm -rf "$WORK" && mkdir -p "$(dirname "$WORK")" && mkdir -m 700 "$WORK" || exit 1
mkdir -p "$H/.local/share/gnome-shell/extensions" "$H/.config" "$H/.cache" "$OUT" || exit 1
for e in "$ROOT"/extensions/*@pastel-os; do cp -r "$e" "$H/.local/share/gnome-shell/extensions/"; done
# PASTEL_SEED_CLAUDE=1 copies your ~/.claude/settings.json into the throwaway HOME (read-only for your real one)
[ -n "${PASTEL_SEED_CLAUDE:-}" ] && [ -f "$HOME/.claude/settings.json" ] && mkdir -p "$H/.claude" && cp "$HOME/.claude/settings.json" "$H/.claude/"
PAGES="${*:-$(cd "$ROOT/app" && python3 -m pastel_settings --list-pages 2>/dev/null | awk '{print $1}' | tr '\n' ' ')}"
export HOME="$H" XDG_DATA_HOME="$H/.local/share" XDG_CONFIG_HOME="$H/.config" XDG_CACHE_HOME="$H/.cache" GSETTINGS_BACKEND=keyfile
export XDG_RUNTIME_DIR="$WORK/run"; mkdir -m 700 "$XDG_RUNTIME_DIR" || exit 1    # see smoke.sh
unset WAYLAND_DISPLAY DISPLAY
cat > "$WORK/inner.sh" <<IN
gsettings set org.gnome.shell enabled-extensions "['sqsy-theme@pastel-os', 'pastel-drop@pastel-os']"
gsettings set org.gnome.shell disable-user-extensions false
gnome-shell --headless --wayland --no-x11 --wayland-display=pastel-app-$$ --virtual-monitor 1400x900 >"$WORK/shell.log" 2>&1 &
sleep 6
GSETTINGS_SCHEMA_DIR= gsettings --schemadir "$H/.local/share/gnome-shell/extensions/sqsy-theme@pastel-os/schemas" set org.gnome.shell.extensions.sqsy variant "${PASTEL_VARIANT:-river}"
cd "$ROOT/app"
for p in home $PAGES; do
  if [ "\$p" = home ]; then arg=""; else arg="--page \$p"; fi
  WAYLAND_DISPLAY=pastel-app-$$ GDK_BACKEND=wayland timeout 40 python3 -m pastel_settings \$arg --screenshot "$OUT/\$p.png" >>"$WORK/app.log" 2>&1 || echo "FAILED \$p" >>"$WORK/app.log"
done
kill %1
IN
timeout 900 dbus-run-session -- bash "$WORK/inner.sh"
grep -E "Traceback|Error|FAILED|CRITICAL" -A3 "$WORK/app.log" | grep -v "custom-accent\|Theme parser" | head -60
echo "$(ls "$OUT" | wc -l) screenshots in $OUT"
