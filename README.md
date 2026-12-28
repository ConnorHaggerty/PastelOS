# Pastel OS

A lightweight add-on for GNOME on Debian-based systems: a Caelestia-style shell, a matching theme, and a control
panel that covers what Windows users expect to find. All three share the sqsy design language.

| Piece | What it is |
|---|---|
| `extensions/pastel-drop@pastel-os` — **Pastel Shell** | [Caelestia Shell](https://github.com/caelestia-dots/shell) for GNOME: a bar down the left, a border around the screen, and a dashboard, launcher, session menu, volume, notifications and utilities that flow out of it as one surface. |
| `extensions/sqsy-theme@pastel-os` | The **sqsy theme** for the shell + GTK apps: Dark, Light (Paper), River, Ink, seven pastel accents, rainbow quick toggles, translucent surfaces that sit on top of **Blur my Shell**. Switch live from Quick Settings. |
| `app/` — **Pastel Settings** | A control panel with Windows-Control-Panel depth: 13 categories, 52 areas, global search (Ctrl+K). |

## Install

You need GNOME 47 to 51. Debian 13 has 48, which is what this is developed on; the full test also passes on the
others. Check with
`gnome-shell --version`. Everything installs for your user only; the script never asks for root.

1. Install what it needs:

       sudo apt install git curl python3-gi gir1.2-gtk-4.0 gir1.2-adw-1 libglib2.0-bin

2. Get it, somewhere it can stay (the extensions and the app run from this folder):

       git clone https://github.com/ConnorHaggerty/PastelOS.git ~/PastelOS
       cd ~/PastelOS
       scripts/install.sh

3. Log out and back in. On Wayland GNOME only finds new extensions at login.

Press **Super** and start typing to launch something, or open **Pastel Settings** from there. The bar replaces GNOME's
top bar; to go back at any time, turn off *Pastel Settings → Pastel Shell → Bar & Panels → Use Pastel Shell*.

| To | Run |
|---|---|
| Update | `scripts/update.sh`, then log out and back in. `--check` only shows what is new. Your settings are kept |
| Remove | `scripts/install.sh --uninstall`, then log out and back in |
| Install only the fonts | `scripts/install-fonts.sh` (DM Sans, Fraunces, IBM Plex Mono → `~/.local/share/fonts/sqsy`) |

The installer turns on both extensions, adds `pastel-settings` to `~/.local/bin` and the app menu, and downloads the fonts.
They are installed but not forced: Pastel Settings → Fonts switches with one click. [Blur my Shell](https://github.com/aunetx/blur-my-shell)
is optional and adds the glass.

**If something is wrong**

- *Nothing changed after logging in*: `gnome-extensions info pastel-drop@pastel-os` shows the state and any error.
- *The desktop is unusable*: press Ctrl+Alt+F3, sign in, run `gnome-extensions disable pastel-drop@pastel-os`
  (or `gsettings set org.gnome.shell disable-user-extensions true`) and return with Ctrl+Alt+F1 or F2.
- *`pastel-settings` is not found*: `~/.local/bin` is not on your PATH; log out and back in, or start it from the app menu.

## Pastel Shell

A port of Caelestia Shell's drawers. The bar, border and panels are one shape drawn by its blob shader, so panels
melt into the edge they come from. It replaces GNOME's top bar while it is enabled and puts everything back when disabled.

| Panel | Opens with |
|---|---|
| Dashboard | touch the top edge, click the clock, or **Super+C** |
| Launcher | **Super**, the logo, or drag up from the bottom edge. `>` lists commands, `>calc 2*21`, `>scheme` |
| Session menu | the power button, or drag left from the middle of the right edge |
| Volume / brightness | touch the middle of the right edge; the volume keys show it too |
| Notifications | **Super+V**, or drag left from the upper right edge |
| Utilities | touch the bottom right corner |
| Popouts | hover the window title, network, Bluetooth or battery icons |
| Window wheel | hover the window title, once chosen in Pastel Settings → Pastel Shell → Bar & Panels. Point at an icon or scroll, then click; middle click closes that window |
| Quick Settings | click the status icons (**Super+S**) |

- **Super** twice goes to the overview. Turn the launcher off Super in the settings if you prefer the overview first.
- Touchscreens: tap or swipe in from an edge to open its panel, tap elsewhere to close it. Press the window title,
  slide to a window on the wheel and let go to switch in one movement.
- Scroll the bar: workspaces over the workspace pill, volume on the upper half, brightness on the lower half.
- **Ctrl+Tab** / **Ctrl+PgUp/PgDn** cycle dashboard tabs, **Alt+1…8** jump, **Esc** closes.
- Tabs: Dashboard, Media, Performance and Weather follow Caelestia; Calendar, Timer, Reminders and Agents are ours.
  Reorder or hide them in Pastel Settings → Pastel Shell → Dashboard.
- Weather asks open-meteo.com, and only after you type a town. Caelestia looks your location up from your IP address; this doesn't.
- Extension indicators move into the bar's tray; ones too wide for it sit behind the small arrow.
- The main monitor gets the bar; others get the border (can be turned off). Fullscreen windows hide all of it.
- Reminders understand `stretch in 20m`, `standup at 9:30`, `pay rent tomorrow 10am`, `call tonight 8pm`.
- Agents: Claude Code sessions are detected automatically; anything else can report progress by writing
  `~/.local/share/pastel-os/jobs/<id>.json`:
  `{"id":"build","title":"Build","agent":"ci","status":"running","progress":0.4,"updated":1764340000}`
  (status: running, queued, failed, done, blocked, paused).

Not ported: lyrics (they come from a web service that would see every track you play), the music visualiser
(it needs `cava`), the animated GIFs, the wallpaper picker, and the surface's wobble while it moves.

Code: `lib/drawers.js` (layout and pointer rules) and `lib/blob.js` (the surface) have no GNOME imports and are unit-tested;
`shell/shell.js` applies them. Sources and licences are in the extension's `NOTICE.md`.

## Calendar sync

The Calendar page merges three sources: GNOME Online Accounts / Evolution (via the stock
clock's event source — a Google account signed in there just works), ICS feed URLs, and
local `.ics` files. Feeds are parsed (`lib/ics.js`: recurrences, EXDATE, TZID), cached in
`~/.cache/pastel-drop/calendar-cache.json`, and refreshed in the background.

- **Google Calendar**: either sign in under GNOME Settings → Online Accounts (zero config
  here), or paste the *secret iCal address* (Google Calendar → ⋮ → Settings → your calendar →
  Integrate calendar) as an ICS URL in Pastel Settings → Pastel Shell → Weather & Calendars.
- **Any CalDAV account** (incl. Google via OAuth): sync it outside the shell with vdirsyncer
  into `~/.local/share/pastel-os/calendars/*.ics` — the folder is watched and merged live,
  the same feed pattern as Agents jobs. Local `.ics` paths can also be listed in settings.

## Blur my Shell

Both extensions are built to sit on Blur my Shell (v70+, popup blur on):
- Pastel Shell puts a `bms-popup-blur-target` behind the bar and each panel, so they are blurred with *your* pipeline,
  and turns its own surface see-through only while Blur my Shell is really blurring.
- Blur my Shell paints its own glass tint on popups (`!important`). Sqsy keeps that glass strength per mode
  (transparent/dark/light) but swaps in the variant's hue, and keeps the pastel quick toggles on top.
- Without Blur my Shell (or with its popup blur off) the surface is **Solid** (fully opaque, the default) or
  **Tinted** (95%), set under Pastel Shell → Bar & Panels → *Surface without Blur my Shell*. Never see-through either way.

`PASTEL_WITH_BMS=1 scripts/smoke.sh` runs the headless test with your installed Blur my Shell loaded
(`PASTEL_WITH_DOCK=1` adds Dash to Dock, `PASTEL_SECOND=1280x800` a second monitor).

## Sqsy Theme

Variant/accent live in `org.gnome.shell.extensions.sqsy`; Pastel Shell and Pastel Settings follow it.
GTK colours go to `~/.config/gtk-{3,4}.0/sqsy.css`, imported from `gtk.css` between
`/* SqsyTheme Start/End */` markers (the rest of `gtk.css` is left alone). Apps pick changes up on restart.

## Pastel Settings

`pastel-settings [--page ID[:sub]]` — `pastel-settings --list-pages` prints the ids.

- **System & Security**: About (hostname), Power (profiles, suspend, battery), Storage (drives, mount, folder sizes, cleanup),
  Privacy & Security (lock, camera/mic, history, firewall), Services (systemd user+system), Updates
- **Network & Internet**: Sharing (remote desktop over RDP with sign-in details, media sharing, file sharing), Network Adapters (per-NIC on/off, IPv4/IPv6 DHCP/manual, extra addresses, gateway, DNS + presets, MTU,
  cloned MAC, metered), Wi-Fi, VPN & Proxy
- **Hardware & Sound**: Sound (default devices, volumes, **enable/disable whole cards**, profiles, app volumes, speaker test),
  Displays (resolution, refresh, scale, rotation, primary, on/off via Mutter; night light; fractional scaling), Bluetooth,
  Mouse & Touchpad, Keyboard (layouts, repeat, Caps/Compose, custom shortcuts), Devices (Device Manager), Printers
- **Personalization**: Appearance (Sqsy), Desktop Layout (presets: Pastel, macOS-style, Windows-style, Ubuntu-style, GNOME;
  save/restore snapshots of your own layout — dock/panel/menu extensions + their dconf + window buttons + favourites;
  your layout is saved as "My desktop" on first visit and "Before last change" before every apply; Windows-style checks
  ArcMenu's GMenu dependency), Themes & Cursors (icons, cursors, **legacy GTK 3 themes**: pick, get adw-gtk3, install from
  an archive, let Flatpak apps use them), Fonts (Sqsy fonts recommended), Wallpaper, Multitasking (hot corner, screen edges,
  workspaces, app switching)
- **Pastel Shell**: Bar & Panels (on/off, Super key, hover, shortcut, colours, surface, motion), Dashboard (tabs, order,
  agents feed), Weather & Calendars
- **Accounts**: Users, Computer Name & Domain (hostname, description, location, chassis; workgroup via smb.conf; join/leave
  AD/FreeIPA with realmd), Online Accounts (per-account services, remove), Wellbeing (screen time limit, break reminders)
  · **Clock & Region**: Date & Time, Region & Language
- **Apps**: Default Apps, Startup Apps, Notifications (per app), Search (which apps appear in overview search and in what
  order, indexed folders), Installed Apps · **Ease of Access**
- **Tools**: System Tools (one list of GNOME's own utilities — System Monitor, Disks, Disk Usage, Logs, Passwords,
  Firmware, dconf Editor… — with install buttons for missing ones), then the Windows utilities GNOME lacks: Event Viewer (journal), Task Scheduler (systemd user timers +
  crontab view), Environment Variables (~/.config/environment.d), Hosts File (add/remove/block), Folder Options (Files),
  Virtual Memory (swap, swappiness)
- GNOME Settings panels are covered natively across the categories above (no link-only pages) · **Tweaks**: Windows &
  Titlebars, Top Bar, General (the GNOME Tweaks options, natively) · **Extensions**: Installed + Get Extensions
  (search/install from extensions.gnome.org through GNOME Shell's own install prompt)
- **Agents**: Agents (live agent sessions with CPU/memory, pause/resume/stop one or all, open project folder; jobs feed
  with remove/clear finished; which process names count as agents) and Agent Safeguards:
  - *Resource limits* (memory, run time, sustained CPU, agents at once → notify / pause / stop), saved to
    `~/.config/pastel-os/agents.json` and enforced by Pastel Shell in the shell even when Settings is closed.
    Actions are logged to `~/.local/share/pastel-os/agent-guard.jsonl` and listed on the page.
  - *Claude Code permissions* in `~/.claude/settings.json`: starting permission mode, lock out bypass mode,
    one-switch guard rails (destructive deletes, git history, root, secrets, shell config, ask before push/web),
    custom deny/ask/allow rules, and a read-only view of hooks. Other keys are preserved; the original file is
    copied once to `settings.json.pastel-backup` before the first change.

Needs: python3-gi, GTK 4, libadwaita ≥ 1.5, NetworkManager (nmcli), PipeWire (wpctl, pw-dump), bluez, systemd.
The loading spinner is `assets/pastel-os-spinner-ring.svg` animated natively.

## Test

    scripts/test.sh           # unit tests, a few seconds
    scripts/smoke.sh          # headless GNOME Shell: opens every panel with a real pointer and keyboard, checks it, takes screenshots
    scripts/app-shots.sh      # renders every Pastel Settings page to ~/.cache/pastel-os/app-shots/out
                              # PASTEL_SEED_CLAUDE=1 copies your Claude settings into the throwaway home;
                              # PASTEL_SHOT_SCROLL=0.5 scrolls pages before the shot

The smoke test also checks the agent safeguard: it starts a decoy process with a 1 MB limit and expects it paused.

## Licence

Copyright © 2026 Connor Haggerty. Pastel OS is free software under the [GNU General Public License v3.0](LICENSE).

Pastel Shell (`extensions/pastel-drop@pastel-os`) is a port of [Caelestia Shell](https://github.com/caelestia-dots/shell),
also GPL-3.0. Its [`NOTICE.md`](extensions/pastel-drop@pastel-os/NOTICE.md) lists every source. The bundled font
(SIL Open Font License 1.1) and icons (Apache License 2.0) keep their own licences.
