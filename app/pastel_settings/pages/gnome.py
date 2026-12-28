"""GNOME sections: the GNOME Tweaks options (natively) and Extensions
(installed + a store backed by extensions.gnome.org)."""
import json
import shutil
import urllib.parse
import urllib.request

from gi.repository import Adw, Gio, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page

WM = 'org.gnome.desktop.wm.preferences'
MUTTER = 'org.gnome.mutter'
IFACE = 'org.gnome.desktop.interface'


def _launch(args, page):
    try:
        Gio.Subprocess.new(args, Gio.SubprocessFlags.NONE)
    except GLib.Error as e:
        page.toast(e.message[:100])


# ── Tweaks ──────────────────────────────────────────────────────────────────────
BUTTONS = [('appmenu:minimize,maximize,close', 'Right · all three'),
           ('appmenu:close', 'Right · close only'),
           ('appmenu:minimize,close', 'Right · minimize, close'),
           ('close,minimize,maximize:appmenu', 'Left · all three (Mac)'),
           ('close:appmenu', 'Left · close only')]
TITLE_ACTIONS = [('toggle-maximize', 'Maximize'), ('toggle-maximize-vertically', 'Maximize vertically'),
                 ('toggle-maximize-horizontally', 'Maximize horizontally'), ('minimize', 'Minimize'),
                 ('lower', 'Send to back'), ('menu', 'Window menu'), ('none', 'Nothing')]


class _TweaksBase(Page):
    category = 'tweaks'

    def hero_extra(self):
        if shutil.which('gnome-tweaks'):
            return W.button('Open GNOME Tweaks', lambda: _launch(['gnome-tweaks'], self), icon='applications-system-symbolic')
        return None


class WindowTweaksPage(_TweaksBase):
    id = 'tweaks-windows'
    title = 'Windows & Titlebars'
    icon = 'focus-windows-symbolic'
    color = 'lavender'
    blurb = 'Titlebar buttons and clicks, focus, placement and snapping'
    keywords = 'titlebar buttons, minimize, maximize, close buttons, button layout, focus follows mouse, sloppy focus, ' \
               'center new windows, attach modal dialogs, edge tiling, snap, super drag, resize with right click, tweaks'

    def build(self, c):
        g = W.group('Titlebar')
        g.add(W.combo_row(WM, 'button-layout', 'Buttons', BUTTONS))
        g.add(W.combo_row(WM, 'action-double-click-titlebar', 'Double-click', TITLE_ACTIONS))
        g.add(W.combo_row(WM, 'action-middle-click-titlebar', 'Middle-click', TITLE_ACTIONS))
        g.add(W.combo_row(WM, 'action-right-click-titlebar', 'Right-click', TITLE_ACTIONS))
        c.append(g)
        g = W.group('Focus')
        g.add(W.combo_row(WM, 'focus-mode', 'Focus a window by', [('click', 'Clicking it'), ('sloppy', 'Pointing at it (keeps focus on desktop)'), ('mouse', 'Pointing at it (desktop takes focus)')]))
        g.add(W.switch_row(WM, 'auto-raise', 'Raise windows when focused'))
        g.add(W.switch_row(MUTTER, 'focus-change-on-pointer-rest', 'Wait for the pointer to stop before switching focus'))
        c.append(g)
        g = W.group('Placement & moving')
        g.add(W.switch_row(MUTTER, 'center-new-windows', 'Open new windows in the centre'))
        g.add(W.switch_row(MUTTER, 'attach-modal-dialogs', 'Attach dialogs to their window'))
        g.add(W.switch_row(MUTTER, 'edge-tiling', 'Snap windows to screen edges'))
        g.add(W.combo_row(WM, 'mouse-button-modifier', 'Hold to drag windows anywhere', [('<Super>', 'Super'), ('<Alt>', 'Alt'), ('', 'Off')]))
        g.add(W.switch_row(WM, 'resize-with-right-button', 'Resize with that key + right-drag'))
        c.append(g)


class TopBarTweaksPage(_TweaksBase):
    id = 'tweaks-topbar'
    title = 'Top Bar & Overview'
    icon = 'view-reveal-symbolic'
    color = 'peach'
    blurb = 'Clock details and battery percentage'
    keywords = 'top bar, clock seconds, weekday, date, week numbers, battery percentage, hot corner, activities, ' \
               'alt tab, app switcher, current workspace only, tweaks'

    def build(self, c):
        g = W.group('Clock')
        g.add(W.switch_row(IFACE, 'clock-show-weekday', 'Weekday'))
        g.add(W.switch_row(IFACE, 'clock-show-date', 'Date'))
        g.add(W.switch_row(IFACE, 'clock-show-seconds', 'Seconds'))
        g.add(W.switch_row('org.gnome.desktop.calendar', 'show-weekdate', 'Week numbers in the calendar'))
        c.append(g)
        g = W.group('Top bar', 'Hot corner and app switching are in Personalization → Multitasking.')
        g.add(W.switch_row(IFACE, 'show-battery-percentage', 'Battery percentage'))
        c.append(g)


class GeneralTweaksPage(_TweaksBase):
    id = 'tweaks-general'
    title = 'General'
    icon = 'applications-system-symbolic'
    color = 'sky'
    blurb = 'Animations, over-amplification, scrollbars and other hidden switches'
    keywords = 'animations, over-amplification, volume above 100, overlay scrollbars, suspend, lid, tweaks, hidden settings'

    def build(self, c):
        g = W.group('Everyday')
        g.add(W.switch_row(IFACE, 'enable-animations', 'Animations'))
        g.add(W.switch_row('org.gnome.desktop.sound', 'allow-volume-above-100-percent', 'Over-amplification', 'Let volume go past 100%'))
        g.add(W.switch_row(IFACE, 'overlay-scrolling', 'Overlay scrollbars', 'Thin scrollbars that appear when you scroll'))
        g.add(W.switch_row('org.gnome.desktop.sound', 'event-sounds', 'Event sounds'))
        g.add(W.switch_row('org.gnome.SessionManager', 'logout-prompt', 'Confirm before logging out'))
        c.append(g)
        g = W.group('Power')
        g.add(W.combo_row('org.gnome.settings-daemon.plugins.power', 'power-button-action', 'Power button',
                          [('suspend', 'Suspend'), ('hibernate', 'Hibernate'), ('interactive', 'Ask'), ('nothing', 'Do nothing')]))
        c.append(g)


# ── Extensions ──────────────────────────────────────────────────────────────────
def shell_proxy():
    return Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, None, 'org.gnome.Shell.Extensions',
                                          '/org/gnome/Shell/Extensions', 'org.gnome.Shell.Extensions', None)


def install_remote(page, uuid, done=None):
    """Ask GNOME Shell to download + install from extensions.gnome.org (it shows its own confirm dialog)."""
    try:
        p = shell_proxy()
    except GLib.Error as e:
        return page.toast(e.message[:100])

    def cb(proxy, res):
        try:
            r = proxy.call_finish(res).unpack()[0]
        except GLib.Error as e:
            r = e.message
        page.toast({'successful': 'Installed', 'cancelled': 'Cancelled'}.get(r, str(r)[:100]))
        if done:
            done(r == 'successful')
    p.call('InstallRemoteExtension', GLib.Variant('(s)', (uuid,)), Gio.DBusCallFlags.NONE, -1, None, cb)


class ExtensionStorePage(Page):
    id = 'extension-store'
    title = 'Get Extensions'
    icon = 'system-software-install-symbolic'
    color = 'lavender'
    category = 'shell-ext'
    blurb = 'Search extensions.gnome.org and install with one click'
    keywords = 'get extensions, install extension, browse, extensions.gnome.org, store, download, add-ons, extension manager'

    def build(self, c):
        _, ver, _ = sh.run_sync(['gnome-shell', '--version'])
        self.ver = (ver.split()[-1].split('.')[0] if ver.strip() else '48')
        try:
            self.installed = set(shell_proxy().call_sync('ListExtensions', None, Gio.DBusCallFlags.NONE, 5000, None).unpack()[0])
        except GLib.Error:
            self.installed = set()
        bar = W.box(False, 8)
        self.q = Gtk.SearchEntry(placeholder_text='Search extensions…', hexpand=True)
        self.sort = Gtk.DropDown.new_from_strings(['Most popular', 'Most downloaded', 'Recently updated', 'Name'])
        bar.append(self.q)
        bar.append(self.sort)
        if shutil.which('extension-manager'):
            bar.append(W.button('Extension Manager', lambda: _launch(['extension-manager'], self), icon='application-x-addon-symbolic'))
        c.append(bar)
        c.append(W.label(f'Only extensions that support GNOME {self.ver} are shown. Searching sends your query and shell '
                         'version to extensions.gnome.org.', 'faint', wrap=True))
        self.holder = W.box(True, 0)
        c.append(self.holder)
        self.q.connect('activate', lambda *_: self.search())
        self.q.connect('stop-search', lambda *_: None)
        self.sort.connect('notify::selected', lambda *_: self.search())
        self.search()

    def search(self):
        for k in list(self._kids(self.holder)):
            self.holder.remove(k)
        self.holder.append(W.loading('Asking extensions.gnome.org…', 44))
        sort = ['popularity', 'downloads', 'recent', 'name'][self.sort.get_selected()]
        url = 'https://extensions.gnome.org/extension-query/?' + urllib.parse.urlencode(
            {'search': self.q.get_text().strip(), 'sort': sort, 'shell_version': self.ver, 'n_per_page': 30, 'page': 1})

        def fetch():
            req = urllib.request.Request(url, headers={'User-Agent': 'PastelSettings/1.0'})
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode())
        sh.in_thread(fetch, self._got)

    @staticmethod
    def _kids(w):
        c = w.get_first_child()
        while c:
            yield c
            c = c.get_next_sibling()

    def _got(self, res):
        for k in list(self._kids(self.holder)):
            self.holder.remove(k)
        if isinstance(res, Exception) or not isinstance(res, dict):
            self.holder.append(W.label(f'Could not reach extensions.gnome.org: {res}', 'muted', wrap=True))
            return
        exts = res.get('extensions', [])
        g = W.group(f"{res.get('total', len(exts))} found" if self.q.get_text().strip() else 'Popular right now')
        for e in exts:
            uuid = e.get('uuid', '')
            desc = (e.get('description') or '').split('\n')[0][:140]
            r = Adw.ActionRow(title=GLib.markup_escape_text(e.get('name', uuid)),
                              subtitle=GLib.markup_escape_text(f"{desc}  — by {e.get('creator', '?')}"))
            r.set_subtitle_lines(2)
            r.add_prefix(W.icon_chip('application-x-addon-symbolic', 'mint' if uuid in self.installed else 'lavender'))
            if uuid in self.installed:
                r.add_suffix(W.chip('INSTALLED', 'mint'))
            else:
                b = W.button('Install', None, 'pill-btn', 'suggested-action')
                b.connect('clicked', lambda btn, u=uuid: install_remote(self, u, lambda ok, btn=btn: ok and (btn.set_sensitive(False), btn.set_label('Installed'))))
                r.add_suffix(b)
            link = e.get('link')
            if link:
                r.add_suffix(W.button(None, lambda l=link: Gio.AppInfo.launch_default_for_uri('https://extensions.gnome.org' + l, None),
                                      icon='web-browser-symbolic', tooltip='Open page'))
            g.add(r)
        self.holder.append(g)
