from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

PWR = 'org.gnome.settings-daemon.plugins.power'
PROFILES = [('power-saver', 'Power Saver', 'Quieter, cooler, longer battery', 'mint'),
            ('balanced', 'Balanced', 'Everyday speed and efficiency', 'sky'),
            ('performance', 'Performance', 'Maximum speed, more heat and noise', 'coral')]


class PowerPage(Page):
    id = 'power'
    title = 'Power'
    icon = 'battery-symbolic'
    color = 'mint'
    category = 'system'
    blurb = 'Power mode, battery, screen blank and automatic suspend'
    keywords = 'power profile, performance mode, battery, suspend, sleep, screen blank, idle, power button, lid'

    def build(self, c):
        if sh.have('powerprofilesctl'):
            rc, cur, _ = sh.run_sync(['powerprofilesctl', 'get'])
            cur = cur.strip()
            _, avail, _ = sh.run_sync(['powerprofilesctl', 'list'])
            row = W.box(False, 12, homogeneous=True)
            first = None
            for pid, name, desc, color in PROFILES:
                if pid not in avail:
                    continue
                tb = Gtk.ToggleButton(css_classes=['tile', f'tile-{color}', 'flat'], active=pid == cur)
                if first:
                    tb.set_group(first)
                first = first or tb
                tb.set_child(W.box(True, 4, W.label(name, 'tile-title'), W.label(desc, 'tile-sub', wrap=True)))
                tb.connect('toggled', lambda b, p=pid: b.get_active() and sh.run(['powerprofilesctl', 'set', p], lambda rc, o, e, p=p: self.toast(f'Power mode: {p}' if rc == 0 else e.strip()[:100])))
                row.append(tb)
            g = W.group('Power mode')
            g.add(row)
            c.append(g)

        self._battery(c)

        g = W.group('Saving')
        g.add(W.combo_row('org.gnome.desktop.session', 'idle-delay', 'Blank screen after',
                          [(60, '1 minute'), (120, '2 minutes'), (300, '5 minutes'), (600, '10 minutes'), (900, '15 minutes'), (1800, '30 minutes'), (0, 'Never')]))
        g.add(W.switch_row(PWR, 'idle-dim', 'Dim screen when idle'))
        g.add(W.switch_row(PWR, 'ambient-enabled', 'Automatic brightness'))
        c.append(g)

        g = W.group('Automatic suspend')
        types = [('nothing', 'Never'), ('suspend', 'Suspend'), ('hibernate', 'Hibernate'), ('logout', 'Log out')]
        g.add(W.combo_row(PWR, 'sleep-inactive-ac-type', 'When plugged in', types))
        g.add(W.spin_row(PWR, 'sleep-inactive-ac-timeout', 'After (minutes, plugged in)', 1, 600, 1, scale=60))
        g.add(W.combo_row(PWR, 'sleep-inactive-battery-type', 'On battery', types))
        g.add(W.spin_row(PWR, 'sleep-inactive-battery-timeout', 'After (minutes, on battery)', 1, 600, 1, scale=60))
        g.add(W.combo_row(PWR, 'power-button-action', 'Power button', [('nothing', 'Do nothing'), ('suspend', 'Suspend'), ('hibernate', 'Hibernate'), ('interactive', 'Ask')]))
        c.append(g)

    def _battery(self, c):
        _, out, _ = sh.run_sync(['upower', '-e'])
        bats = [l for l in out.split() if 'battery_' in l or 'BAT' in l]
        g = W.group('Battery')
        if not bats:
            g.add(W.action_row('No battery', 'This machine runs on mains power.', 'battery-full-charged-symbolic', 'mint'))
        for b in bats:
            _, info, _ = sh.run_sync(['upower', '-i', b])
            d = {}
            for line in info.splitlines():
                if ':' in line:
                    k, v = line.split(':', 1)
                    d[k.strip()] = v.strip()
            pct = d.get('percentage', '?')
            row = W.action_row(d.get('model', 'Battery'), f"{pct} · {d.get('state', '')} · health {d.get('capacity', '?')}", 'battery-symbolic', 'mint')
            lb = Gtk.LevelBar(min_value=0, max_value=100, value=float(pct.rstrip('%') or 0) if pct.rstrip('%').replace('.', '').isdigit() else 0,
                              valign=Gtk.Align.CENTER, width_request=160)
            row.add_suffix(lb)
            g.add(row)
        g.add(W.switch_row('org.gnome.desktop.interface', 'show-battery-percentage', 'Show percentage in the top bar'))
        c.append(g)
