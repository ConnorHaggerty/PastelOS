import grp
import os
import pwd

from gi.repository import Adw, Gio, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page


def accounts_user(name):
    try:
        mgr = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SYSTEM, 0, None, 'org.freedesktop.Accounts', '/org/freedesktop/Accounts',
                                             'org.freedesktop.Accounts', None)
        path = mgr.call_sync('FindUserByName', GLib.Variant('(s)', (name,)), 0, 3000, None).unpack()[0]
        return Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SYSTEM, 0, None, 'org.freedesktop.Accounts', path,
                                              'org.freedesktop.Accounts.User', None)
    except GLib.Error:
        return None


class UsersPage(Page):
    id = 'users'
    title = 'Users'
    icon = 'system-users-symbolic'
    color = 'rose'
    category = 'accounts'
    blurb = 'Your account, picture, password and the other people on this PC'
    keywords = 'user, account, password, avatar, profile picture, real name, administrator, sudo, groups, login'

    def build(self, c):
        me = pwd.getpwuid(os.getuid())
        self.u = accounts_user(me.pw_name)
        icon = self.u.get_cached_property('IconFile').unpack() if self.u and self.u.get_cached_property('IconFile') else ''
        real = (self.u.get_cached_property('RealName').unpack() if self.u else '') or me.pw_gecos.split(',')[0] or me.pw_name
        groups = sorted({g.gr_name for g in grp.getgrall() if me.pw_name in g.gr_mem} | {grp.getgrgid(me.pw_gid).gr_name})
        admin = any(g in groups for g in ('sudo', 'wheel', 'admin'))

        top = W.box(False, 18, css_classes=['pcard'])
        av = Adw.Avatar(size=88, text=real, show_initials=True)
        if icon and os.path.exists(icon):
            try:
                from gi.repository import Gdk
                av.set_custom_image(Gdk.Texture.new_from_filename(icon))
            except GLib.Error:
                pass
        avb = Gtk.Button(css_classes=['flat', 'circular'], tooltip_text='Change picture')
        avb.set_child(av)
        avb.connect('clicked', lambda *_: self._pick_avatar())
        top.append(avb)
        col = W.box(True, 4, valign=Gtk.Align.CENTER, hexpand=True)
        col.append(W.label(real, 'title-l'))
        col.append(W.label(f'{me.pw_name} · {me.pw_dir} · {me.pw_shell}', 'muted'))
        chips = W.box(False, 6)
        chips.append(W.chip('Administrator' if admin else 'Standard user', 'rose' if admin else 'sky'))
        chips.append(W.chip(f'uid {me.pw_uid}', 'lavender'))
        col.append(chips)
        top.append(col)
        c.append(top)

        g = W.group('Your account')
        g.add(W.entry_row('Full name', real, self._set_name))
        g.add(W.action_row('Password', 'Change it in a terminal (asks for the current one)', 'dialog-password-symbolic', 'rose',
                           suffix=W.button('Change…', self._passwd, 'pill-btn')))
        if self.u and self.u.get_cached_property('AutomaticLogin') is not None:
            al = Adw.SwitchRow(title='Automatic login', subtitle='Skip the login screen at boot', active=self.u.get_cached_property('AutomaticLogin').unpack())
            al.connect('notify::active', lambda r, *_: self._call('SetAutomaticLogin', GLib.Variant('(b)', (r.get_active(),))))
            g.add(al)
        c.append(g)

        g = W.group('Groups', 'Membership grants access: sudo = admin, docker, dialout = serial ports…')
        flow = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, max_children_per_line=10, column_spacing=6, row_spacing=6)
        for gname in groups:
            flow.append(W.chip(gname, 'rose' if gname in ('sudo', 'wheel') else 'lavender'))
        g.add(flow)
        c.append(g)

        g = W.group('People on this PC')
        for p in sorted(pwd.getpwall(), key=lambda p: p.pw_uid):
            if 1000 <= p.pw_uid < 60000 and not p.pw_shell.endswith(('nologin', 'false')):
                g.add(W.action_row(p.pw_gecos.split(',')[0] or p.pw_name, f'{p.pw_name} · uid {p.pw_uid}', 'avatar-default-symbolic', 'rose' if p.pw_uid == me.pw_uid else 'sky'))
        g.add(W.action_row('Add a person', 'Opens GNOME Users (needs admin)', 'list-add-symbolic', 'mint',
                           suffix=W.button('Open', lambda: sh.run(['gnome-control-center', 'users']), 'pill-btn', 'flat')))
        c.append(g)

    def _call(self, method, args):
        if not self.u:
            self.toast('AccountsService is not available')
            return
        try:
            self.u.call_sync(method, args, Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION, 30000, None)
            self.toast('Saved')
        except GLib.Error as e:
            self.toast(e.message.split(':')[-1].strip()[:100])

    def _set_name(self, name):
        self._call('SetRealName', GLib.Variant('(s)', (name.strip(),)))

    def _pick_avatar(self):
        fd = Gtk.FileDialog(title='Choose a picture')

        def done(d, r):
            try:
                path = d.open_finish(r).get_path()
            except GLib.Error:
                return
            self._call('SetIconFile', GLib.Variant('(s)', (path,)))
            self.refresh()
        fd.open(self.app.window, None, done)

    def _passwd(self):
        term = next((t for t in ('kgx', 'gnome-terminal', 'ptyxis', 'x-terminal-emulator') if sh.have(t)), None)
        if not term:
            self.toast('No terminal found')
            return
        sh.run([term, '--', 'passwd'] if term == 'gnome-terminal' else [term, '-e', 'passwd'])
