"""Pastel Shell: the bar, border and panels, the dashboard, and the feeds it shows."""
import os
import urllib.parse

from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs
from .. import widgets as W
from ..tokens import PASTEL_NAMES
from ..widgets import Page

UUID = 'pastel-drop@pastel-os'
SCHEMA = 'org.gnome.shell.extensions.pastel-drop'
ACTIVE = 1    # GNOME Shell's ExtensionState

DROP_TABS = [('dashboard', 'Dashboard', 'view-grid-symbolic'), ('media', 'Media', 'audio-x-generic-symbolic'),
             ('performance', 'Performance', 'power-profile-performance-symbolic'), ('weather', 'Weather', 'weather-few-clouds-symbolic'),
             ('calendar', 'Calendar', 'x-office-calendar-symbolic'), ('timer', 'Timer', 'alarm-symbolic'),
             ('reminders', 'Reminders', 'checkbox-checked-symbolic'), ('agents', 'Agents', 'system-run-symbolic')]


class ShellPage(Page):
    """Pages that need the extension's settings; says so when they are missing."""
    category = 'pastel'

    def build(self, c):
        self.s = gs.get(SCHEMA)
        if self.s:
            self.build_settings(c, self.s)
        else:
            c.append(W.group('Pastel Shell is not installed', 'Run scripts/install.sh from the Pastel OS folder, then log out and back in.'))


class PastelShellPage(ShellPage):
    id = 'shell'
    title = 'Bar & Panels'
    icon = 'view-reveal-symbolic'
    color = 'mint'
    blurb = 'Turn Pastel Shell on or off, choose how its panels open and how it looks'
    keywords = 'on and off, launcher and super key, surface and colours, pastel shell, pastel drop, caelestia, top bar, border, hover, window title, app switcher, window wheel, shortcut, quick settings, animations, panel'

    def build_settings(self, c, s):
        g = W.group('Pastel Shell', 'Replaces GNOME’s top bar while it is on. Turning it off puts everything back.')
        self.power = Adw.SwitchRow(title='Use Pastel Shell')
        self._sync_power()
        self.power.connect('notify::active', self._set_power)
        g.add(self.power)
        c.append(g)

        g = W.group('Opening panels')
        g.add(W.switch_row(s, 'super-launcher', 'Super opens the launcher', 'Start typing straight away. Press Super again for the overview'))
        g.add(W.switch_row(s, 'hover-open', 'Open panels on hover', 'Touch the top edge, right edge or bottom right corner. Off: drag from the edge instead'))
        g.add(W.combo_row(s, 'title-flyout', 'Hovering the window title', [('preview', 'Previews the window'), ('switcher', 'Opens the window wheel')],
                          'The wheel shows every open window: point or scroll to choose, click to go there'))
        g.add(W.entry_row('Shortcut to open the dashboard', ' '.join(s.get_strv('toggle-drop')), self._set_shortcut))
        c.append(g)

        g = W.group('Look')
        g.add(W.combo_row(s, 'variant', 'Colours', [('auto', 'Follow Sqsy theme'), ('dark', 'Dark'), ('light', 'Light'), ('river', 'River'), ('ink', 'Ink')]))
        g.add(W.combo_row(s, 'accent', 'Accent', [('auto', 'Follow Sqsy theme'), *((n, n.capitalize()) for n in PASTEL_NAMES)]))
        g.add(W.combo_row(s, 'fallback-opacity', 'Surface without Blur my Shell', [('solid', 'Solid (fully opaque)'), ('tint', 'Tinted (95% opaque)')]))
        g.add(W.switch_row(s, 'screen-frame', 'Border on other monitors', 'The main monitor always has it, together with the bar'))
        c.append(g)

        g = W.group('Motion')
        g.add(W.switch_row(s, 'fluid-quick-settings', 'Fluid Quick Settings', 'Spring motion for the Quick Settings menu'))
        g.add(W.switch_row(s, 'snappy-page-switch', 'Snappy tab switching', 'Quicker dashboard tab changes than Caelestia’s default'))
        c.append(g)

    def _call(self, method):
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        return bus.call_sync('org.gnome.Shell.Extensions', '/org/gnome/Shell/Extensions', 'org.gnome.Shell.Extensions', method,
                             GLib.Variant('(s)', (UUID,)), None, Gio.DBusCallFlags.NONE, 5000, None).unpack()[0]

    def _sync_power(self):
        try:
            info = self._call('GetExtensionInfo')
        except GLib.Error:
            info = {}
        error = info.get('error')
        self.power.set_sensitive(bool(info))
        self.power.set_active(int(info.get('state', 0)) == ACTIVE)
        self.power.set_subtitle(GLib.markup_escape_text(f'Error: {error}') if error else 'Takes effect at once' if info
                                else 'GNOME Shell has not loaded it yet: log out and back in')

    def _set_power(self, row, _p):
        try:
            if not self._call('EnableExtension' if row.get_active() else 'DisableExtension'):
                self.toast('GNOME Shell refused the change')
        except GLib.Error as e:
            self.toast(e.message[:100])

    def _set_shortcut(self, text):
        keys = text.split()
        bad = [k for k in keys if not Gtk.accelerator_parse(k)[1]]
        if bad:
            self.toast(f'“{bad[0]}” is not a shortcut. Try <Super>c')
        else:
            self.s.set_strv('toggle-drop', keys)


class DashboardPage(ShellPage):
    id = 'shell-dashboard'
    title = 'Dashboard'
    icon = 'view-grid-symbolic'
    color = 'sky'
    blurb = 'Which tabs the dashboard has, their order, and the one it opens on'
    keywords = 'tabs and order, opening tab, agents feed, pastel shell, media, performance, timer, reminders, jobs'

    def build_settings(self, c, s):
        g = W.group('Tabs', 'Alt+1…8 jumps straight to one; Ctrl+Tab cycles.')
        self.pg = g
        g._rows = []
        c.append(g)
        self._render()
        g = W.group('Opening')
        g.add(W.combo_row(s, 'default-tab', 'Opens on', [(t[0], t[1]) for t in DROP_TABS], 'The first time after you log in; later it remembers the last tab'))
        c.append(g)
        g = W.group('Agents feed', 'Any script can show progress in the Agents tab by writing JSON.')
        g.add(W.info_row('Folder', os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'jobs'), copy=True))
        g.add(W.info_row('Format', '{"id":"build","title":"Build","agent":"ci","status":"running","progress":0.4,"updated":<unix>}', copy=True))
        c.append(g)

    def _render(self):
        for r in self.pg._rows:
            self.pg.remove(r)
        self.pg._rows = []
        on = self.s.get_strv('tabs')
        order = on + [t[0] for t in DROP_TABS if t[0] not in on]
        meta = {t[0]: t for t in DROP_TABS}
        for i, tid in enumerate(order):
            if tid not in meta:
                continue
            _, name, icon = meta[tid]
            row = Adw.SwitchRow(title=name, active=tid in on)
            row.add_prefix(W.icon_chip(icon, 'mint' if tid in on else 'lavender'))
            if tid in on and on.index(tid) > 0:
                up = W.button(None, lambda tid=tid: self._move(tid, -1), icon='go-up-symbolic', tooltip='Move earlier')
                row.add_suffix(up)
            if tid in on and on.index(tid) < len(on) - 1:
                down = W.button(None, lambda tid=tid: self._move(tid, 1), icon='go-down-symbolic', tooltip='Move later')
                row.add_suffix(down)
            row.connect('notify::active', lambda r, *_, tid=tid: self._toggle(tid, r.get_active()))
            self.pg.add(row)
            self.pg._rows.append(row)

    def _toggle(self, tid, active):
        cur = self.s.get_strv('tabs')
        if active and tid not in cur:
            cur.append(tid)
        elif not active and tid in cur and len(cur) > 1:
            cur.remove(tid)
        self.s.set_strv('tabs', cur)
        GLib.idle_add(lambda: (self._render(), False)[1])

    def _move(self, tid, d):
        cur = self.s.get_strv('tabs')
        i = cur.index(tid)
        j = i + d
        if i < 0 or j < 0 or j >= len(cur):
            return
        cur[i], cur[j] = cur[j], cur[i]
        self.s.set_strv('tabs', cur)
        self._render()


class FeedsPage(ShellPage):
    id = 'shell-feeds'
    title = 'Weather & Calendars'
    icon = 'weather-few-clouds-symbolic'
    color = 'peach'
    blurb = 'The place the weather is for, and extra calendars to show'
    keywords = 'weather, calendar sync, ics feeds, google calendar, ical, temperature, celsius, fahrenheit, pastel shell'

    def build_settings(self, c, s):
        g = W.group('Weather', 'The place is sent to open-meteo.com. Leave it empty and nothing is requested.')
        g.add(W.entry_row('Town or city', s.get_string('weather-location'), lambda t: s.set_string('weather-location', t.strip())))
        g.add(W.combo_row(s, 'weather-units', 'Units', [('celsius', 'Celsius, km/h'), ('fahrenheit', 'Fahrenheit, mph')]))
        c.append(g)
        g = W.group('Calendar sync', 'Extra calendars merged into the dashboard’s Calendar tab, next to GNOME Online Accounts / Evolution events.')
        self.calg = g
        self.cal_rows = []
        g.add(W.switch_row(s, 'calendar-sync-enabled', 'Sync external calendars'))
        g.add(W.info_row('Google Calendar', 'Signed into GNOME Online Accounts it syncs automatically; or paste its secret iCal address: Google Calendar → ⋮ → Settings → your calendar → Integrate calendar → Secret address.'))
        self._render_cal()
        g.add(W.entry_row('Add ICS feed URL', '', lambda t: self._add_cal_url(t)))
        g.add(W.action_row('Local calendar file', None, suffix=W.button('Choose .ics…', lambda: self._choose_ics())))
        g.add(W.combo_row(s, 'calendar-refresh-minutes', 'Refresh feeds', [(5, 'Every 5 minutes'), (15, 'Every 15 minutes'), (30, 'Every 30 minutes'), (60, 'Every hour')]))
        g.add(W.info_row('Feed folder', os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'calendars'), copy=True))
        c.append(g)

    def _render_cal(self):
        for r in self.cal_rows:
            self.calg.remove(r)
        self.cal_rows = []
        for url in self.s.get_strv('calendar-urls'):
            host = urllib.parse.urlparse(url).netloc
            row = W.action_row(host or 'ICS feed', url, suffix=W.button(None, lambda u=url: self._del_cal('calendar-urls', u), icon='user-trash-symbolic', tooltip='Remove feed'))
            self.calg.add(row)
            self.cal_rows.append(row)
        for path in self.s.get_strv('calendar-files'):
            row = W.action_row(os.path.basename(path), path, suffix=W.button(None, lambda p=path: self._del_cal('calendar-files', p), icon='user-trash-symbolic', tooltip='Remove file'))
            self.calg.add(row)
            self.cal_rows.append(row)

    def _del_cal(self, key, value):
        self.s.set_strv(key, [v for v in self.s.get_strv(key) if v != value])
        self._render_cal()

    def _add_cal_url(self, text):
        url = (text or '').strip()
        if url and url not in self.s.get_strv('calendar-urls'):
            self.s.set_strv('calendar-urls', [*self.s.get_strv('calendar-urls'), url])
            self._render_cal()

    def _choose_ics(self):
        fd = Gtk.FileDialog(title='Choose a calendar (.ics) file')
        flt = Gtk.FileFilter()
        flt.add_mime_type('text/calendar')
        flt.set_name('iCalendar')
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(flt)
        fd.set_filters(store)
        fd.open(self.app.window, None, lambda d, r: self._picked_ics(d, r))

    def _picked_ics(self, d, res):
        try:
            f = d.open_finish(res)
        except GLib.Error:
            return
        if f and f.get_path() and f.get_path() not in self.s.get_strv('calendar-files'):
            self.s.set_strv('calendar-files', [*self.s.get_strv('calendar-files'), f.get_path()])
            self._render_cal()
