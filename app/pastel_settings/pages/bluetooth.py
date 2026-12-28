from gi.repository import Adw, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page


class BluetoothPage(Page):
    id = 'bluetooth'
    title = 'Bluetooth'
    icon = 'bluetooth-active-symbolic'
    color = 'sky'
    category = 'hardware'
    blurb = 'Pair, connect and forget wireless devices'
    keywords = 'bluetooth, pair, headphones, controller, mouse, keyboard, wireless devices'

    def build(self, c):
        if not sh.have('bluetoothctl'):
            c.append(W.group('bluez not installed'))
            return
        rc, out, _ = sh.run_sync(['bluetoothctl', 'show'], timeout=4)
        g = W.group('Adapter')
        if rc != 0 or 'Controller' not in out:
            g.add(W.action_row('No Bluetooth adapter found', 'Plug in a dongle or enable Bluetooth in firmware.'))
            c.append(g)
            return
        name = next((l.split(':', 1)[1].strip() for l in out.splitlines() if l.strip().startswith('Alias:')), 'Bluetooth')
        powered = 'Powered: yes' in out
        self.power = Adw.SwitchRow(title='Bluetooth', subtitle=name, active=powered)
        self.power.connect('notify::active', lambda r, *_: sh.run(['bluetoothctl', 'power', 'on' if r.get_active() else 'off'], lambda *a: self.reload()))
        g.add(self.power)
        disc = Adw.SwitchRow(title='Visible to others', active='Discoverable: yes' in out)
        disc.connect('notify::active', lambda r, *_: sh.run(['bluetoothctl', 'discoverable', 'on' if r.get_active() else 'off']))
        g.add(disc)
        c.append(g)
        self.devs = W.group('Devices', suffix=W.button('Scan for new', self._scan, 'pill-btn', 'flat', icon='system-search-symbolic'))
        self.devs._rows = []
        c.append(self.devs)
        self.reload()

    def reload(self):
        def gather():
            _, out, _ = sh.run_sync(['bluetoothctl', 'devices'], timeout=5)
            devs = [l.split(' ', 2)[1:] for l in out.splitlines() if l.startswith('Device ') and len(l.split(' ', 2)) == 3]
            return [(mac, name, sh.run_sync(['bluetoothctl', 'info', mac], timeout=4)[1]) for mac, name in devs]
        sh.in_thread(gather, self._got)

    def _got(self, devs):
        if isinstance(devs, Exception):
            devs = []
        for r in self.devs._rows:
            self.devs.remove(r)
        self.devs._rows = []
        if not devs:
            r = W.action_row('No devices yet', 'Put a device in pairing mode, then Scan.')
            self.devs.add(r)
            self.devs._rows.append(r)
        for mac, name, info in devs:
            connected = 'Connected: yes' in info
            paired = 'Paired: yes' in info
            icon = next((l.split(':', 1)[1].strip() for l in info.splitlines() if l.strip().startswith('Icon:')), 'bluetooth')
            batt = next((l.split('(')[-1].rstrip(')') for l in info.splitlines() if 'Battery Percentage' in l), None)
            sub = ('Connected' if connected else 'Paired' if paired else 'Not paired') + (f' · battery {batt}%' if batt else '') + f' · {mac}'
            row = W.action_row(name, sub, f'{icon}-symbolic' if icon != 'bluetooth' else 'bluetooth-active-symbolic',
                               'mint' if connected else 'sky' if paired else 'lavender')
            if paired:
                row.add_suffix(W.button('Disconnect' if connected else 'Connect',
                                        lambda m=mac, c=connected: sh.run(['bluetoothctl', 'disconnect' if c else 'connect', m], self._done, timeout=30), 'pill-btn'))
                row.add_suffix(W.button(None, lambda m=mac: sh.run(['bluetoothctl', 'remove', m], self._done), icon='user-trash-symbolic', tooltip='Forget'))
            else:
                row.add_suffix(W.button('Pair', lambda m=mac: self._pair(m), 'pill-btn', 'suggested-action'))
            self.devs.add(row)
            self.devs._rows.append(row)

    def _pair(self, mac):
        self.toast('Pairing… accept any prompt on the device')
        sh.run(['bash', '-c', f'bluetoothctl pair {mac} && bluetoothctl trust {mac} && bluetoothctl connect {mac}'], self._done, timeout=60)

    def _scan(self):
        self.toast('Scanning for 10 seconds…')
        sh.run(['bluetoothctl', '--timeout', '10', 'scan', 'on'], lambda *a: self.reload(), timeout=20)

    def _done(self, rc, out, err):
        self.toast('Done' if rc == 0 else (err or out).strip().splitlines()[-1][:100] if (err or out).strip() else 'Failed')
        self.reload()
