"""Desktop Layout picker: presets (Pastel, macOS-style, Windows-style, Ubuntu-style, GNOME) and saved
snapshots of *your* layout. A snapshot = which layout extensions are on + their settings (dconf dumps)
+ window buttons, favourites and a few shell keys. Applying anything first saves "Before last change"."""
import json
import math
import os
import re
import time

from gi.repository import Adw, Gio, GLib, Gtk

from .. import sh
from .. import tokens
from .. import widgets as W
from ..widgets import Page
from .gnome import install_remote, shell_proxy

STORE = os.path.join(GLib.get_user_config_dir(), 'pastel-os', 'layouts')
EXT = '/org/gnome/shell/extensions/'
# extensions that decide the *shape* of the desktop; presets switch these, everything else is left alone
LAYOUT_EXTS = {
    'dash-to-dock@micxgx.gmail.com': 'dash-to-dock', 'ubuntu-dock@ubuntu.com': 'dash-to-dock',
    'dash-to-panel@jderose9.github.com': 'dash-to-panel', 'arcmenu@arcmenu.com': 'arcmenu',
    'just-perfection-desktop@just-perfection': 'just-perfection', 'dynamic-panel@velhlkj.com': 'dynamic-panel',
    'kiwimenu@kemma': 'kiwimenu', 'wsmatrix@martin.zurowietz.de': 'wsmatrix', 'isle@zickrian.github.io': 'isle',
}
SWITCHED = {'dash-to-dock@micxgx.gmail.com', 'ubuntu-dock@ubuntu.com', 'dash-to-panel@jderose9.github.com',
            'arcmenu@arcmenu.com', 'dynamic-panel@velhlkj.com', 'kiwimenu@kemma'}
# snapshot also captures these dirs (look-and-feel extensions people tune alongside the layout)
EXTRA_DIRS = ['blur-my-shell', 'pastel-drop', 'sqsy']
KEYS = ['/org/gnome/desktop/wm/preferences/button-layout', '/org/gnome/mutter/center-new-windows',
        '/org/gnome/mutter/dynamic-workspaces', '/org/gnome/desktop/interface/enable-hot-corners',
        '/org/gnome/desktop/interface/clock-show-weekday', '/org/gnome/desktop/interface/clock-show-seconds',
        '/org/gnome/shell/favorite-apps', '/org/gnome/desktop/wm/preferences/num-workspaces']

DOCK = 'dash-to-dock@micxgx.gmail.com'
PANEL = 'dash-to-panel@jderose9.github.com'
ARC = 'arcmenu@arcmenu.com'
D = EXT + 'dash-to-dock/'
WMB = '/org/gnome/desktop/wm/preferences/button-layout'

PRESETS = [
    {'id': 'pastel', 'name': 'Pastel', 'desc': 'Floating dock that tucks away, drop-down in the middle, buttons on the right.',
     'enable': [DOCK], 'thumb': {'top': True, 'dock': 'bottom', 'float': True, 'buttons': 'right'},
     'dconf': {D + 'dock-position': "'BOTTOM'", D + 'extend-height': 'false', D + 'dock-fixed': 'false',
               D + 'intellihide': 'true', D + 'autohide': 'true', D + 'dash-max-icon-size': '48',
               D + 'show-trash': 'false', WMB: "'appmenu:minimize,maximize,close'",
               '/org/gnome/mutter/center-new-windows': 'true'}},
    {'id': 'mac', 'name': 'macOS-style', 'desc': 'Always-visible dock at the bottom, traffic-light buttons on the left.',
     'enable': [DOCK], 'thumb': {'top': True, 'dock': 'bottom', 'float': False, 'buttons': 'left'},
     'dconf': {D + 'dock-position': "'BOTTOM'", D + 'extend-height': 'false', D + 'dock-fixed': 'true',
               D + 'intellihide': 'false', D + 'autohide': 'false', D + 'dash-max-icon-size': '52',
               D + 'show-trash': 'true', WMB: "'close,minimize,maximize:appmenu'",
               '/org/gnome/mutter/center-new-windows': 'true'}},
    {'id': 'windows', 'name': 'Windows-style', 'desc': 'One taskbar at the bottom with a start menu, clock and tray on the right.',
     'enable': [PANEL, ARC], 'needs': [('GMenu', '3.0', 'gir1.2-gmenu-3.0', 'ArcMenu')], 'thumb': {'top': False, 'taskbar': True, 'buttons': 'right'},
     'dconf': {WMB: "'appmenu:minimize,maximize,close'", '/org/gnome/desktop/interface/enable-hot-corners': 'false'}},
    {'id': 'ubuntu', 'name': 'Ubuntu-style', 'desc': 'Full-height dock pinned to the left, top bar kept.',
     'enable': [DOCK], 'thumb': {'top': True, 'dock': 'left', 'buttons': 'right'},
     'dconf': {D + 'dock-position': "'LEFT'", D + 'extend-height': 'true', D + 'dock-fixed': 'true',
               D + 'intellihide': 'false', D + 'autohide': 'false', D + 'dash-max-icon-size': '40',
               WMB: "'appmenu:minimize,maximize,close'"}},
    {'id': 'gnome', 'name': 'GNOME', 'desc': 'Stock GNOME: no dock, apps live in the overview, close button only.',
     'enable': [], 'thumb': {'top': True, 'buttons': 'right', 'close_only': True},
     'dconf': {WMB: "'appmenu:close'", '/org/gnome/desktop/interface/enable-hot-corners': 'true'}},
]


# ── dconf helpers ───────────────────────────────────────────────────────────────
def dconf(*args, input=None):
    return sh.run_sync(['dconf'] + list(args), input=input)


def shell_settings():
    return Gio.Settings.new('org.gnome.shell')


def snapshot(name):
    s = shell_settings()
    enabled = s.get_strv('enabled-extensions')
    dirs = {}
    for d in sorted(set(LAYOUT_EXTS.values()) | set(EXTRA_DIRS)):
        rc, out, _ = dconf('dump', EXT + d + '/')
        if rc == 0 and out.strip():
            dirs[d] = out
    keys = {}
    for k in KEYS:
        rc, out, _ = dconf('read', k)
        keys[k] = out.strip() or None
    return {'name': name, 'created': int(time.time()), 'enabled': enabled, 'dirs': dirs, 'keys': keys}


def save(snap, fname=None):
    os.makedirs(STORE, exist_ok=True)
    fname = fname or (re.sub(r'[^a-z0-9-]+', '-', snap['name'].lower()).strip('-') or 'layout') + '.json'
    with open(os.path.join(STORE, fname), 'w') as f:
        json.dump(snap, f, indent=1)
    return fname


def saved():
    out = []
    try:
        names = sorted(os.listdir(STORE))
    except OSError:
        return []
    for n in names:
        if n.endswith('.json'):
            try:
                with open(os.path.join(STORE, n)) as f:
                    d = json.load(f)
                d['_file'] = n
                out.append(d)
            except (OSError, ValueError):
                pass
    return sorted(out, key=lambda d: (d['_file'] != 'before-last-change.json', -d.get('created', 0)))


def restore(snap):
    for d, dump in snap.get('dirs', {}).items():
        dconf('reset', '-f', EXT + d + '/')
        dconf('load', EXT + d + '/', input=dump)
    for k, v in snap.get('keys', {}).items():
        if v is None:
            dconf('reset', k)
        else:
            dconf('write', k, v)
    shell_settings().set_strv('enabled-extensions', snap.get('enabled', []))


def apply_preset(p):
    for k, v in p['dconf'].items():
        dconf('write', k, v)
    s = shell_settings()
    cur = [u for u in s.get_strv('enabled-extensions') if u not in SWITCHED]
    s.set_strv('enabled-extensions', cur + [u for u in p['enable'] if u not in cur])


def missing_libs(p):
    """[(namespace, version, apt package, needed by)] whose GObject typelib isn't installed."""
    out = []
    for ns, ver, pkg, who in p.get('needs', []):
        found = any(os.path.exists(os.path.join(d, f'{ns}-{ver}.typelib'))
                    for d in ('/usr/lib/x86_64-linux-gnu/girepository-1.0', '/usr/lib/girepository-1.0',
                              '/usr/lib64/girepository-1.0', '/usr/lib/aarch64-linux-gnu/girepository-1.0'))
        if not found:
            out.append((ns, ver, pkg, who))
    return out


def thumb_of(snap):
    """Guess a thumbnail for a saved layout from its contents."""
    en = set(snap.get('enabled', []))
    dirs = snap.get('dirs', {})
    t = {'top': True, 'buttons': 'right'}
    bl = (snap.get('keys', {}).get(WMB) or '').strip("'")
    if bl.startswith('close'):
        t['buttons'] = 'left'
    if bl in ('appmenu:close', ':close'):
        t['close_only'] = True
    if PANEL in en:
        t.update(taskbar=True, top=False)
    elif DOCK in en or 'ubuntu-dock@ubuntu.com' in en:
        dump = dirs.get('dash-to-dock', '')
        pos = re.search(r"dock-position='(\w+)'", dump)
        t['dock'] = (pos.group(1).lower() if pos else 'bottom')
        t['float'] = 'extend-height=true' not in dump
    jp = dirs.get('just-perfection', '')
    if re.search(r'^panel=false', jp, re.M):
        t['top'] = False
    return t


# ── thumbnail ───────────────────────────────────────────────────────────────────
class LayoutThumb(Gtk.DrawingArea):
    def __init__(self, spec, w=220, h=132):
        super().__init__(content_width=w, content_height=h)
        self.spec = spec
        self.set_draw_func(self._draw)

    @staticmethod
    def _rr(cr, x, y, w, h, r):
        r = min(r, w / 2, h / 2)
        cr.new_sub_path()
        cr.arc(x + w - r, y + r, r, -math.pi / 2, 0)
        cr.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
        cr.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
        cr.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
        cr.close_path()

    def _draw(self, _a, cr, w, h):
        t = tokens.current()
        s = self.spec

        def rgb(hexs, a=1.0):
            hexs = hexs.lstrip('#')
            cr.set_source_rgba(int(hexs[0:2], 16) / 255, int(hexs[2:4], 16) / 255, int(hexs[4:6], 16) / 255, a)
        P = t['pastel']
        # wallpaper
        self._rr(cr, 0, 0, w, h, 12)
        rgb(t['s2'])
        cr.fill()
        self._rr(cr, 0, 0, w, h, 12)
        cr.clip()
        for i, (cx, cy, rad, col) in enumerate([(0.2, 0.8, 0.5, 'lavender'), (0.85, 0.25, 0.45, 'mint'), (0.6, 1.0, 0.4, 'rose')]):
            rgb(P[col], 0.22)
            cr.arc(cx * w, cy * h, rad * w * 0.6, 0, 2 * math.pi)
            cr.fill()
        top = 9 if s.get('top') else 0
        if top:
            rgb(t['bg'], 0.92)
            cr.rectangle(0, 0, w, top)
            cr.fill()
            rgb(P['lavender'])
            self._rr(cr, w / 2 - 14, 2.5, 28, 4, 2)
            cr.fill()
        left = 0
        bottom = 0
        dock = s.get('dock')
        if s.get('taskbar'):
            bottom = 14
            rgb(t['bg'], 0.95)
            cr.rectangle(0, h - bottom, w, bottom)
            cr.fill()
            rgb(P['sky'])
            self._rr(cr, 6, h - 11, 8, 8, 2)
            cr.fill()
            for i in range(4):
                rgb(P[['peach', 'mint', 'rose', 'lemon'][i]])
                self._rr(cr, 22 + i * 12, h - 11, 8, 8, 2)
                cr.fill()
            rgb(t['text2'], 0.7)
            cr.rectangle(w - 26, h - 9, 18, 4)
            cr.fill()
        elif dock == 'left':
            left = 16
            rgb(t['bg'], 0.9)
            cr.rectangle(0, top, left, h - top)
            cr.fill()
            for i in range(5):
                rgb(P[['sky', 'peach', 'mint', 'rose', 'lemon'][i]])
                self._rr(cr, 4, top + 6 + i * 13, 8, 8, 2)
                cr.fill()
        elif dock == 'bottom':
            dw, dh = 92, 15
            y = h - dh - (5 if s.get('float', True) else 2)
            rgb(t['bg'], 0.9)
            self._rr(cr, w / 2 - dw / 2, y, dw, dh, 6)
            cr.fill()
            for i in range(6):
                rgb(P[['sky', 'peach', 'mint', 'rose', 'lemon', 'lavender'][i]])
                self._rr(cr, w / 2 - dw / 2 + 6 + i * 14.3, y + 3.5, 8, 8, 2)
                cr.fill()
            bottom = 0 if s.get('float', True) else dh + 2
        # a window
        wx, wy = left + 0.16 * (w - left), top + 12
        ww, wh = 0.62 * (w - left), h - top - bottom - 40
        rgb(t['s1'])
        self._rr(cr, wx, wy, ww, wh, 6)
        cr.fill()
        rgb(t['s3'])
        self._rr(cr, wx, wy, ww, 11, 6)
        cr.fill()
        cr.rectangle(wx, wy + 6, ww, 5)
        cr.fill()
        n = 1 if s.get('close_only') else 3
        cols = ['coral', 'lemon', 'mint'] if s.get('buttons') == 'left' else ['lemon', 'mint', 'coral'][-n:]
        if s.get('close_only'):
            cols = ['coral']
        for i, col in enumerate(cols):
            x = wx + 7 + i * 7 if s.get('buttons') == 'left' else wx + ww - 7 - (len(cols) - 1 - i) * 7
            rgb(P[col])
            cr.arc(x, wy + 5.5, 2.3, 0, 2 * math.pi)
            cr.fill()
        rgb(t['text3'], 0.35)
        for i in range(3):
            cr.rectangle(wx + 8, wy + 18 + i * 7, ww * (0.7 - i * 0.15), 3)
            cr.fill()


# ── page ────────────────────────────────────────────────────────────────────────
class LayoutPage(Page):
    id = 'layout'
    title = 'Desktop Layout'
    icon = 'view-dual-symbolic'
    color = 'lavender'
    category = 'personal'
    blurb = 'Pick the shape of your desktop, or save yours and switch back any time'
    keywords = 'desktop layout, dock, taskbar, panel, mac layout, windows layout, ubuntu, start menu, dash to dock, ' \
               'dash to panel, arcmenu, save layout, restore layout, presets'

    def build(self, c):
        if not saved():
            # first visit: keep whatever the desktop looks like right now, before anything can change it
            save(snapshot('My desktop'), 'my-desktop.json')
        try:
            self.installed = set(shell_proxy().call_sync('ListExtensions', None, Gio.DBusCallFlags.NONE, 5000, None).unpack()[0])
        except GLib.Error:
            self.installed = None
        enabled = set(shell_settings().get_strv('enabled-extensions'))

        g = W.group('Saved layouts', 'Snapshots of your own setup: which dock, panel and menu extensions are on and '
                    'every setting they had.')
        for snap in saved():
            when = time.strftime('%b %d, %H:%M', time.localtime(snap.get('created', 0)))
            n_ext = len([u for u in snap.get('enabled', []) if u in LAYOUT_EXTS])
            r = Adw.ActionRow(title=GLib.markup_escape_text(snap.get('name', snap['_file'])),
                              subtitle=f'Saved {when} · {n_ext} layout extension{"s" if n_ext != 1 else ""}')
            r.add_prefix(LayoutThumb(thumb_of(snap), 96, 58))
            r.add_suffix(W.button('Apply', lambda s=snap: self._apply_saved(s), 'pill-btn', 'suggested-action'))
            r.add_suffix(W.button(None, lambda s=snap: self._overwrite(s), icon='document-save-symbolic',
                                  tooltip='Replace with the current desktop'))
            r.add_suffix(W.button(None, lambda s=snap: self._delete(s), icon='user-trash-symbolic', tooltip='Delete'))
            g.add(r)
        name = Adw.EntryRow(title='Save the current desktop as…')
        name.add_suffix(W.button('Save', lambda: self._save(name.get_text())))
        g.add(name)
        c.append(g)

        c.append(W.label('Presets', 'heading'))
        flow = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, max_children_per_line=3, min_children_per_line=2,
                           column_spacing=14, row_spacing=14, homogeneous=True)
        for p in PRESETS:
            card = W.box(True, 8, css_classes=['card', 'layout-card'])
            card.set_margin_top(2)
            th = LayoutThumb(p['thumb'])
            th.set_halign(Gtk.Align.CENTER)
            th.set_margin_top(12)
            card.append(th)
            inner = W.box(True, 4, margin_start=14, margin_end=14, margin_bottom=14)
            inner.append(W.label(p['name'], 'heading'))
            inner.append(W.label(p['desc'], 'muted', wrap=True))
            missing = [u for u in p['enable'] if self.installed is not None and u not in self.installed]
            libs = missing_libs(p)
            active = all(u in enabled for u in p['enable']) and not (enabled & SWITCHED - set(p['enable']))
            row = W.box(False, 6, margin_top=6)
            if libs:
                row.append(W.button('Install & apply', lambda p=p, l=libs, m=missing: self._install_libs(p, l, m), 'pill-btn',
                                    'suggested-action'))
                row.append(W.chip(f'needs {", ".join(x[2] for x in libs)}', 'peach'))
            elif missing:
                row.append(W.button('Install & apply', lambda p=p, m=missing: self._install_then(p, m), 'pill-btn', 'suggested-action'))
                row.append(W.chip(f'needs {len(missing)} extension{"s" if len(missing) > 1 else ""}', 'peach'))
            else:
                row.append(W.button('Apply', lambda p=p: self._apply_preset(p), 'pill-btn', 'suggested-action'))
                if active:
                    row.append(W.chip('ACTIVE', 'mint'))
            inner.append(row)
            card.append(inner)
            flow.append(card)
        c.append(flow)
        c.append(W.label('Applying a preset only switches the dock / panel / menu extensions; your other extensions '
                         'stay as they are. Whatever you had is saved as "Before last change" first.', 'faint', wrap=True))

    # actions
    def _backup(self):
        save(snapshot('Before last change'), 'before-last-change.json')

    def _apply_saved(self, snap):
        if snap['_file'] != 'before-last-change.json':
            self._backup()
        restore(snap)
        self.toast(f"Applied {snap.get('name')}")
        GLib.timeout_add(600, lambda: (self.refresh(), False)[1])

    def _apply_preset(self, p):
        self._backup()
        apply_preset(p)
        self.toast(f"{p['name']} layout applied")
        GLib.timeout_add(600, lambda: (self.refresh(), False)[1])

    def _install_libs(self, p, libs, missing):
        """System libraries some layout extensions need (ArcMenu crashes on load without GMenu)."""
        pkgs = [x[2] for x in libs]
        self.toast(f'Installing {", ".join(pkgs)}… (password prompt)')

        def done(rc, out, err):
            if rc != 0:
                self.toast(f'Install failed: {(err or out).strip()[-120:]}')
                return
            self.toast('Installed. GNOME Shell loads it after you log out and back in.')
            if missing:
                self._install_then(p, missing)
            else:
                self._apply_preset(p)
        sh.root_run(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y'] + pkgs, done)

    def _install_then(self, p, missing):
        def next_one(i=0):
            if i >= len(missing):
                self._apply_preset(p)
                return
            install_remote(self, missing[i], lambda ok: ok and next_one(i + 1))
        next_one()

    def _save(self, name):
        name = name.strip()
        if not name:
            return self.toast('Give the layout a name')
        save(snapshot(name))
        self.toast(f'Saved {name}')
        self.refresh()

    def _overwrite(self, snap):
        save(snapshot(snap.get('name', 'Layout')), snap['_file'])
        self.toast(f"Updated {snap.get('name')}")
        self.refresh()

    def _delete(self, snap):
        try:
            os.remove(os.path.join(STORE, snap['_file']))
        except OSError:
            pass
        self.refresh()
