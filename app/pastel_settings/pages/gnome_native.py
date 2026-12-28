"""Native replacements for the GNOME Settings panels Pastel Settings didn't cover yet:
Search, Sharing, Multitasking, Wellbeing and Online Accounts. Same keys/daemons GNOME Settings uses,
so the two apps always agree."""
import configparser
import glob
import os
import shutil

from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page


def _app_info(desktop_id):
    """Gio.DesktopAppInfo or None (PyGObject raises instead of returning NULL)."""
    try:
        return Gio.DesktopAppInfo.new(desktop_id)
    except TypeError:
        return None

IFACE = 'org.gnome.desktop.interface'
MUTTER = 'org.gnome.mutter'
WM = 'org.gnome.desktop.wm.preferences'
SEARCH = 'org.gnome.desktop.search-providers'
MINER = 'org.freedesktop.Tracker3.Miner.Files'


def _gnome_panel(page, panel):
    try:
        Gio.Subprocess.new(['gnome-control-center', panel], Gio.SubprocessFlags.NONE)
    except GLib.Error as e:
        page.toast(e.message[:100])


def search_providers():
    """[(desktop_id, name, gicon, default_disabled)] for every installed shell search provider."""
    out, seen = [], set()
    dirs = [os.path.join(d, 'gnome-shell', 'search-providers') for d in [GLib.get_user_data_dir()] + GLib.get_system_data_dirs()]
    for d in dirs:
        for f in sorted(glob.glob(os.path.join(d, '*.ini'))):
            cp = configparser.ConfigParser(interpolation=None)
            try:
                cp.read(f)
                sec = cp['Shell Search Provider']
            except (configparser.Error, KeyError):
                continue
            did = sec.get('DesktopId', '')
            info = _app_info(did) if did else None
            if not info or did in seen:
                continue
            seen.add(did)
            out.append((did, info.get_display_name(), info.get_icon(), sec.get('DefaultDisabled', 'false').lower() == 'true'))
    return out


def provider_enabled(s, did, default_disabled):
    return did in s.get_strv('enabled') if default_disabled else did not in s.get_strv('disabled')


def set_provider_enabled(s, did, default_disabled, on):
    key = 'enabled' if default_disabled else 'disabled'
    want_in = on if default_disabled else not on
    cur = [x for x in s.get_strv(key) if x != did]
    s.set_strv(key, cur + [did] if want_in else cur)


def _icon_row(title, subtitle, gicon):
    r = Adw.ActionRow(title=GLib.markup_escape_text(title))
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(subtitle))
    if gicon:
        img = Gtk.Image.new_from_gicon(gicon)
        img.set_pixel_size(32)
        r.add_prefix(img)
    return r


# ── Search ─────────────────────────────────────────────────────────────────────
class SearchPage(Page):
    id = 'search'
    title = 'Search'
    icon = 'system-search-symbolic'
    color = 'sky'
    category = 'apps'
    blurb = 'What the overview search shows, in which order, and which folders get indexed'
    keywords = 'search, overview search, search providers, results order, file indexing, localsearch, tracker, indexed folders'

    def build(self, c):
        s = gs.get(SEARCH)
        if not s:
            c.append(W.group('Search settings are not available'))
            return
        self.s = s
        g = W.group('Search results')
        g.add(W.switch_row(SEARCH, 'disable-external', 'Show results from apps', invert=True))
        c.append(g)
        self.g_apps = W.group('Apps in search', 'Turn apps on or off; use the arrows to change the order results appear in.')
        c.append(self.g_apps)
        self._rows = []
        self._fill()
        s.connect('changed::disable-external', lambda *_: self.g_apps.set_sensitive(not s.get_boolean('disable-external')))
        self.g_apps.set_sensitive(not s.get_boolean('disable-external'))

        m = gs.get(MINER)
        if m:
            g = W.group('Indexed folders', 'File search (localsearch) watches these folders.')
            self.miner = m
            self.g_idx = g
            self._idx_rows = []
            c.append(g)
            self._fill_idx()
            g2 = W.group()
            g2.add(W.switch_row(MINER, 'index-removable-devices', 'Index USB drives and other removable media'))
            g2.add(W.switch_row(MINER, 'index-on-battery', 'Keep indexing on battery'))
            c.append(g2)

    def _ordered(self):
        provs = search_providers()
        order = self.s.get_strv('sort-order')
        return sorted(provs, key=lambda p: (order.index(p[0]) if p[0] in order else len(order), p[1].lower()))

    def _fill(self):
        for r in self._rows:
            self.g_apps.remove(r)
        self._rows = []
        provs = self._ordered()
        for i, (did, name, gicon, dd) in enumerate(provs):
            r = _icon_row(name, None, gicon)
            for icon, delta, ok in (('go-up-symbolic', -1, i > 0), ('go-down-symbolic', 1, i < len(provs) - 1)):
                b = Gtk.Button(icon_name=icon, valign=Gtk.Align.CENTER, css_classes=['flat', 'circular'], sensitive=ok)
                b.connect('clicked', lambda *_, i=i, d=delta: self._move(i, d))
                r.add_suffix(b)
            sw = Gtk.Switch(valign=Gtk.Align.CENTER, active=provider_enabled(self.s, did, dd))
            sw.connect('notify::active', lambda w, _p, did=did, dd=dd: set_provider_enabled(self.s, did, dd, w.get_active()))
            r.add_suffix(sw)
            self.g_apps.add(r)
            self._rows.append(r)

    def _move(self, i, delta):
        ids = [p[0] for p in self._ordered()]
        j = i + delta
        ids[i], ids[j] = ids[j], ids[i]
        self.s.set_strv('sort-order', ids)
        self._fill()

    def _fill_idx(self):
        for r in self._idx_rows:
            self.g_idx.remove(r)
        self._idx_rows = []
        xdg = {'&DESKTOP': GLib.UserDirectory.DIRECTORY_DESKTOP, '&DOCUMENTS': GLib.UserDirectory.DIRECTORY_DOCUMENTS,
               '&DOWNLOAD': GLib.UserDirectory.DIRECTORY_DOWNLOAD, '&MUSIC': GLib.UserDirectory.DIRECTORY_MUSIC,
               '&PICTURES': GLib.UserDirectory.DIRECTORY_PICTURES, '&VIDEOS': GLib.UserDirectory.DIRECTORY_VIDEOS}

        def show(v):
            if v == '$HOME':
                return 'Home folder (top level only)'
            p = GLib.get_user_special_dir(xdg[v]) if v in xdg else v
            return (p or v).replace(GLib.get_home_dir(), '~')
        for key, sub in (('index-recursive-directories', 'Including subfolders'), ('index-single-directories', 'Top level only')):
            for v in self.miner.get_strv(key):
                r = W.action_row(show(v), sub if v != '$HOME' else None, icon='folder-symbolic', color='sky')
                b = Gtk.Button(icon_name='list-remove-symbolic', valign=Gtk.Align.CENTER, css_classes=['flat', 'circular'],
                               tooltip_text='Stop indexing')
                b.connect('clicked', lambda *_, k=key, v=v: (self.miner.set_strv(k, [x for x in self.miner.get_strv(k) if x != v]),
                                                            self._fill_idx()))
                r.add_suffix(b)
                self.g_idx.add(r)
                self._idx_rows.append(r)
        add = W.action_row('Add a folder…', icon='list-add-symbolic', color='mint', activatable_cb=self._add_folder)
        self.g_idx.add(add)
        self._idx_rows.append(add)

    def _add_folder(self):
        fd = Gtk.FileDialog(title='Index a folder')

        def done(d, res):
            try:
                f = d.select_folder_finish(res)
            except GLib.Error:
                return
            k = 'index-recursive-directories'
            if f and f.get_path() and f.get_path() not in self.miner.get_strv(k):
                self.miner.set_strv(k, self.miner.get_strv(k) + [f.get_path()])
                self._fill_idx()
        fd.select_folder(self.app.window, None, done)


# ── Multitasking ───────────────────────────────────────────────────────────────
class MultitaskingPage(Page):
    id = 'multitasking'
    title = 'Multitasking'
    icon = 'view-grid-symbolic'
    color = 'mint'
    category = 'personal'
    blurb = 'Hot corner, screen edges, workspaces and app switching'
    keywords = 'multitasking, hot corner, active screen edges, snap, workspaces, virtual desktops, dynamic workspaces, ' \
               'number of workspaces, multiple monitors, alt tab, app switching, current workspace'

    def build(self, c):
        g = W.group('General')
        g.add(W.switch_row(IFACE, 'enable-hot-corners', 'Hot corner', 'Touch the top-left corner to open the overview'))
        g.add(W.switch_row(MUTTER, 'edge-tiling', 'Active screen edges', 'Drag windows to the screen edges to resize them'))
        c.append(g)
        g = W.group('Workspaces')
        dyn = gs.get(MUTTER)
        g.add(W.switch_row(MUTTER, 'dynamic-workspaces', 'Add and remove workspaces automatically'))
        spin = W.spin_row(WM, 'num-workspaces', 'Number of workspaces', 1, 36)
        g.add(spin)
        if dyn:
            spin.set_sensitive(not dyn.get_boolean('dynamic-workspaces'))
            dyn.connect('changed::dynamic-workspaces', lambda s, k: spin.set_sensitive(not s.get_boolean(k)))
        c.append(g)
        g = W.group('Multi-monitor')
        g.add(W.switch_row(MUTTER, 'workspaces-only-on-primary', 'Workspaces on the main display only',
                           'Other displays stay put when you switch'))
        c.append(g)
        g = W.group('App switching')
        g.add(W.switch_row('org.gnome.shell.app-switcher', 'current-workspace-only', 'Alt+Tab shows only apps on this workspace'))
        g.add(W.switch_row('org.gnome.shell.window-switcher', 'current-workspace-only', 'Alt+` shows only windows on this workspace'))
        c.append(g)


# ── Wellbeing ──────────────────────────────────────────────────────────────────
class WellbeingPage(Page):
    id = 'wellbeing'
    title = 'Wellbeing'
    icon = 'face-smile-symbolic'
    color = 'mint'
    category = 'accounts'
    blurb = 'Daily screen time limit and break reminders'
    keywords = 'wellbeing, screen time, daily limit, break reminders, eyesight, movement, grayscale, digital wellbeing'

    def build(self, c):
        st = gs.get('org.gnome.desktop.screen-time-limits')
        br = gs.get('org.gnome.desktop.break-reminders')
        if not st and not br:
            c.append(W.group('Wellbeing needs GNOME 48 or newer'))
            return
        if st:
            g = W.group('Screen time')
            g.add(W.switch_row(st, 'daily-limit-enabled', 'Daily limit'))
            g.add(W.spin_row(st, 'daily-limit-seconds', 'Limit (hours)', 0.5, 16, step=0.5, digits=1, scale=3600))
            g.add(W.switch_row(st, 'grayscale', 'Grey out the screen when the limit is reached'))
            g.add(W.switch_row(st, 'history-enabled', 'Keep screen time history'))
            c.append(g)
        if br:
            for kind, title, sub in (('eyesight', 'Eyesight breaks', 'Look away from the screen'),
                                     ('movement', 'Movement breaks', 'Get up and move around')):
                s = gs.get(f'org.gnome.desktop.break-reminders.{kind}')
                g = W.group(title, sub)
                row = Adw.SwitchRow(title='Remind me', active=kind in br.get_strv('selected-breaks'))
                row.connect('notify::active', lambda r, _p, k=kind: br.set_strv(
                    'selected-breaks', [x for x in br.get_strv('selected-breaks') if x != k] + ([k] if r.get_active() else [])))
                g.add(row)
                if s:
                    g.add(W.spin_row(s, 'interval-seconds', 'Every (minutes)', 5, 240, step=5, scale=60))
                    g.add(W.spin_row(s, 'duration-seconds', 'Break length (seconds)', 10, 1800, step=10))
                    g.add(W.switch_row(s, 'fade-screen', 'Fade the screen during the break'))
                    g.add(W.switch_row(s, 'play-sound', 'Play a sound'))
                c.append(g)


# ── Sharing ────────────────────────────────────────────────────────────────────
GRD_DIR = os.path.join(GLib.get_user_data_dir(), 'gnome-remote-desktop')


def _user_unit_active(unit):
    rc, out, _ = sh.run_sync(['systemctl', '--user', 'is-active', unit])
    return out.strip() == 'active'


def _user_unit_exists(unit):
    rc, out, _ = sh.run_sync(['systemctl', '--user', 'cat', unit])
    return rc == 0


class SharingPage(Page):
    id = 'sharing'
    title = 'Sharing'
    icon = 'folder-publicshare-symbolic'
    color = 'mint'
    category = 'network'
    blurb = 'Remote desktop, media sharing and file sharing'
    keywords = 'sharing, remote desktop, rdp, screen sharing, media sharing, dlna, upnp, rygel, file sharing, webdav, public folder'

    def build(self, c):
        g = W.group('This computer', suffix=W.button('Rename…', lambda: self.app.window.open_page('domain'), 'pill-btn'))
        g.add(W.info_row('Name on the network', GLib.get_host_name(), copy=True))
        c.append(g)
        self._remote(c)
        self._service(c, 'Media sharing', 'Share music, photos and videos with TVs and players on this network (DLNA/UPnP).',
                      'rygel.service', 'rygel')
        self._service(c, 'File sharing', 'Share your Public folder over the network (WebDAV).',
                      'gnome-user-share-webdav.service', 'gnome-user-share',
                      extra=lambda g: g.add(W.combo_row('org.gnome.desktop.file-sharing', 'require-password', 'Require a password',
                                                        [('never', 'Never'), ('on_write', 'Only for changes'), ('always', 'Always')])))

    # Remote desktop via gnome-remote-desktop, the same way GNOME Settings sets it up.
    def _remote(self, c):
        g = W.group('Remote desktop', 'Let other computers connect to this desktop over RDP '
                                      '(Windows Remote Desktop, GNOME Connections, Remmina).')
        c.append(g)
        if not shutil.which('grdctl'):
            g.add(W.unavailable_row('Remote desktop', 'gnome-remote-desktop is not installed'))
            return
        rdp = gs.get('org.gnome.desktop.remote-desktop.rdp')
        on = bool(rdp and rdp.get_boolean('enable')) and _user_unit_active('gnome-remote-desktop.service')
        self.rd_switch = Adw.SwitchRow(title='Remote desktop', active=on)
        self.rd_switch.connect('notify::active', lambda r, _p: self._set_remote(r.get_active()))
        g.add(self.rd_switch)
        if rdp:
            g.add(W.switch_row(rdp, 'view-only', 'Remote control', 'Allow the other side to use the mouse and keyboard', invert=True))
            g.add(W.info_row('Connect to', f'{GLib.get_host_name()}:{rdp.get_value("port").unpack()}', copy=True))
        g.add(W.action_row('Sign-in details…', 'The username and password other computers use', icon='dialog-password-symbolic',
                           color='lavender', chevron=True, activatable_cb=self._credentials))

    def _ensure_cert(self, then):
        rdp = gs.get('org.gnome.desktop.remote-desktop.rdp')
        if rdp and rdp.get_string('tls-cert') and os.path.exists(rdp.get_string('tls-cert')):
            return then()
        os.makedirs(GRD_DIR, exist_ok=True)
        key, crt = os.path.join(GRD_DIR, 'rdp-tls.key'), os.path.join(GRD_DIR, 'rdp-tls.crt')

        def made(rc, out, err):
            if rc != 0:
                self.toast(f'Could not create a certificate: {err.strip()[:100]}')
                return
            sh.run(['grdctl', 'rdp', 'set-tls-key', key], lambda *_: sh.run(['grdctl', 'rdp', 'set-tls-cert', crt], lambda *_: then()))
        sh.run(['openssl', 'req', '-x509', '-newkey', 'rsa:4096', '-nodes', '-days', '3650', '-sha256',
                '-subj', f'/CN={GLib.get_host_name()}', '-keyout', key, '-out', crt], made, timeout=60)

    def _set_remote(self, on):
        if on:
            def start():
                sh.run(['grdctl', 'rdp', 'enable'], lambda *_: sh.run(
                    ['systemctl', '--user', 'enable', '--now', 'gnome-remote-desktop.service'],
                    lambda rc, o, e: self.toast('Remote desktop is on — set sign-in details if you have not yet'
                                                if rc == 0 else (e or o).strip()[:120])))
            self._ensure_cert(start)
        else:
            sh.run(['grdctl', 'rdp', 'disable'], lambda *_: sh.run(
                ['systemctl', '--user', 'disable', '--now', 'gnome-remote-desktop.service'],
                lambda rc, o, e: self.toast('Remote desktop is off' if rc == 0 else (e or o).strip()[:120])))

    def _credentials(self):
        d = Adw.AlertDialog(heading='Remote desktop sign-in', body='Used only by computers connecting to this one.')
        box = W.box(True, 8)
        user = Gtk.Entry(placeholder_text='Username', text=GLib.get_user_name())
        pw = Gtk.PasswordEntry(placeholder_text='Password', show_peek_icon=True)
        box.append(user)
        box.append(pw)
        d.set_extra_child(box)
        d.add_response('cancel', 'Cancel')
        d.add_response('save', 'Save')
        d.set_response_appearance('save', Adw.ResponseAppearance.SUGGESTED)

        def resp(_d, r):
            if r == 'save' and user.get_text().strip() and pw.get_text():
                sh.run(['grdctl', 'rdp', 'set-credentials', user.get_text().strip(), pw.get_text()],
                       lambda rc, o, e: self.toast('Sign-in details saved' if rc == 0 else (e or o).strip()[:120]))
        d.connect('response', resp)
        d.present(self.app.window)

    def _service(self, c, title, desc, unit, pkg, extra=None):
        g = W.group(title, desc)
        c.append(g)
        if not _user_unit_exists(unit):
            r = W.action_row(f'{title} is not installed', icon='list-add-symbolic', color='mint')
            r.add_suffix(W.button('Install…', lambda: self._install(pkg, title)))
            g.add(r)
            return
        row = Adw.SwitchRow(title=title, active=_user_unit_active(unit))

        def flip(r, _p):
            verb = 'enable' if r.get_active() else 'disable'
            sh.run(['systemctl', '--user', verb, '--now', unit],
                   lambda rc, o, e: self.toast(f'{title} {"on" if r.get_active() else "off"}' if rc == 0 else (e or o).strip()[:120]))
        row.connect('notify::active', flip)
        g.add(row)
        if extra:
            extra(g)

    def _install(self, pkg, what):
        self.toast(f'Installing {what}…')
        sh.root_run(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', pkg],
                    lambda rc, o, e: (self.toast(f'{what} installed' if rc == 0 else f'Install failed: {(e or o).strip()[-120:]}'),
                                      self.refresh() if rc == 0 else None))


# ── Online Accounts ────────────────────────────────────────────────────────────
FEATURES = [('mail-disabled', 'Mail'), ('calendar-disabled', 'Calendar'), ('contacts-disabled', 'Contacts'),
            ('files-disabled', 'Files'), ('photos-disabled', 'Photos'), ('documents-disabled', 'Documents'),
            ('chat-disabled', 'Chat'), ('maps-disabled', 'Maps'), ('music-disabled', 'Music'), ('printers-disabled', 'Printers'),
            ('todo-disabled', 'To-do')]


class OnlineAccountsPage(Page):
    id = 'online-accounts'
    title = 'Online Accounts'
    icon = 'goa-panel-symbolic'
    color = 'sky'
    category = 'accounts'
    blurb = 'Google, Microsoft, Nextcloud and other accounts used by Files, Calendar and Mail'
    keywords = 'online accounts, google, microsoft, outlook, exchange, nextcloud, owncloud, imap, caldav, goa, sign in'

    def hero_extra(self):
        return W.button('Add an account…', lambda: _gnome_panel(self, 'online-accounts'), 'pill-btn', 'suggested-action',
                        icon='list-add-symbolic')

    def build(self, c):
        try:
            import gi
            gi.require_version('Goa', '1.0')
            from gi.repository import Goa
            client = Goa.Client.new_sync(None)
        except (ImportError, ValueError, GLib.Error) as e:
            c.append(W.group('Online accounts are not available', str(e)[:120]))
            return
        objs = [o for o in client.get_accounts() if o.get_account()]
        if not objs:
            g = W.group()
            g.add(W.action_row('No accounts yet', 'Adding one signs in through your browser in GNOME Settings.',
                               icon='goa-panel-symbolic', color='sky'))
            c.append(g)
            return
        for o in sorted(objs, key=lambda o: o.get_account().props.provider_name):
            a = o.get_account()
            exp = Adw.ExpanderRow(title=GLib.markup_escape_text(a.props.provider_name),
                                  subtitle=GLib.markup_escape_text(a.props.presentation_identity or a.props.identity or ''))
            try:
                img = Gtk.Image.new_from_gicon(Gio.Icon.new_for_string(a.props.provider_icon))
                img.set_pixel_size(28)
                exp.add_prefix(img)
            except (GLib.Error, TypeError):
                pass
            if a.props.attention_needed:
                exp.add_suffix(W.chip('Sign in again', 'coral'))
            for prop, label in FEATURES:
                iface = prop.split('-')[0]
                getter = {'mail': o.get_mail, 'calendar': o.get_calendar, 'contacts': o.get_contacts, 'files': o.get_files,
                          'photos': o.get_photos, 'documents': o.get_documents, 'chat': o.get_chat, 'maps': o.get_maps,
                          'music': o.get_music, 'printers': o.get_printers, 'todo': o.get_todo}.get(iface)
                # only offer what this provider supports (the interface exists, or it's switched off right now)
                if not (getter and getter()) and not a.get_property(prop):
                    continue
                r = Adw.SwitchRow(title=label, active=not a.get_property(prop))
                r.connect('notify::active', lambda row, _p, a=a, prop=prop: a.set_property(prop, not row.get_active()))
                exp.add_row(r)
            rm = W.action_row('Remove account', icon='user-trash-symbolic', color='coral',
                              activatable_cb=lambda a=a: self._remove(a))
            exp.add_row(rm)
            g = W.group()
            g.add(exp)
            c.append(g)

    def _remove(self, a):
        d = Adw.AlertDialog(heading=f'Remove {a.props.provider_name}?',
                            body=f'{a.props.presentation_identity} will be signed out of Files, Calendar, Mail and Contacts.')
        d.add_response('cancel', 'Cancel')
        d.add_response('rm', 'Remove')
        d.set_response_appearance('rm', Adw.ResponseAppearance.DESTRUCTIVE)

        def resp(_d, r):
            if r != 'rm':
                return

            def done(acc, res):
                try:
                    acc.call_remove_finish(res)
                    self.toast('Account removed')
                except GLib.Error as e:
                    self.toast(e.message[:120])
                self.refresh()
            a.call_remove(None, done)
        d.connect('response', resp)
        d.present(self.app.window)
