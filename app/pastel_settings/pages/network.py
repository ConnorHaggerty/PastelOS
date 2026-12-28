"""Network & Internet: adapters (NICs) with full IPv4/IPv6 editing, Wi-Fi, VPN and proxy."""
import ipaddress
import os

from gi.repository import Adw, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

TYPE_ICON = {'ethernet': 'network-wired-symbolic', 'wifi': 'network-wireless-symbolic', 'bridge': 'network-wired-symbolic',
             'loopback': 'network-wired-symbolic', 'tun': 'network-vpn-symbolic', 'wireguard': 'network-vpn-symbolic',
             'bond': 'network-wired-symbolic', 'vlan': 'network-wired-symbolic'}
STATE_COLOR = {'connected': 'mint', 'disconnected': 'lemon', 'unavailable': 'coral', 'unmanaged': 'lavender', 'connecting': 'sky'}


def nm_split(line):
    """nmcli -t escapes ':' as '\\:'"""
    out, cur, esc = [], '', False
    for ch in line:
        if esc:
            cur += ch
            esc = False
        elif ch == '\\':
            esc = True
        elif ch == ':':
            out.append(cur)
            cur = ''
        else:
            cur += ch
    out.append(cur)
    return out


def nm_fields(text):
    d = {}
    for line in text.splitlines():
        if ':' in line:
            k, v = line.split(':', 1)
            d.setdefault(k, v)
            if '[' in k:  # IP4.ADDRESS[1] -> list under IP4.ADDRESS
                d.setdefault(k.split('[')[0] + '*', []).append(v)
    return d


def iface_stats(dev):
    base = f'/sys/class/net/{dev}/statistics'
    try:
        return int(sh.read(f'{base}/rx_bytes', '0')), int(sh.read(f'{base}/tx_bytes', '0'))
    except ValueError:
        return 0, 0


class AdaptersPage(Page):
    id = 'adapters'
    title = 'Network Adapters'
    icon = 'network-wired-symbolic'
    color = 'mint'
    category = 'network'
    blurb = 'Every network card: IP addresses, DNS, gateway, MTU, on/off'
    keywords = 'NIC, IP address, static IP, DHCP, DNS, gateway, subnet, ethernet, MAC, MTU, adapter, interface'

    def build(self, c):
        if not sh.have('nmcli'):
            c.append(W.group('NetworkManager not found', 'Install network-manager to manage adapters here.'))
            return
        self.list_group = W.group('Adapters', 'Toggle a card to bring it up or down. Open it to change how it gets an address.',
                                  suffix=W.button(None, self.reload, icon='view-refresh-symbolic', tooltip='Refresh'))
        self._rows = [W.loading('Asking NetworkManager…', 40)]
        self.list_group.add(self._rows[0])
        c.append(self.list_group)
        self.show_virtual = False
        self.reload()

    def reload(self):
        sh.run(['nmcli', '-t', '-f', 'DEVICE,TYPE,STATE,CONNECTION', 'device'], self._got_devices)

    def _got_devices(self, rc, out, err):
        g = self.list_group
        for r in self._rows:
            g.remove(r)
        self._rows = []
        devs = [nm_split(l) for l in out.splitlines() if l]
        virtual = ('veth', 'docker', 'br-', 'virbr', 'p2p', 'vnet', 'tap')
        for dev, typ, state, conn in [d for d in devs if len(d) >= 4]:
            if typ == 'loopback' or (not self.show_virtual and dev.startswith(virtual)):
                continue
            rx, tx = iface_stats(dev)
            sub = f'{typ} · {state}' + (f' · {conn}' if conn and conn != '--' else '') + f' · ↓ {sh.human_bytes(rx)}  ↑ {sh.human_bytes(tx)}'
            row = Adw.ActionRow(title=GLib.markup_escape_text(dev), subtitle=GLib.markup_escape_text(sub), activatable=True)
            row.add_prefix(W.icon_chip(TYPE_ICON.get(typ, 'network-wired-symbolic'), STATE_COLOR.get(state.split()[0], 'lavender')))
            sw = Gtk.Switch(valign=Gtk.Align.CENTER, active=state.startswith('connected'),
                            sensitive=state not in ('unavailable', 'unmanaged'))
            sw.connect('state-set', lambda s, on, d=dev: self._toggle(d, on) or False)
            row.add_suffix(sw)
            row.add_suffix(Gtk.Image.new_from_icon_name('go-next-symbolic'))
            row.connect('activated', lambda *_, d=dev, t=typ, cn=conn: self._open(d, t, cn))
            g.add(row)
            self._rows.append(row)
        vrow = Adw.SwitchRow(title='Show virtual adapters', subtitle='Docker, bridges, veth pairs, VM taps', active=self.show_virtual)
        vrow.connect('notify::active', lambda r, *_: (setattr(self, 'show_virtual', r.get_active()), self.reload()))
        g.add(vrow)
        self._rows.append(vrow)

    def open_sub(self, dev):
        _, out, _ = sh.run_sync(['nmcli', '-t', '-f', 'DEVICE,TYPE,STATE,CONNECTION', 'device'])
        for d in (nm_split(l) for l in out.splitlines()):
            if d[0] == dev and len(d) >= 4:
                self._open(d[0], d[1], d[3])

    def _toggle(self, dev, on):
        def done(rc, out, err):
            self.toast(f'{dev} {"connected" if on else "disconnected"}' if rc == 0 else (err.strip() or out.strip())[:100])
            self.reload()
        sh.run(['nmcli', 'device', 'connect' if on else 'disconnect', dev], done)

    def _open(self, dev, typ, conn):
        page = AdapterDetail(self, dev, typ, conn if conn and conn != '--' else None)
        nav = self.app.window.nav
        tv = Adw.ToolbarView()
        tv.add_top_bar(Adw.HeaderBar())
        tv.set_content(page.widget)
        nav.push(Adw.NavigationPage(title=dev, child=tv))


def _children(w):
    c = w.get_first_child()
    while c:
        yield c
        c = c.get_next_sibling()


class AdapterDetail:
    def __init__(self, parent, dev, typ, conn):
        self.parent, self.dev, self.typ, self.conn = parent, dev, typ, conn
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
        clamp = Adw.Clamp(maximum_size=900)
        self.col = W.box(True, 22, margin_top=18, margin_start=22, margin_end=22, margin_bottom=30)
        self.col.append(W.hero(dev, f'{typ} adapter' + (f' · profile “{conn}”' if conn else ' · no profile'),
                               TYPE_ICON.get(typ, 'network-wired-symbolic'), 'mint'))
        self.body = W.box(True, 22)
        self.body.append(W.loading('Reading adapter…', 40))
        self.col.append(self.body)
        clamp.set_child(self.col)
        scroll.set_child(clamp)
        self.widget = scroll
        sh.run(['nmcli', '-t', 'device', 'show', dev], self._got_dev)

    def toast(self, t):
        self.parent.toast(t)

    def _got_dev(self, rc, out, err):
        self.info = nm_fields(out)
        if self.conn:
            sh.run(['nmcli', '-t', '-s', 'connection', 'show', self.conn], self._got_conn)
        else:
            self._render({})

    def _got_conn(self, rc, out, err):
        self._render(nm_fields(out))

    def _render(self, cs):
        for ch in list(_children(self.body)):
            self.body.remove(ch)
        i = self.info
        stats = W.box(False, 10)
        rx, tx = iface_stats(self.dev)
        stats.append(W.stat('State', i.get('GENERAL.STATE', '–').split('(')[-1].rstrip(')') or '–', 'mint'))
        stats.append(W.stat('Speed', (sh.read(f'/sys/class/net/{self.dev}/speed').strip() + ' Mb/s') if sh.read(f'/sys/class/net/{self.dev}/speed').strip().lstrip('-').isdigit() and not sh.read(f'/sys/class/net/{self.dev}/speed').strip().startswith('-') else '–', 'sky'))
        stats.append(W.stat('Received', sh.human_bytes(rx), 'lavender'))
        stats.append(W.stat('Sent', sh.human_bytes(tx), 'rose'))
        self.body.append(stats)

        g = W.group('Status')
        for label, key in [('MAC address', 'GENERAL.HWADDR'), ('Driver', 'GENERAL.DRIVER'), ('MTU', 'GENERAL.MTU'),
                           ('IPv4 address', 'IP4.ADDRESS*'), ('IPv4 gateway', 'IP4.GATEWAY'), ('DNS servers', 'IP4.DNS*'),
                           ('IPv6 address', 'IP6.ADDRESS*'), ('IPv6 gateway', 'IP6.GATEWAY')]:
            v = i.get(key)
            if isinstance(v, list):
                v = ', '.join(v)
            if v and v != '--':
                g.add(W.info_row(label, v, copy=True))
        self.body.append(g)

        if not self.conn:
            self.body.append(W.group('No connection profile', 'Bring the adapter up once (toggle it on the list) to create a profile you can edit.'))
            return

        # IPv4 editor
        self.cs = cs
        g = W.group('IPv4', 'Automatic asks your router (DHCP). Manual pins the address you type.')
        methods = [('auto', 'Automatic (DHCP)'), ('manual', 'Manual'), ('link-local', 'Link-local only'), ('shared', 'Shared to other computers'), ('disabled', 'Disabled')]
        self.m4 = Adw.ComboRow(title='Method', model=Gtk.StringList.new([m[1] for m in methods]))
        cur = cs.get('ipv4.method', 'auto')
        self.m4.set_selected(next((n for n, m in enumerate(methods) if m[0] == cur), 0))
        self._methods = methods
        g.add(self.m4)
        addrs = cs.get('ipv4.addresses', '')
        first = addrs.split(',')[0].strip() if addrs and addrs != '--' else ''
        self.addr = Adw.EntryRow(title='Address / prefix (e.g. 192.168.1.50/24)', text=first)
        self.extra = Adw.EntryRow(title='Extra addresses (comma separated)', text=', '.join(a.strip() for a in addrs.split(',')[1:]) if addrs and addrs != '--' else '')
        self.gw = Adw.EntryRow(title='Gateway', text='' if cs.get('ipv4.gateway', '--') == '--' else cs.get('ipv4.gateway'))
        for r in (self.addr, self.extra, self.gw):
            g.add(r)
        self.dns = Adw.EntryRow(title='DNS servers (space or comma separated)', text='' if cs.get('ipv4.dns', '--') == '--' else cs.get('ipv4.dns', '').replace(',', ' '))
        g.add(self.dns)
        self.ignore_dns = Adw.SwitchRow(title='Use only these DNS servers', subtitle='Ignore DNS handed out by DHCP',
                                        active=cs.get('ipv4.ignore-auto-dns') == 'yes')
        g.add(self.ignore_dns)
        presets = W.box(False, 6, margin_top=4)
        for name, servers in [('Cloudflare', '1.1.1.1 1.0.0.1'), ('Quad9', '9.9.9.9 149.112.112.112'), ('Google', '8.8.8.8 8.8.4.4'), ('Router', '')]:
            presets.append(W.button(name, lambda s=servers: self.dns.set_text(s), 'pill-btn', 'flat'))
        g.add(presets)
        self.m4.connect('notify::selected', lambda *_: self._sync_sens())
        self._sync_sens()
        self.body.append(g)

        g6 = W.group('IPv6')
        m6 = [('auto', 'Automatic'), ('dhcp', 'DHCP only'), ('manual', 'Manual'), ('link-local', 'Link-local only'), ('ignore', 'Ignore'), ('disabled', 'Disabled')]
        self.m6 = Adw.ComboRow(title='Method', model=Gtk.StringList.new([m[1] for m in m6]))
        self.m6.set_selected(next((n for n, m in enumerate(m6) if m[0] == cs.get('ipv6.method', 'auto')), 0))
        self._m6 = m6
        g6.add(self.m6)
        self.addr6 = Adw.EntryRow(title='Address / prefix', text='' if cs.get('ipv6.addresses', '--') == '--' else cs.get('ipv6.addresses'))
        self.gw6 = Adw.EntryRow(title='Gateway', text='' if cs.get('ipv6.gateway', '--') == '--' else cs.get('ipv6.gateway'))
        g6.add(self.addr6)
        g6.add(self.gw6)
        self.body.append(g6)

        ga = W.group('Advanced')
        self.auto = Adw.SwitchRow(title='Connect automatically', active=cs.get('connection.autoconnect', 'yes') == 'yes')
        ga.add(self.auto)
        mtu_key = '802-3-ethernet.mtu' if self.typ == 'ethernet' else '802-11-wireless.mtu'
        self.mtu_key = mtu_key
        mtu = cs.get(mtu_key, 'auto')
        self.mtu = Adw.SpinRow(title='MTU', subtitle='0 = automatic', adjustment=Gtk.Adjustment(lower=0, upper=9000, step_increment=1, page_increment=100),
                               value=int(mtu) if mtu.isdigit() else 0)
        ga.add(self.mtu)
        if self.typ == 'ethernet':
            self.mac = Adw.EntryRow(title='Cloned MAC (blank = hardware; or "random", "stable")',
                                    text='' if cs.get('802-3-ethernet.cloned-mac-address', '--') == '--' else cs.get('802-3-ethernet.cloned-mac-address'))
            ga.add(self.mac)
        self.metered = Adw.ComboRow(title='Metered', model=Gtk.StringList.new(['Automatic', 'Yes', 'No']))
        self.metered.set_selected({'unknown': 0, 'yes': 1, 'no': 2}.get(cs.get('connection.metered', 'unknown'), 0))
        ga.add(self.metered)
        self.body.append(ga)

        bar = W.box(False, 10, halign=Gtk.Align.END)
        bar.append(W.button('Renew / reconnect', self._reconnect, 'pill-btn'))
        bar.append(W.button('Apply changes', self._apply, 'pill-btn', 'suggested-action'))
        self.body.append(bar)

    def _sync_sens(self):
        manual = self._methods[self.m4.get_selected()][0] == 'manual'
        for r in (self.addr, self.extra, self.gw):
            r.set_sensitive(manual)

    def _validate(self):
        method = self._methods[self.m4.get_selected()][0]
        if method == 'manual':
            try:
                ipaddress.ip_interface(self.addr.get_text().strip())
                for a in filter(None, (x.strip() for x in self.extra.get_text().split(','))):
                    ipaddress.ip_interface(a)
                if self.gw.get_text().strip():
                    ipaddress.ip_address(self.gw.get_text().strip())
            except ValueError as e:
                return f'Check the address: {e}'
        for d in self.dns.get_text().replace(',', ' ').split():
            try:
                ipaddress.ip_address(d)
            except ValueError:
                return f'“{d}” is not an IP address'
        return None

    def _apply(self):
        err = self._validate()
        if err:
            self.toast(err)
            return
        method = self._methods[self.m4.get_selected()][0]
        args = ['nmcli', 'connection', 'modify', self.conn, 'ipv4.method', method]
        if method == 'manual':
            addrs = [self.addr.get_text().strip()] + [a.strip() for a in self.extra.get_text().split(',') if a.strip()]
            args += ['ipv4.addresses', ','.join(addrs), 'ipv4.gateway', self.gw.get_text().strip()]
        else:
            args += ['ipv4.addresses', '', 'ipv4.gateway', '']
        args += ['ipv4.dns', ' '.join(self.dns.get_text().replace(',', ' ').split()),
                 'ipv4.ignore-auto-dns', 'yes' if self.ignore_dns.get_active() else 'no']
        m6 = self._m6[self.m6.get_selected()][0]
        args += ['ipv6.method', m6]
        if m6 == 'manual':
            args += ['ipv6.addresses', self.addr6.get_text().strip(), 'ipv6.gateway', self.gw6.get_text().strip()]
        args += ['connection.autoconnect', 'yes' if self.auto.get_active() else 'no',
                 'connection.metered', ['unknown', 'yes', 'no'][self.metered.get_selected()]]
        mtu = int(self.mtu.get_value())
        args += [self.mtu_key, str(mtu) if mtu else 'auto']
        if self.typ == 'ethernet':
            args += ['802-3-ethernet.cloned-mac-address', self.mac.get_text().strip()]

        def modified(rc, out, err):
            if rc != 0:
                self.toast(f'NetworkManager refused: {(err or out).strip()[:120]}')
                return
            self.toast('Saved. Reconnecting…')
            self._reconnect()
        sh.run(args, modified)

    def _reconnect(self):
        def up(rc, out, err):
            self.toast(f'{self.dev} is up' if rc == 0 else f'Reconnect failed: {(err or out).strip()[:120]}')
            sh.run(['nmcli', '-t', 'device', 'show', self.dev], self._got_dev)
            self.parent.reload()
        sh.run(['nmcli', 'connection', 'up', self.conn, 'ifname', self.dev], up, timeout=60)


class WifiPage(Page):
    id = 'wifi'
    title = 'Wi-Fi'
    icon = 'network-wireless-symbolic'
    color = 'sky'
    category = 'network'
    blurb = 'Radio on/off, nearby networks, saved networks'
    keywords = 'wireless, wlan, SSID, hotspot, password, airplane mode, saved networks'

    def build(self, c):
        if not sh.have('nmcli'):
            c.append(W.group('NetworkManager not found'))
            return
        g = W.group('Radio')
        rc, out, _ = sh.run_sync(['nmcli', 'radio', 'wifi'])
        self.radio = Adw.SwitchRow(title='Wi-Fi', subtitle='Turn the wireless radio on or off', active=out.strip() == 'enabled')
        self.radio.connect('notify::active', lambda r, *_: sh.run(['nmcli', 'radio', 'wifi', 'on' if r.get_active() else 'off'], lambda *a: self.scan()))
        g.add(self.radio)
        rc, out, _ = sh.run_sync(['nmcli', 'radio', 'all'])
        air = Adw.SwitchRow(title='Airplane mode', subtitle='All radios off', active='disabled' in out.split()[-1:] if out else False)
        air.connect('notify::active', lambda r, *_: sh.run(['nmcli', 'radio', 'all', 'off' if r.get_active() else 'on']))
        g.add(air)
        c.append(g)
        self.nets = W.group('Nearby networks', suffix=W.button(None, self.scan, icon='view-refresh-symbolic', tooltip='Scan'))
        c.append(self.nets)
        self.saved = W.group('Saved networks', 'Forget a network to stop connecting to it.')
        c.append(self.saved)
        self._rows = []
        self.scan()

    def _reset(self, grp, attr):
        for r in getattr(self, attr, []):
            grp.remove(r)
        setattr(self, attr, [])

    def scan(self):
        self._reset(self.nets, '_rows')
        sp = W.loading('Scanning…', 36)
        self.nets.add(sp)
        self._rows.append(sp)
        sh.run(['nmcli', '-t', '-f', 'IN-USE,SSID,SIGNAL,SECURITY', 'device', 'wifi', 'list', '--rescan', 'auto'], self._got_scan)
        sh.run(['nmcli', '-t', '-f', 'NAME,TYPE', 'connection', 'show'], self._got_saved)

    def _got_scan(self, rc, out, err):
        self._reset(self.nets, '_rows')
        seen = set()
        nets = []
        for line in out.splitlines():
            inuse, ssid, signal, sec = (nm_split(line) + ['', '', '', ''])[:4]
            if not ssid or ssid in seen:
                continue
            seen.add(ssid)
            nets.append((inuse == '*', ssid, int(signal or 0), sec))
        if not nets:
            r = W.action_row('No networks found', 'Is Wi-Fi on and is there a wireless adapter?')
            self.nets.add(r)
            self._rows.append(r)
        for active, ssid, sig, sec in sorted(nets, key=lambda n: (not n[0], -n[2])):
            bars = 'excellent' if sig > 75 else 'good' if sig > 50 else 'ok' if sig > 25 else 'weak'
            row = W.action_row(ssid, f'{sig}% · {sec or "open"}' + (' · connected' if active else ''),
                               f'network-wireless-signal-{bars}-symbolic', 'mint' if active else 'sky')
            if not active:
                row.add_suffix(W.button('Connect', lambda s=ssid, secure=bool(sec and sec != '--'): self._connect(s, secure), 'pill-btn'))
            else:
                row.add_suffix(W.chip('Connected', 'mint'))
            self.nets.add(row)
            self._rows.append(row)

    def _got_saved(self, rc, out, err):
        self._reset(self.saved, '_srows')
        for line in out.splitlines():
            name, typ = (nm_split(line) + [''])[:2]
            if typ != '802-11-wireless':
                continue
            row = W.action_row(name, None, 'network-wireless-symbolic', 'lavender')
            row.add_suffix(W.button('Forget', lambda n=name: sh.run(['nmcli', 'connection', 'delete', n], lambda *a: self.scan()), 'pill-btn', 'flat'))
            self.saved.add(row)
            self._srows.append(row)

    def _connect(self, ssid, secure):
        if not secure:
            sh.run(['nmcli', 'device', 'wifi', 'connect', ssid], self._done)
            return
        dlg = Adw.AlertDialog(heading=f'Join “{ssid}”', body='Enter the network password.')
        pw = Gtk.PasswordEntry(show_peek_icon=True, activates_default=True)
        dlg.set_extra_child(pw)
        dlg.add_response('cancel', 'Cancel')
        dlg.add_response('join', 'Join')
        dlg.set_response_appearance('join', Adw.ResponseAppearance.SUGGESTED)
        dlg.set_default_response('join')
        dlg.connect('response', lambda d, r: r == 'join' and sh.run(['nmcli', 'device', 'wifi', 'connect', ssid, 'password', pw.get_text()], self._done, timeout=60))
        dlg.present(self.app.window)

    def _done(self, rc, out, err):
        self.toast('Connected' if rc == 0 else f'Could not connect: {(err or out).strip()[:100]}')
        self.scan()


class VpnProxyPage(Page):
    id = 'vpnproxy'
    title = 'VPN & Proxy'
    icon = 'network-vpn-symbolic'
    color = 'lavender'
    category = 'network'
    blurb = 'VPN tunnels and the system-wide proxy'
    keywords = 'VPN, WireGuard, OpenVPN, proxy, HTTP proxy, SOCKS, PAC, auto proxy'

    def build(self, c):
        self.vpn = W.group('VPN connections', 'Add VPNs by importing a config file.',
                           suffix=W.button('Import…', self._import, 'pill-btn', 'flat', icon='document-open-symbolic'))
        c.append(self.vpn)
        self._vrows = []
        self._load_vpn()

        p = gs.get('org.gnome.system.proxy')
        g = W.group('Proxy')
        if not p:
            g.add(W.unavailable_row('Proxy'))
            c.append(g)
            return
        g.add(W.combo_row(p, 'mode', 'Mode', [('none', 'Off'), ('manual', 'Manual'), ('auto', 'Automatic (PAC URL)')]))
        g.add(W.entry_row('Configuration URL (PAC)', p.get_string('autoconfig-url'), lambda t: p.set_string('autoconfig-url', t)))
        c.append(g)
        g = W.group('Manual proxy servers', 'Used when the mode is Manual.')
        for proto in ('http', 'https', 'ftp', 'socks'):
            ps = gs.get(f'org.gnome.system.proxy.{proto}')
            if not ps:
                continue
            row = W.entry_row(f'{proto.upper()} host', ps.get_string('host'), lambda t, ps=ps: ps.set_string('host', t))
            g.add(row)
            g.add(W.spin_row(ps, 'port', f'{proto.upper()} port', 0, 65535))
        g.add(W.entry_row('Ignore hosts (comma separated)', ', '.join(p.get_strv('ignore-hosts')),
                          lambda t: p.set_strv('ignore-hosts', [h.strip() for h in t.split(',') if h.strip()])))
        c.append(g)

    def _load_vpn(self):
        def got(rc, out, err):
            for r in self._vrows:
                self.vpn.remove(r)
            self._vrows = []
            for line in out.splitlines():
                name, typ, dev = (nm_split(line) + ['', ''])[:3]
                if typ not in ('vpn', 'wireguard'):
                    continue
                active = bool(dev and dev != '--')
                row = W.action_row(name, f'{typ} · {"active" if active else "inactive"}', 'network-vpn-symbolic', 'mint' if active else 'lavender')
                sw = Gtk.Switch(active=active, valign=Gtk.Align.CENTER)
                sw.connect('state-set', lambda s, on, n=name: sh.run(['nmcli', 'connection', 'up' if on else 'down', n],
                                                                       lambda rc, o, e: (self.toast('Done' if rc == 0 else e.strip()[:100]), self._load_vpn())) or False)
                row.add_suffix(sw)
                self.vpn.add(row)
                self._vrows.append(row)
            if not self._vrows:
                r = W.action_row('No VPNs configured', 'Import a .conf (WireGuard) or .ovpn (OpenVPN) file.')
                self.vpn.add(r)
                self._vrows.append(r)
        sh.run(['nmcli', '-t', '-f', 'NAME,TYPE,DEVICE', 'connection', 'show'], got)

    def _import(self):
        fd = Gtk.FileDialog(title='Import VPN configuration')

        def picked(d, res):
            try:
                f = d.open_finish(res)
            except Exception:
                return
            path = f.get_path()
            typ = 'wireguard' if path.endswith('.conf') else 'openvpn'
            sh.run(['nmcli', 'connection', 'import', 'type', typ, 'file', path],
                   lambda rc, o, e: (self.toast('VPN imported' if rc == 0 else e.strip()[:120]), self._load_vpn()))
        fd.open(self.app.window, None, picked)
