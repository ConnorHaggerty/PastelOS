"""Displays via Mutter's DisplayConfig D-Bus API: resolution, refresh, scale, rotation, primary, on/off.
Changes are applied persistently; GNOME Shell asks to keep or revert them."""
from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs
from .. import widgets as W
from ..widgets import Page

ROT = [(0, 'Normal'), (1, 'Left (90°)'), (2, 'Upside down'), (3, 'Right (270°)')]


class DisplayConfig:
    def __init__(self):
        self.proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, None,
                                                    'org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
                                                    'org.gnome.Mutter.DisplayConfig', None)

    def state(self):
        v = self.proxy.call_sync('GetCurrentState', None, Gio.DBusCallFlags.NONE, 5000, None)
        serial, monitors, logical, props = v.unpack()
        return serial, monitors, logical, props

    def apply(self, serial, logical, layout_mode=None, method=2):
        props = {}
        if layout_mode is not None:
            props['layout-mode'] = GLib.Variant('u', layout_mode)
        arg = GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', (serial, method, logical, props))
        self.proxy.call_sync('ApplyMonitorsConfig', arg, Gio.DBusCallFlags.NONE, 10000, None)


class DisplayPage(Page):
    id = 'display'
    title = 'Displays'
    icon = 'video-display-symbolic'
    color = 'sky'
    category = 'hardware'
    blurb = 'Resolution, refresh rate, scaling, rotation and night light'
    keywords = 'monitor, screen, resolution, refresh rate, Hz, scale, HiDPI, rotate, primary display, night light, blue light, fractional scaling'

    def build(self, c):
        try:
            self.dc = DisplayConfig()
            self._load()
        except Exception as e:
            c.append(W.group('Display settings unavailable', str(e)[:200]))
            self.dc = None
        if self.dc:
            self.mon_group = W.group('Monitors', 'Changes apply right away; GNOME asks you to keep them.',
                                     suffix=W.button(None, lambda: (self._load(), self.refresh()), icon='view-refresh-symbolic'))
            c.append(self.mon_group)
            self._render_monitors()
            bar = W.box(False, 10, halign=Gtk.Align.END)
            bar.append(W.button('Apply', self._apply, 'pill-btn', 'suggested-action'))
            c.append(bar)

        nl = gs.get('org.gnome.settings-daemon.plugins.color')
        g = W.group('Night Light', 'Warmer colours in the evening are easier on the eyes.')
        g.add(W.switch_row(nl, 'night-light-enabled', 'Night Light'))
        g.add(W.scale_row(nl, 'night-light-temperature', 'Colour temperature', 1700, 4700, 100, fmt=lambda v: f'{int(v)} K'))
        g.add(W.switch_row(nl, 'night-light-schedule-automatic', 'Sunset to sunrise'))
        g.add(W.spin_row(nl, 'night-light-schedule-from', 'Manual start (hour)', 0, 23.99, 0.25, 2))
        g.add(W.spin_row(nl, 'night-light-schedule-to', 'Manual end (hour)', 0, 23.99, 0.25, 2))
        c.append(g)

        g = W.group('Scaling')
        mutter = gs.get('org.gnome.mutter')
        if gs.has_key(mutter, 'experimental-features'):
            row = Adw.SwitchRow(title='Fractional scaling', subtitle='Allow 125%, 150%, 175%… (more memory and battery)',
                                active='scale-monitor-framebuffer' in mutter.get_strv('experimental-features'))

            def toggle(r, *_):
                f = [x for x in mutter.get_strv('experimental-features') if x != 'scale-monitor-framebuffer']
                if r.get_active():
                    f.append('scale-monitor-framebuffer')
                mutter.set_strv('experimental-features', f)
            row.connect('notify::active', toggle)
            g.add(row)
        g.add(W.scale_row('org.gnome.desktop.interface', 'text-scaling-factor', 'Text size', 0.75, 2.0, 0.05,
                          marks=[1.0, 1.25, 1.5], fmt=lambda v: f'{v:.2f}×'))
        c.append(g)

    def _load(self):
        self.serial, self.monitors, self.logical, self.props = self.dc.state()
        self.layout_mode = self.props.get('layout-mode', 1)
        # editable model: one entry per physical monitor
        self.model = []
        for (conn, vendor, product, serialno), modes, mprops in self.monitors:
            lm = next((l for l in self.logical if any(m[0] == conn for m in l[5])), None)
            cur = next((m for m in modes if m[6].get('is-current')), None) or next((m for m in modes if m[6].get('is-preferred')), modes[0])
            self.model.append({
                'conn': conn, 'name': mprops.get('display-name', f'{vendor} {product}'), 'builtin': mprops.get('is-builtin', False),
                'modes': modes, 'mode': cur, 'enabled': lm is not None,
                'x': lm[0] if lm else 0, 'y': lm[1] if lm else 0, 'scale': lm[2] if lm else cur[4],
                'transform': lm[3] if lm else 0, 'primary': lm[4] if lm else False,
            })

    def _render_monitors(self):
        g = self.mon_group
        for m in self.model:
            exp = Adw.ExpanderRow(title=GLib.markup_escape_text(m['name']),
                                  subtitle=f"{m['conn']} · {m['mode'][1]}×{m['mode'][2]} @ {m['mode'][3]:.0f} Hz · {round(m['scale'] * 100)}%" if m['enabled'] else f"{m['conn']} · off")
            exp.add_prefix(W.icon_chip('video-display-symbolic', 'sky' if m['enabled'] else 'lavender'))
            en = Gtk.Switch(active=m['enabled'], valign=Gtk.Align.CENTER, sensitive=len(self.model) > 1)
            en.connect('notify::active', lambda s, *_, m=m: m.update(enabled=s.get_active()))
            exp.add_suffix(en)
            exp.set_expanded(m['enabled'] and len(self.model) == 1)

            sizes = []
            for md in m['modes']:
                if (md[1], md[2]) not in sizes:
                    sizes.append((md[1], md[2]))
            res = Adw.ComboRow(title='Resolution', model=Gtk.StringList.new([f'{w} × {h}' for w, h in sizes]))
            res.set_selected(sizes.index((m['mode'][1], m['mode'][2])))
            rate = Adw.ComboRow(title='Refresh rate')
            scale = Adw.ComboRow(title='Scale')

            def fill_rates(*_, m=m, res=res, rate=rate, scale=scale, sizes=sizes):
                w, h = sizes[res.get_selected()]
                opts = sorted([md for md in m['modes'] if (md[1], md[2]) == (w, h)], key=lambda md: -md[3])
                rate._opts = opts
                rate.set_model(Gtk.StringList.new([f'{md[3]:.2f} Hz' + (' (preferred)' if md[6].get('is-preferred') else '') for md in opts]))
                pick = next((i for i, md in enumerate(opts) if md[0] == m['mode'][0]), 0)
                rate.set_selected(pick)
            def pick_rate(*_, m=m, rate=rate, scale=scale):
                opts = getattr(rate, '_opts', [])
                i = rate.get_selected()
                if i < len(opts):
                    m['mode'] = opts[i]
                    sc = list(opts[i][5]) or [1.0]
                    scale._opts = sc
                    scale.set_model(Gtk.StringList.new([f'{round(s * 100)}%' for s in sc]))
                    scale.set_selected(min(range(len(sc)), key=lambda k: abs(sc[k] - m['scale'])))
            def pick_scale(*_, m=m, scale=scale):
                opts = getattr(scale, '_opts', [])
                if scale.get_selected() < len(opts):
                    m['scale'] = opts[scale.get_selected()]
            res.connect('notify::selected', fill_rates)
            rate.connect('notify::selected', pick_rate)
            scale.connect('notify::selected', pick_scale)
            fill_rates()
            pick_rate()
            exp.add_row(res)
            exp.add_row(rate)
            exp.add_row(scale)
            rot = Adw.ComboRow(title='Rotation', model=Gtk.StringList.new([r[1] for r in ROT]))
            rot.set_selected(m['transform'] if m['transform'] < 4 else 0)
            rot.connect('notify::selected', lambda r, *_, m=m: m.update(transform=r.get_selected()))
            exp.add_row(rot)
            prim = Adw.SwitchRow(title='Primary display', subtitle='Top bar and notifications live here', active=m['primary'])
            prim.connect('notify::active', lambda r, *_, m=m: self._set_primary(m, r.get_active()))
            exp.add_row(prim)
            g.add(exp)

    def _set_primary(self, m, on):
        if on:
            for o in self.model:
                o['primary'] = o is m

    def _apply(self):
        on = [m for m in self.model if m['enabled']]
        if not on:
            self.toast('At least one display must stay on')
            return
        if not any(m['primary'] for m in on):
            on[0]['primary'] = True
        # Re-pack left-to-right in the current order so nothing overlaps or floats.
        x = 0
        logical = []
        for m in sorted(on, key=lambda m: (m['x'], m['y'])):
            w, h = m['mode'][1], m['mode'][2]
            if m['transform'] in (1, 3):
                w, h = h, w
            lw = round(w / m['scale']) if self.layout_mode == 1 else w
            logical.append((x, 0, m['scale'], m['transform'], m['primary'], [(m['conn'], m['mode'][0], {})]))
            x += lw
        try:
            self.dc.apply(self.serial, logical, self.layout_mode)
            self.toast('Applied — confirm in the dialog to keep it')
        except GLib.Error as e:
            self.toast(f'Mutter refused: {e.message[:120]}')
        GLib.timeout_add(1500, lambda: (self._load(), False)[1])
