"""Computer Name & Domain — the Windows "System Properties → Computer Name" tab, done properly.

hostnamectl (systemd-hostnamed, polkit) for names, Samba's smb.conf for the workgroup,
realmd (`realm`) for Active Directory / FreeIPA domain membership.
"""
import json
import os
import re
import shutil

from gi.repository import Adw, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page

SMB = '/etc/samba/smb.conf'
CHASSIS = [('', 'Detect automatically'), ('desktop', 'Desktop'), ('laptop', 'Laptop'), ('convertible', 'Convertible'),
           ('tablet', 'Tablet'), ('server', 'Server'), ('vm', 'Virtual machine'), ('container', 'Container'),
           ('handset', 'Phone'), ('watch', 'Watch'), ('embedded', 'Embedded')]
DEPLOY = [('', 'Not set'), ('development', 'Development'), ('integration', 'Integration'), ('staging', 'Staging'),
          ('production', 'Production')]


def _realm():
    return shutil.which('realm') or ('/usr/sbin/realm' if os.path.exists('/usr/sbin/realm') else None)


def valid_hostname(name):
    return bool(re.fullmatch(r'(?=.{1,63}$)[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?', name))


def read_workgroup(text):
    section = ''
    for line in text.splitlines():
        s = line.strip()
        if s.startswith('['):
            section = s.strip('[]').strip().lower()
        elif section == 'global' and re.match(r'workgroup\s*=', s, re.I):
            return s.split('=', 1)[1].strip()
    return None


def set_workgroup(text, wg):
    """Return smb.conf text with [global] workgroup set (adds the section/key if missing)."""
    lines = text.splitlines()
    section, gstart, done = '', None, False
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith('['):
            section = s.strip('[]').strip().lower()
            if section == 'global':
                gstart = i
        elif section == 'global' and re.match(r'[#;]?\s*workgroup\s*=', s, re.I) and not done:
            lines[i] = f'   workgroup = {wg}'
            done = True
    if not done:
        if gstart is None:
            lines = ['[global]', f'   workgroup = {wg}', ''] + lines
        else:
            lines.insert(gstart + 1, f'   workgroup = {wg}')
    return '\n'.join(lines) + '\n'


class ComputerNamePage(Page):
    id = 'domain'
    title = 'Computer Name & Domain'
    icon = 'computer-symbolic'
    color = 'rose'
    category = 'accounts'
    blurb = 'What this PC is called on the network, its workgroup, and joining a domain'
    keywords = ('computer name, hostname, device name, pretty name, description, workgroup, domain, join domain, '
                'active directory, ad, freeipa, realm, netbios, fqdn, system properties, rename pc')

    def build(self, c):
        rc, out, _ = sh.run_sync(['hostnamectl', '--json=short'])
        try:
            self.h = json.loads(out) if rc == 0 else {}
        except ValueError:
            self.h = {}
        self._names(c)
        self._workgroup(c)
        self._domain(c)

    # ── names ──
    def _names(self, c):
        h = self.h
        static = h.get('StaticHostname') or h.get('Hostname') or GLib.get_host_name()
        g = W.group('Computer name', 'Changes apply immediately; apps that cached the old name may need a restart.')
        g.add(W.entry_row('Computer name', static, on_apply=self._set_static))
        g.add(W.entry_row('Description (shown in sharing and Bluetooth)', h.get('PrettyHostname') or '',
                          on_apply=lambda t: self._hctl(['set-hostname', '--pretty', t], 'Description saved')))
        g.add(W.entry_row('Location (e.g. Office, 2nd floor)', h.get('Location') or '',
                          on_apply=lambda t: self._hctl(['set-location', t], 'Location saved')))
        g.add(self._combo('Kind of device', CHASSIS, h.get('Chassis') or '', 'set-chassis'))
        g.add(self._combo('Deployment', DEPLOY, h.get('Deployment') or '', 'set-deployment'))
        c.append(g)

        g = W.group('Network identity')
        _, fqdn, _ = sh.run_sync(['hostname', '-f'])
        _, dom, _ = sh.run_sync(['hostname', '-d'])
        _, rd, _ = sh.run_sync(['resolvectl', 'domain'])
        search = sorted({d for line in rd.splitlines() for d in line.split(':', 1)[-1].split() if '.' in d})
        g.add(W.info_row('Full computer name', fqdn.strip() or static, copy=True))
        g.add(W.info_row('DNS domain', dom.strip() or 'None'))
        g.add(W.info_row('DNS search domains', ', '.join(search) or 'None'))
        g.add(W.info_row('NetBIOS name', static.upper()[:15]))
        c.append(g)

    def _combo(self, title, options, cur, verb):
        opts = options if any(o[0] == cur for o in options) else options + [(cur, cur)]
        r = Adw.ComboRow(title=title, model=Gtk.StringList.new([o[1] for o in opts]))
        r.set_selected(next(i for i, o in enumerate(opts) if o[0] == cur))
        r.connect('notify::selected', lambda row, _p: self._hctl([verb, opts[row.get_selected()][0]], f'{title} saved'))
        return r

    def _set_static(self, name):
        name = name.strip()
        if not valid_hostname(name):
            self.toast('Use letters, digits and hyphens (max 63, no leading/trailing hyphen)')
            return
        self._hctl(['set-hostname', '--static', name], f'Renamed to {name}', refresh=True)

    def _hctl(self, args, ok, refresh=False):
        def done(rc, out, err):
            self.toast(ok if rc == 0 else (err or out).strip()[:120] or 'Not allowed')
            if rc == 0 and refresh:
                self.refresh()
        sh.run(['hostnamectl'] + args, done, timeout=120)

    # ── workgroup ──
    def _workgroup(self, c):
        g = W.group('Workgroup', 'Used by Windows file and printer sharing (SMB). Windows PCs default to WORKGROUP.')
        if os.path.exists(SMB):
            wg = read_workgroup(sh.read(SMB)) or 'WORKGROUP'
            g.add(W.entry_row('Workgroup', wg, on_apply=self._set_wg))
        else:
            r = W.action_row('Samba is not installed', 'Install it to share folders with Windows PCs and set a workgroup.',
                             icon='folder-remote-symbolic', color='rose')
            r.add_suffix(W.button('Install Samba…', lambda: self._install(['samba'], 'Samba')))
            g.add(r)
        c.append(g)

    def _set_wg(self, wg):
        wg = wg.strip().upper()
        if not re.fullmatch(r'[A-Z0-9_.-]{1,15}', wg):
            self.toast('Workgroup: up to 15 letters, digits, - _ .')
            return
        text = set_workgroup(sh.read(SMB), wg)
        sh.root_write(SMB, text, lambda ok, err: self.toast(f'Workgroup set to {wg}' if ok else (err or 'Cancelled')[:120]))

    # ── domain ──
    def _domain(self, c):
        realm = _realm()
        g = W.group('Domain', 'Join an Active Directory or FreeIPA domain so domain accounts can sign in here.')
        c.append(g)
        if not realm:
            r = W.action_row('Domain tools are not installed', 'realmd, SSSD and adcli handle joining.',
                             icon='network-workgroup-symbolic', color='rose')
            r.add_suffix(W.button('Install…', lambda: self._install(['realmd', 'sssd', 'sssd-tools', 'adcli',
                                                                     'packagekit', 'samba-common-bin'], 'domain tools')))
            g.add(r)
            return
        self.g_dom = g
        self.dom_rows = [W.action_row('Checking membership…')]
        g.add(self.dom_rows[0])
        sh.run([realm, 'list', '--name-only'], self._got_realms)

    def _got_realms(self, rc, out, err):
        for r in self.dom_rows:
            self.g_dom.remove(r)
        self.dom_rows = []
        joined = [x.strip() for x in out.splitlines() if x.strip()] if rc == 0 else []
        for d in joined:
            r = W.action_row(d, 'This PC is a member', icon='network-workgroup-symbolic', color='mint')
            r.add_suffix(W.button('Leave…', lambda d=d: self._leave(d), 'pill-btn', 'destructive-action'))
            self.dom_rows.append(r)
        if not joined:
            self.dom_rows.append(W.action_row('Not joined to a domain', 'This PC is in a workgroup.',
                                              icon='network-workgroup-symbolic', color='lavender'))
            entry = Adw.EntryRow(title='Domain to join (e.g. corp.example.com)')
            entry.add_suffix(W.button('Discover', lambda: self._discover(entry.get_text().strip())))
            entry.add_suffix(W.button('Join…', lambda: self._join(entry.get_text().strip()), 'pill-btn', 'suggested-action'))
            self.dom_rows.append(entry)
        for r in self.dom_rows:
            self.g_dom.add(r)

    def _discover(self, dom):
        if not dom:
            return self.toast('Type a domain first')

        def done(rc, out, err):
            d = Adw.AlertDialog(heading=f'Discover {dom}',
                                body=out.strip() if rc == 0 and out.strip() else f'No domain found.\n{err.strip()[:300]}')
            d.add_response('ok', 'Close')
            d.present(self.app.window)
        self.toast('Looking for the domain…')
        sh.run([_realm(), 'discover', dom], done, timeout=60)

    def _join(self, dom):
        if not dom:
            return self.toast('Type a domain first')
        d = Adw.AlertDialog(heading=f'Join {dom}', body='Domain administrator credentials (used once, not stored).')
        box = W.box(True, 8)
        user = Gtk.Entry(placeholder_text='Administrator', text='Administrator')
        pw = Gtk.PasswordEntry(placeholder_text='Password', show_peek_icon=True)
        box.append(user)
        box.append(pw)
        d.set_extra_child(box)
        d.add_response('cancel', 'Cancel')
        d.add_response('join', 'Join')
        d.set_response_appearance('join', Adw.ResponseAppearance.SUGGESTED)

        def resp(_d, r):
            if r != 'join':
                return
            self.toast(f'Joining {dom}… this can take a minute')

            def done(rc, out, err):
                self.toast(f'Joined {dom}. Domain users can sign in after a restart.' if rc == 0
                           else f'Join failed: {(err or out).strip()[:140]}')
                self.refresh()
            sh.run([_realm(), 'join', '-U', user.get_text().strip() or 'Administrator', dom], done,
                   timeout=300, input=pw.get_text() + '\n')
        d.connect('response', resp)
        d.present(self.app.window)

    def _leave(self, dom):
        d = Adw.AlertDialog(heading=f'Leave {dom}?',
                            body='Domain accounts will no longer be able to sign in to this PC. Local accounts keep working.')
        d.add_response('cancel', 'Cancel')
        d.add_response('leave', 'Leave domain')
        d.set_response_appearance('leave', Adw.ResponseAppearance.DESTRUCTIVE)

        def resp(_d, r):
            if r == 'leave':
                sh.run([_realm(), 'leave', dom], lambda rc, o, e: (self.toast('Left the domain' if rc == 0 else (e or o).strip()[:140]),
                                                                    self.refresh()), timeout=180)
        d.connect('response', resp)
        d.present(self.app.window)

    def _install(self, pkgs, what):
        d = Adw.AlertDialog(heading=f'Install {what}?', body='Runs: apt-get install ' + ' '.join(pkgs) +
                            '\nYou will be asked for your password.')
        d.add_response('cancel', 'Cancel')
        d.add_response('ok', 'Install')
        d.set_response_appearance('ok', Adw.ResponseAppearance.SUGGESTED)

        def resp(_d, r):
            if r != 'ok':
                return
            self.toast(f'Installing {what}…')
            sh.root_run(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y'] + pkgs,
                        lambda rc, o, e: (self.toast(f'{what} installed' if rc == 0 else f'Install failed: {(e or o).strip()[-140:]}'),
                                          self.refresh()))
        d.connect('response', resp)
        d.present(self.app.window)
