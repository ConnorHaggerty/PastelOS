import locale as pylocale

from gi.repository import Adw, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

IFACE = 'org.gnome.desktop.interface'


def timedate():
    _, out, _ = sh.run_sync(['timedatectl', 'show'])
    return dict(l.split('=', 1) for l in out.splitlines() if '=' in l)


class DateTimePage(Page):
    id = 'datetime'
    title = 'Date & Time'
    icon = 'preferences-system-time-symbolic'
    color = 'lemon'
    category = 'clock'
    blurb = 'Time zone, network time and how the clock looks'
    keywords = 'time, date, clock, timezone, NTP, network time, 24 hour, seconds, weekday, week numbers'

    def hero_extra(self):
        self.clock_lbl = W.label('', 'title-xl')
        self._tick()
        GLib.timeout_add_seconds(1, self._tick)
        return self.clock_lbl

    def _tick(self):
        self.clock_lbl.set_text(GLib.DateTime.new_now_local().format('%H:%M:%S'))
        return True

    def build(self, c):
        td = timedate()
        g = W.group('Time')
        ntp = Adw.SwitchRow(title='Set time automatically', subtitle='Sync with network time servers', active=td.get('NTP') == 'yes')
        ntp.connect('notify::active', lambda r, *_: sh.run(['timedatectl', 'set-ntp', 'true' if r.get_active() else 'false'],
                                                           lambda rc, o, e: self.toast('Saved' if rc == 0 else e.strip()[:100])))
        g.add(ntp)
        g.add(W.entry_row('Set manually (YYYY-MM-DD HH:MM:SS, NTP must be off)', GLib.DateTime.new_now_local().format('%Y-%m-%d %H:%M:%S'),
                          lambda t: sh.run(['timedatectl', 'set-time', t], lambda rc, o, e: self.toast('Time set' if rc == 0 else e.strip()[:100]))))
        _, zones, _ = sh.run_sync(['timedatectl', 'list-timezones'])
        zl = zones.split()
        tz = Adw.ComboRow(title='Time zone', model=Gtk.StringList.new(zl), enable_search=True)
        tz.set_expression(Gtk.PropertyExpression.new(Gtk.StringObject, None, 'string'))
        if td.get('Timezone') in zl:
            tz.set_selected(zl.index(td['Timezone']))
        tz.connect('notify::selected', lambda r, *_: r.get_selected() < len(zl) and zl[r.get_selected()] != timedate().get('Timezone') and
                   sh.run(['timedatectl', 'set-timezone', zl[r.get_selected()]], lambda rc, o, e: self.toast('Time zone changed' if rc == 0 else e.strip()[:100])))
        g.add(tz)
        dt = gs.get('org.gnome.desktop.datetime')
        if gs.has_key(dt, 'automatic-timezone'):
            g.add(W.switch_row(dt, 'automatic-timezone', 'Automatic time zone', 'Uses location services'))
        g.add(W.info_row('RTC in local time', td.get('LocalRTC', 'no')))
        c.append(g)
        g = W.group('Clock in the top bar')
        g.add(W.combo_row(IFACE, 'clock-format', 'Format', [('24h', '24-hour'), ('12h', 'AM / PM')]))
        g.add(W.switch_row(IFACE, 'clock-show-weekday', 'Weekday'))
        g.add(W.switch_row(IFACE, 'clock-show-date', 'Date'))
        g.add(W.switch_row(IFACE, 'clock-show-seconds', 'Seconds'))
        g.add(W.switch_row('org.gnome.desktop.calendar', 'show-weekdate', 'Week numbers in calendars'))
        c.append(g)


class RegionPage(Page):
    id = 'region'
    title = 'Region & Language'
    icon = 'preferences-desktop-locale-symbolic'
    color = 'peach'
    category = 'clock'
    blurb = 'System language, and formats for dates, numbers and money'
    keywords = 'language, locale, region, formats, currency, units, date format, translation'

    def build(self, c):
        _, out, _ = sh.run_sync(['locale', '-a'])
        locs = sorted({l for l in out.split() if '.utf8' in l.lower() or l in ('C', 'POSIX')})
        _, st, _ = sh.run_sync(['localectl', 'status'])
        sys_lang = next((l.split('LANG=')[1].strip() for l in st.splitlines() if 'LANG=' in l), '')
        g = W.group('Language', 'The system language applies after you log out.')
        lang = Adw.ComboRow(title='System language', model=Gtk.StringList.new(locs), enable_search=True)
        lang.set_expression(Gtk.PropertyExpression.new(Gtk.StringObject, None, 'string'))
        norm = lambda s: s.lower().replace('utf-8', 'utf8')
        idx = next((i for i, l in enumerate(locs) if norm(l) == norm(sys_lang)), Gtk.INVALID_LIST_POSITION)
        lang.set_selected(idx)
        lang.connect('notify::selected', lambda r, *_: r.get_selected() < len(locs) and sh.run(['localectl', 'set-locale', f'LANG={locs[r.get_selected()]}'],
                                                                                                 lambda rc, o, e: self.toast('Language set — log out to apply' if rc == 0 else e.strip()[:100])))
        g.add(lang)
        c.append(g)
        g = W.group('Formats', 'Dates, times, numbers and currency.')
        g.add(W.combo_row('org.gnome.system.locale', 'region', 'Formats', [('', 'Same as language')] + [(l, l) for l in locs]))
        sample = GLib.DateTime.new_now_local()
        g.add(W.info_row('Preview', f"{sample.format('%x')} · {sample.format('%X')} · {pylocale.format_string('%.2f', 1234567.89, grouping=True)}"))
        c.append(g)
        g = W.group('Keyboard layout at login')
        g.add(W.info_row('Console / login keymap', next((l.split(':', 1)[1].strip() for l in st.splitlines() if 'Keymap' in l), '–')))
        g.add(W.action_row('Typing layouts', 'Hardware & Sound → Keyboard', 'input-keyboard-symbolic', 'peach', chevron=True,
                           activatable_cb=lambda: self.app.window.open_page('keyboard')))
        c.append(g)
