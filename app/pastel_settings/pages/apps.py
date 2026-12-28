import configparser
import glob
import os

from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

DEFAULTS = [('Web browser', 'x-scheme-handler/https', 'web-browser-symbolic'), ('Mail', 'x-scheme-handler/mailto', 'mail-unread-symbolic'),
            ('Files', 'inode/directory', 'folder-symbolic'), ('Text editor', 'text/plain', 'accessories-text-editor-symbolic'),
            ('Music', 'audio/mpeg', 'audio-x-generic-symbolic'), ('Video', 'video/mp4', 'video-x-generic-symbolic'),
            ('Photos', 'image/png', 'image-x-generic-symbolic'), ('PDF', 'application/pdf', 'x-office-document-symbolic'),
            ('Terminal', 'x-scheme-handler/terminal', 'utilities-terminal-symbolic'), ('Calendar', 'text/calendar', 'x-office-calendar-symbolic')]


class DefaultAppsPage(Page):
    id = 'defaults'
    title = 'Default Apps'
    icon = 'view-app-grid-symbolic'
    color = 'coral'
    category = 'apps'
    blurb = 'Which app opens links, files, music, video and more'
    keywords = 'default apps, browser, mail client, open with, file associations, removable media, autorun'

    def build(self, c):
        g = W.group('Open with')
        for title, mime, icon in DEFAULTS:
            apps = Gio.AppInfo.get_all_for_type(mime)
            if mime == 'x-scheme-handler/https' and not apps:
                apps = Gio.AppInfo.get_all_for_type('x-scheme-handler/http')
            if not apps:
                g.add(W.unavailable_row(title, 'No installed app handles this'))
                continue
            cur = Gio.AppInfo.get_default_for_type(mime, False)
            row = Adw.ComboRow(title=title, model=Gtk.StringList.new([a.get_display_name() for a in apps]))
            row.add_prefix(W.icon_chip(icon, 'coral'))
            if cur:
                row.set_selected(next((i for i, a in enumerate(apps) if a.get_id() == cur.get_id()), 0))

            def changed(r, *_, apps=apps, mime=mime):
                a = apps[r.get_selected()]
                try:
                    a.set_as_default_for_type(mime)
                    if mime == 'x-scheme-handler/https':
                        a.set_as_default_for_type('x-scheme-handler/http')
                        a.set_as_default_for_type('text/html')
                except GLib.Error as e:
                    self.toast(e.message)
            row.connect('notify::selected', changed)
            g.add(row)
        c.append(g)
        g = W.group('Removable media')
        g.add(W.switch_row('org.gnome.desktop.media-handling', 'autorun-never', 'Never prompt or start programs on media insertion'))
        g.add(W.switch_row('org.gnome.desktop.media-handling', 'automount', 'Mount drives automatically'))
        g.add(W.switch_row('org.gnome.desktop.media-handling', 'automount-open', 'Open a window for new drives'))
        c.append(g)


def _read_desktop(path):
    cp = configparser.ConfigParser(interpolation=None, strict=False)
    cp.optionxform = str
    try:
        cp.read(path)
        return dict(cp['Desktop Entry'])
    except (configparser.Error, KeyError, UnicodeDecodeError):
        return {}


class StartupPage(Page):
    id = 'startup'
    title = 'Startup Apps'
    icon = 'system-run-symbolic'
    color = 'mint'
    category = 'apps'
    blurb = 'Programs that start when you log in'
    keywords = 'startup, autostart, login items, launch at login, boot apps'

    USER = os.path.join(GLib.get_user_config_dir(), 'autostart')

    def build(self, c):
        self.g = W.group('At login', 'System entries can be turned off for you without touching the system files.',
                         suffix=W.button('Add app…', self._add, 'pill-btn', 'flat', icon='list-add-symbolic'))
        self.g._rows = []
        c.append(self.g)
        self._render()

    def _entries(self):
        items = {}
        for d in ['/etc/xdg/autostart', self.USER]:
            for p in glob.glob(f'{d}/*.desktop'):
                e = _read_desktop(p)
                if not e:
                    continue
                name = os.path.basename(p)
                prev = items.get(name, {})
                items[name] = {**prev, **e, '_path': p, '_user': d == self.USER, '_system': prev.get('_system') or d != self.USER}
        return items

    def _render(self):
        for r in self.g._rows:
            self.g.remove(r)
        self.g._rows = []
        for fname, e in sorted(self._entries().items(), key=lambda kv: kv[1].get('Name', kv[0]).lower()):
            if e.get('NoDisplay') == 'true' and not e['_user']:
                continue
            only = e.get('OnlyShowIn', '')
            if only and 'GNOME' not in only:
                continue
            enabled = e.get('Hidden', 'false') != 'true' and e.get('X-GNOME-Autostart-enabled', 'true') != 'false'
            row = Adw.ActionRow(title=GLib.markup_escape_text(e.get('Name', fname)),
                                subtitle=GLib.markup_escape_text((e.get('Comment') or e.get('Exec', ''))[:120] + (' · system' if e['_system'] else '')))
            icon = e.get('Icon', 'application-x-executable')
            img = Gtk.Image.new_from_icon_name(icon) if not icon.startswith('/') else Gtk.Image.new_from_file(icon)
            img.set_pixel_size(28)
            row.add_prefix(img)
            sw = Gtk.Switch(active=enabled, valign=Gtk.Align.CENTER)
            sw.connect('state-set', lambda s, on, f=fname, e=e: self._toggle(f, e, on) or False)
            if e['_user'] and not e['_system']:
                row.add_suffix(W.button(None, lambda p=e['_path']: (os.remove(p), self._render()), icon='user-trash-symbolic', tooltip='Remove'))
            row.add_suffix(sw)
            self.g.add(row)
            self.g._rows.append(row)

    def _toggle(self, fname, e, on):
        os.makedirs(self.USER, exist_ok=True)
        dst = os.path.join(self.USER, fname)
        if not e['_user']:
            with open(e['_path']) as src, open(dst, 'w') as out:
                out.write(src.read())
        lines = [l for l in open(dst).read().splitlines() if not l.startswith(('Hidden=', 'X-GNOME-Autostart-enabled='))]
        idx = next((i for i, l in enumerate(lines) if l.strip() == '[Desktop Entry]'), 0)
        lines.insert(idx + 1, f'X-GNOME-Autostart-enabled={"true" if on else "false"}')
        lines.insert(idx + 1, f'Hidden={"false" if on else "true"}')
        with open(dst, 'w') as out:
            out.write('\n'.join(lines) + '\n')
        self.toast(f'{e.get("Name", fname)} will {"" if on else "not "}start at login')

    def _add(self):
        dlg = Adw.Dialog(title='Add a startup app', content_width=460, content_height=560)
        tv = Adw.ToolbarView()
        tv.add_top_bar(Adw.HeaderBar())
        col = W.box(True, 8, margin_start=12, margin_end=12, margin_bottom=12)
        search = Gtk.SearchEntry(placeholder_text='Search apps…')
        col.append(search)
        lb = Gtk.ListBox(css_classes=['boxed-list'])
        for a in sorted(Gio.AppInfo.get_all(), key=lambda a: a.get_display_name().lower()):
            if not a.should_show() or not isinstance(a, Gio.DesktopAppInfo):
                continue
            r = Adw.ActionRow(title=GLib.markup_escape_text(a.get_display_name()), activatable=True)
            if a.get_icon():
                img = Gtk.Image.new_from_gicon(a.get_icon())
                img.set_pixel_size(28)
                r.add_prefix(img)
            r.app = a
            r.connect('activated', lambda r: self._add_app(r.app, dlg))
            lb.append(r)
        lb.set_filter_func(lambda r: search.get_text().lower() in r.get_title().lower())
        search.connect('search-changed', lambda *_: lb.invalidate_filter())
        sc = Gtk.ScrolledWindow(vexpand=True)
        sc.set_child(lb)
        col.append(sc)
        tv.set_content(col)
        dlg.set_child(tv)
        dlg.present(self.app.window)

    def _add_app(self, app, dlg):
        os.makedirs(self.USER, exist_ok=True)
        src = app.get_filename()
        dst = os.path.join(self.USER, os.path.basename(src))
        with open(src) as s, open(dst, 'w') as d:
            d.write(s.read())
        dlg.close()
        self._render()
        self.toast(f'{app.get_display_name()} will start at login')


class NotificationsPage(Page):
    id = 'notifications'
    title = 'Notifications'
    icon = 'preferences-system-notifications-symbolic'
    color = 'lavender'
    category = 'apps'
    blurb = 'Do Not Disturb, the lock screen, and per-app rules'
    keywords = 'notifications, do not disturb, DND, banners, alerts, focus, app notifications, sounds'

    def build(self, c):
        n = gs.get('org.gnome.desktop.notifications')
        g = W.group('General')
        g.add(W.switch_row(n, 'show-banners', 'Do Not Disturb', 'Hide pop-up banners (they still collect in the drop)', invert=True))
        g.add(W.switch_row(n, 'show-in-lock-screen', 'Show on the lock screen'))
        c.append(g)
        g = W.group('Apps')
        schema = 'org.gnome.desktop.notifications.application'
        if not n or not gs.schema(schema):
            c.append(g)
            return
        names = {}
        for a in Gio.AppInfo.get_all():
            aid = (a.get_id() or '').removesuffix('.desktop')
            names[aid.lower().replace('.', '-')] = (a.get_display_name(), a.get_icon())
        for child in sorted(n.get_strv('application-children')):
            s = Gio.Settings.new_with_path(schema, f'/org/gnome/desktop/notifications/application/{child}/')
            app_id = s.get_string('application-id').removesuffix('.desktop')
            disp, icon = names.get(child, (app_id or child, None))
            exp = Adw.ExpanderRow(title=GLib.markup_escape_text(disp), show_enable_switch=True)
            s.bind('enable', exp, 'enable-expansion', Gio.SettingsBindFlags.DEFAULT)
            if icon:
                img = Gtk.Image.new_from_gicon(icon)
                img.set_pixel_size(28)
                exp.add_prefix(img)
            for key, title in [('show-banners', 'Pop-up banners'), ('enable-sound-alerts', 'Sounds'), ('show-in-lock-screen', 'On lock screen'), ('details-in-lock-screen', 'Show details on lock screen')]:
                exp.add_row(W.switch_row(s, key, title))
            g.add(exp)
        c.append(g)


class AllAppsPage(Page):
    id = 'allapps'
    title = 'Installed Apps'
    icon = 'view-app-grid-symbolic'
    color = 'sky'
    category = 'apps'
    blurb = 'Every app on this PC: launch, see details, uninstall'
    keywords = 'programs and features, installed apps, uninstall, remove app, flatpak, applications list'

    def build(self, c):
        search = Gtk.SearchEntry(placeholder_text='Find an app…')
        c.append(search)
        lb = Gtk.ListBox(css_classes=['boxed-list'], selection_mode=Gtk.SelectionMode.NONE)
        apps = [a for a in Gio.AppInfo.get_all() if a.should_show()]
        for a in sorted(apps, key=lambda a: a.get_display_name().lower()):
            fn = a.get_filename() if isinstance(a, Gio.DesktopAppInfo) else ''
            flat = '/flatpak/' in (fn or '')
            r = Adw.ActionRow(title=GLib.markup_escape_text(a.get_display_name()),
                              subtitle=GLib.markup_escape_text(('Flatpak · ' if flat else '') + (a.get_description() or a.get_executable() or '')[:110]))
            if a.get_icon():
                img = Gtk.Image.new_from_gicon(a.get_icon())
                img.set_pixel_size(32)
                r.add_prefix(img)
            r.add_suffix(W.button(None, lambda a=a: a.launch([], None), icon='media-playback-start-symbolic', tooltip='Open'))
            if flat:
                fid = os.path.basename(fn).removesuffix('.desktop')
                r.add_suffix(W.button(None, lambda fid=fid: self._uninstall(['flatpak', 'uninstall', '-y', fid], fid), icon='user-trash-symbolic', tooltip='Uninstall'))
            r.app = a
            lb.append(r)
        lb.set_filter_func(lambda r: search.get_text().lower() in r.get_title().lower())
        search.connect('search-changed', lambda *_: lb.invalidate_filter())
        c.append(W.label(f'{len(apps)} apps', 'faint'))
        c.append(lb)

    def _uninstall(self, cmd, name):
        dlg = Adw.AlertDialog(heading=f'Uninstall {name}?', body='The app and its data in the Flatpak sandbox are removed.')
        dlg.add_response('cancel', 'Cancel')
        dlg.add_response('go', 'Uninstall')
        dlg.set_response_appearance('go', Adw.ResponseAppearance.DESTRUCTIVE)
        dlg.connect('response', lambda d, r: r == 'go' and sh.run(cmd, lambda rc, o, e: self.toast('Uninstalled' if rc == 0 else e.strip()[:100]), timeout=300))
        dlg.present(self.app.window)
