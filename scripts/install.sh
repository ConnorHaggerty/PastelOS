#!/bin/bash
# Installs Pastel OS for the current user: both shell extensions, their schemas, and Pastel Settings.
# Re-run any time; it updates in place. Use --uninstall to remove everything it added.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXT="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions"
SCHEMAS="${XDG_DATA_HOME:-$HOME/.local/share}/glib-2.0/schemas"
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICONS="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/scalable/apps"
BIN="$HOME/.local/bin"
UUIDS=(pastel-drop@pastel-os sqsy-theme@pastel-os)

if [ "${1:-}" = "--uninstall" ]; then
    for u in "${UUIDS[@]}"; do
        gnome-extensions disable "$u" 2>/dev/null || true
        rm -rf "${EXT:?}/$u"
    done
    rm -f "$SCHEMAS"/org.gnome.shell.extensions.{pastel-drop,sqsy}.gschema.xml
    glib-compile-schemas "$SCHEMAS" 2>/dev/null || true
    rm -f "$BIN/pastel-settings" "$APPS/org.pastelos.Settings.desktop" "$ICONS/org.pastelos.Settings.svg"
    bash "$ROOT/scripts/install-fonts.sh" --uninstall
    echo "Removed. (GTK colours are removed when Sqsy Theme is disabled; log out to finish.)"
    exit 0
fi

# ── can this machine run it? ──
VER="$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)"
case "$VER" in
    47|48|49|50|51) ;;
    "") echo "GNOME Shell was not found. Pastel OS is an add-on for GNOME 47 to 51." >&2; exit 1 ;;
    *) echo "Pastel OS supports GNOME 47 to 51; this is GNOME $VER, which would refuse to load it." >&2; exit 1 ;;
esac
missing=()
command -v glib-compile-schemas >/dev/null || missing+=(libglib2.0-bin)
command -v curl >/dev/null || missing+=(curl)
python3 -c "import gi; gi.require_version('Gtk', '4.0'); from gi.repository import Gtk" 2>/dev/null || missing+=(python3-gi gir1.2-gtk-4.0)
python3 -c "import gi; gi.require_version('Adw', '1'); from gi.repository import Adw" 2>/dev/null || missing+=(gir1.2-adw-1)
if [ ${#missing[@]} -gt 0 ]; then
    echo "Missing packages. Install them, then run this again:" >&2
    echo "  sudo apt install ${missing[*]}" >&2
    exit 1
fi

mkdir -p "$EXT" "$SCHEMAS" "$APPS" "$ICONS" "$BIN"
for u in "${UUIDS[@]}"; do
    glib-compile-schemas "$ROOT/extensions/$u/schemas"
    rm -rf "${EXT:?}/$u"
    ln -s "$ROOT/extensions/$u" "$EXT/$u"
    cp "$ROOT/extensions/$u"/schemas/*.gschema.xml "$SCHEMAS/"
done
glib-compile-schemas "$SCHEMAS"

sed "s|^PASTEL_APP_DIR=.*|PASTEL_APP_DIR=\"$ROOT/app\"|" "$ROOT/app/pastel-settings" > "$BIN/pastel-settings"
chmod +x "$BIN/pastel-settings"
cp "$ROOT/app/data/org.pastelos.Settings.desktop" "$APPS/"
cp "$ROOT/app/data/org.pastelos.Settings.svg" "$ICONS/"
update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -q "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" 2>/dev/null || true

# Sqsy typefaces (DM Sans / Fraunces / IBM Plex Mono). Not fatal when offline: Pastel Settings → Fonts can retry.
bash "$ROOT/scripts/install-fonts.sh" || echo "  (fonts: download failed — install later from Pastel Settings → Fonts)"

if [ -n "${PASTEL_UPDATE:-}" ]; then exit 0; fi    # update.sh: leave what is turned on or off alone, and say the rest itself

# The running shell only sees new extensions after a re-login on Wayland, so add them to the
# enabled list directly; they start at next login.
python3 - "${UUIDS[@]}" <<'PY'
import ast, subprocess, sys
def get(key):
    cur = subprocess.run(['gsettings', 'get', 'org.gnome.shell', key], capture_output=True, text=True).stdout.strip()
    return ast.literal_eval(cur.removeprefix('@as ')) if cur else []
def put(key, lst):
    subprocess.run(['gsettings', 'set', 'org.gnome.shell', key, str(lst)])
ours, on, off = sys.argv[1:], get('enabled-extensions'), get('disabled-extensions')
# --uninstall leaves them on the disabled list, which wins over the enabled one
if any(u in off for u in ours):
    put('disabled-extensions', [u for u in off if u not in ours])
put('enabled-extensions', on + [u for u in ours if u not in on])
PY
echo "Installed:"
echo "  extensions  -> $EXT/{${UUIDS[*]// /,}} (symlinked to this repo)"
echo "  app         -> $BIN/pastel-settings  (+ menu entry 'Pastel Settings')"
echo "  fonts       -> DM Sans, Fraunces, IBM Plex Mono. Make them the system fonts in Pastel Settings → Fonts"
echo "                 (or: gsettings set org.gnome.desktop.interface font-name 'DM Sans 11')"
case ":$PATH:" in *":$BIN:"*) ;; *) echo "  note        -> $BIN is not on your PATH yet; logging out and back in usually fixes that" ;; esac
echo "Keep this folder: the extensions and the app run from it. Update with: scripts/update.sh"
echo "On Wayland, log out and back in once so GNOME Shell loads the new extensions."
