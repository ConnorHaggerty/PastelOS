"""Mouse & touchpad, keyboard (layouts, repeat, Caps Lock, compose) and custom shortcuts."""
import os
import re

from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

MOUSE = 'org.gnome.desktop.peripherals.mouse'
TOUCH = 'org.gnome.desktop.peripherals.touchpad'
KB = 'org.gnome.desktop.peripherals.keyboard'


class MousePage(Page):
    id = 'mouse'
    title = 'Mouse & Touchpad'
    icon = 'input-mouse-symbolic'
    color = 'lavender'
    category = 'hardware'
    blurb = 'Pointer speed, scrolling, buttons and gestures'
    keywords = 'mouse, touchpad, trackpad, pointer speed, acceleration, natural scrolling, tap to click, left handed, double click, middle click'

    def build(self, c):
        g = W.group('Mouse')
        g.add(W.scale_row(MOUSE, 'speed', 'Pointer speed', -1, 1, 0.05, marks=[0]))
        g.add(W.combo_row(MOUSE, 'accel-profile', 'Acceleration', [('default', 'Default'), ('flat', 'Flat (raw, for gaming)'), ('adaptive', 'Adaptive')]))
        g.add(W.switch_row(MOUSE, 'natural-scroll', 'Natural scrolling', 'Content follows your finger'))
        g.add(W.switch_row(MOUSE, 'left-handed', 'Left-handed', 'Swap primary and secondary buttons'))
        g.add(W.spin_row(MOUSE, 'double-click', 'Double-click delay (ms)', 100, 1000, 10))
        g.add(W.switch_row('org.gnome.desktop.interface', 'gtk-enable-primary-paste', 'Middle-click paste'))
        g.add(W.switch_row('org.gnome.desktop.interface', 'locate-pointer', 'Locate pointer', 'Press Ctrl to show where the pointer is'))
        c.append(g)
        g = W.group('Touchpad')
        g.add(W.combo_row(TOUCH, 'send-events', 'Touchpad', [('enabled', 'On'), ('disabled', 'Off'), ('disabled-on-external-mouse', 'Off when a mouse is plugged in')]))
        g.add(W.scale_row(TOUCH, 'speed', 'Touchpad speed', -1, 1, 0.05, marks=[0]))
        g.add(W.switch_row(TOUCH, 'tap-to-click', 'Tap to click'))
        g.add(W.switch_row(TOUCH, 'natural-scroll', 'Natural scrolling'))
        g.add(W.switch_row(TOUCH, 'two-finger-scrolling-enabled', 'Two-finger scrolling'))
        g.add(W.switch_row(TOUCH, 'edge-scrolling-enabled', 'Edge scrolling'))
        g.add(W.switch_row(TOUCH, 'disable-while-typing', 'Disable while typing'))
        g.add(W.combo_row(TOUCH, 'click-method', 'Secondary click', [('default', 'Default'), ('fingers', 'Two-finger tap'), ('areas', 'Bottom-right corner'), ('none', 'None')]))
        c.append(g)
        g = W.group('Cursor')
        g.add(W.action_row('Cursor theme and size', 'Personalization → Themes & Cursors', 'input-mouse-symbolic', 'lavender', chevron=True,
                           activatable_cb=lambda: self.app.window.open_page('themes')))
        c.append(g)


def xkb_layouts():
    out = []
    try:
        txt = open('/usr/share/X11/xkb/rules/evdev.lst').read()
    except OSError:
        return out
    sec = None
    for line in txt.splitlines():
        if line.startswith('!'):
            sec = line[1:].strip()
            continue
        m = re.match(r'\s+(\S+)\s+(.*)', line)
        if not m:
            continue
        if sec == 'layout':
            out.append((m.group(1), m.group(2)))
        elif sec == 'variant':
            name, rest = m.group(1), m.group(2)
            base, desc = rest.split(':', 1) if ':' in rest else (rest, '')
            out.append((f'{base.strip()}+{name}', desc.strip()))
    return sorted(out, key=lambda x: x[1])


CAPS = [('', 'Default (Caps Lock)'), ('caps:escape', 'Escape'), ('caps:ctrl_modifier', 'Ctrl'), ('caps:backspace', 'Backspace'),
        ('caps:super', 'Super'), ('caps:none', 'Disabled'), ('ctrl:swapcaps', 'Swap with left Ctrl')]
COMPOSE = [('', 'None'), ('compose:ralt', 'Right Alt'), ('compose:rctrl', 'Right Ctrl'), ('compose:menu', 'Menu key'),
           ('compose:caps', 'Caps Lock'), ('compose:prsc', 'Print Screen')]


class KeyboardPage(Page):
    id = 'keyboard'
    title = 'Keyboard'
    icon = 'input-keyboard-symbolic'
    color = 'peach'
    category = 'hardware'
    blurb = 'Layouts, repeat rate, special keys and custom shortcuts'
    keywords = 'keyboard, layout, language input, repeat rate, delay, caps lock, compose key, shortcuts, hotkeys, keybindings, super key'

    def build(self, c):
        self.src = gs.get('org.gnome.desktop.input-sources')
        self.layouts = xkb_layouts()
        self.lg = W.group('Input sources', 'The first one is the default. Switch with Super+Space.',
                          suffix=W.button('Add…', self._add_layout, 'pill-btn', 'flat', icon='list-add-symbolic'))
        self.lg._rows = []
        c.append(self.lg)
        self._render_sources()

        g = W.group('Typing')
        g.add(W.switch_row(KB, 'repeat', 'Key repeat'))
        g.add(W.spin_row(KB, 'delay', 'Repeat delay (ms)', 100, 2000, 10))
        g.add(W.spin_row(KB, 'repeat-interval', 'Repeat interval (ms)', 5, 200, 1, subtitle='Lower is faster'))
        g.add(W.switch_row('org.gnome.desktop.interface', 'cursor-blink', 'Blinking text cursor'))
        c.append(g)

        g = W.group('Special keys')
        g.add(self._xkb_combo('Caps Lock acts as', CAPS, ('caps:', 'ctrl:swapcaps')))
        g.add(self._xkb_combo('Compose key', COMPOSE, ('compose:',)))
        g.add(W.combo_row('org.gnome.mutter', 'overlay-key', 'Overview key', [('Super_L', 'Left Super'), ('Super_R', 'Right Super'), ('', 'None')]))
        c.append(g)

        self.sg = W.group('Custom shortcuts', 'Run any command from a key combination.',
                          suffix=W.button('Add…', self._add_shortcut, 'pill-btn', 'flat', icon='list-add-symbolic'))
        self.sg._rows = []
        c.append(self.sg)
        self._render_shortcuts()

        wm = gs.get('org.gnome.desktop.wm.keybindings')
        g = W.group('Common shortcuts', 'Type a new accelerator like <Super>q and press Enter.')
        for key, title in [('close', 'Close window'), ('toggle-maximized', 'Maximize'), ('minimize', 'Minimize'),
                           ('switch-applications', 'Switch apps'), ('switch-windows', 'Switch windows'),
                           ('switch-to-workspace-left', 'Workspace left'), ('switch-to-workspace-right', 'Workspace right'),
                           ('move-to-workspace-left', 'Move window left'), ('move-to-workspace-right', 'Move window right'),
                           ('show-desktop', 'Show desktop')]:
            if gs.has_key(wm, key):
                g.add(W.entry_row(title, ' '.join(wm.get_strv(key)), lambda t, k=key: wm.set_strv(k, t.split())))
        c.append(g)

    # ── input sources ──
    def _render_sources(self):
        for r in self.lg._rows:
            self.lg.remove(r)
        self.lg._rows = []
        if not self.src:
            return
        names = dict(self.layouts)
        srcs = self.src.get_value('sources').unpack()
        for i, (kind, ident) in enumerate(srcs):
            row = W.action_row(names.get(ident, ident), f'{kind} · {ident}' + (' · default' if i == 0 else ''), 'input-keyboard-symbolic', 'peach' if i == 0 else 'lavender')
            if i > 0:
                row.add_suffix(W.button(None, lambda i=i: self._move(i, -1), icon='go-up-symbolic', tooltip='Move up'))
            if len(srcs) > 1:
                row.add_suffix(W.button(None, lambda i=i: self._remove(i), icon='user-trash-symbolic', tooltip='Remove'))
            self.lg.add(row)
            self.lg._rows.append(row)

    def _write(self, srcs):
        self.src.set_value('sources', GLib.Variant('a(ss)', srcs))
        self._render_sources()

    def _move(self, i, d):
        s = self.src.get_value('sources').unpack()
        s[i], s[i + d] = s[i + d], s[i]
        self._write(s)

    def _remove(self, i):
        s = self.src.get_value('sources').unpack()
        del s[i]
        self._write(s)

    def _add_layout(self):
        dlg = Adw.Dialog(title='Add input source', content_width=460, content_height=560)
        tv = Adw.ToolbarView()
        tv.add_top_bar(Adw.HeaderBar())
        col = W.box(True, 8, margin_start=12, margin_end=12, margin_bottom=12)
        search = Gtk.SearchEntry(placeholder_text='Search layouts…')
        col.append(search)
        lb = Gtk.ListBox(css_classes=['boxed-list'])
        for ident, desc in self.layouts:
            r = Adw.ActionRow(title=GLib.markup_escape_text(desc), subtitle=ident, activatable=True)
            r.ident = ident
            r.connect('activated', lambda r: (self._write(self.src.get_value('sources').unpack() + [('xkb', r.ident)]), dlg.close()))
            lb.append(r)
        lb.set_filter_func(lambda r: search.get_text().lower() in (r.get_title() + r.get_subtitle()).lower())
        search.connect('search-changed', lambda *_: lb.invalidate_filter())
        sc = Gtk.ScrolledWindow(vexpand=True)
        sc.set_child(lb)
        col.append(sc)
        tv.set_content(col)
        dlg.set_child(tv)
        dlg.present(self.app.window)

    def _xkb_combo(self, title, opts, prefixes):
        r = Adw.ComboRow(title=title, model=Gtk.StringList.new([o[1] for o in opts]))
        if not self.src:
            r.set_sensitive(False)
            return r
        cur = [o for o in self.src.get_strv('xkb-options')]
        sel = next((i for i, o in enumerate(opts) if o[0] and o[0] in cur), 0)
        r.set_selected(sel)

        def changed(*_):
            keep = [o for o in self.src.get_strv('xkb-options') if not o.startswith(prefixes)]
            v = opts[r.get_selected()][0]
            self.src.set_strv('xkb-options', keep + ([v] if v else []))
        r.connect('notify::selected', changed)
        return r

    # ── custom shortcuts ──
    MK = 'org.gnome.settings-daemon.plugins.media-keys'
    CK = 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding'
    BASE = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/'

    def _render_shortcuts(self):
        for r in self.sg._rows:
            self.sg.remove(r)
        self.sg._rows = []
        mk = gs.get(self.MK)
        if not mk or not gs.schema(self.CK):
            return
        for path in mk.get_strv('custom-keybindings'):
            s = Gio.Settings.new_with_path(self.CK, path)
            row = W.action_row(s.get_string('name') or 'Unnamed', f"{s.get_string('binding') or 'no key'}  →  {s.get_string('command')}",
                               'preferences-desktop-keyboard-shortcuts-symbolic', 'peach')
            row.add_suffix(W.button(None, lambda p=path: self._del_shortcut(p), icon='user-trash-symbolic', tooltip='Remove'))
            self.sg.add(row)
            self.sg._rows.append(row)
        if not self.sg._rows:
            r = W.action_row('No custom shortcuts', 'Example: <Super>Return → kgx')
            self.sg.add(r)
            self.sg._rows.append(r)

    def _add_shortcut(self):
        dlg = Adw.AlertDialog(heading='New shortcut', body='Accelerators look like <Super>t or <Ctrl><Alt>Delete.')
        box = W.box(True, 8)
        name, cmd, key = Gtk.Entry(placeholder_text='Name'), Gtk.Entry(placeholder_text='Command (e.g. pastel-settings)'), Gtk.Entry(placeholder_text='<Super>t')
        for e in (name, cmd, key):
            box.append(e)
        dlg.set_extra_child(box)
        dlg.add_response('cancel', 'Cancel')
        dlg.add_response('add', 'Add')
        dlg.set_response_appearance('add', Adw.ResponseAppearance.SUGGESTED)

        def resp(d, r):
            if r != 'add' or not cmd.get_text().strip():
                return
            mk = gs.get(self.MK)
            paths = mk.get_strv('custom-keybindings')
            n = 0
            while f'{self.BASE}custom{n}/' in paths:
                n += 1
            path = f'{self.BASE}custom{n}/'
            s = Gio.Settings.new_with_path(self.CK, path)
            s.set_string('name', name.get_text().strip() or cmd.get_text().strip())
            s.set_string('command', cmd.get_text().strip())
            s.set_string('binding', key.get_text().strip())
            mk.set_strv('custom-keybindings', paths + [path])
            self._render_shortcuts()
        dlg.connect('response', resp)
        dlg.present(self.app.window)

    def _del_shortcut(self, path):
        mk = gs.get(self.MK)
        s = Gio.Settings.new_with_path(self.CK, path)
        for k in ('name', 'command', 'binding'):
            s.reset(k)
        mk.set_strv('custom-keybindings', [p for p in mk.get_strv('custom-keybindings') if p != path])
        self._render_shortcuts()
