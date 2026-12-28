import os
import platform
import socket

from gi.repository import Adw, Gdk, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page


def os_release():
    d = {}
    for line in sh.read('/etc/os-release').splitlines():
        if '=' in line:
            k, v = line.split('=', 1)
            d[k] = v.strip('"')
    return d


def cpu_model():
    for line in sh.read('/proc/cpuinfo').splitlines():
        if line.startswith('model name'):
            return ' '.join(line.split(':', 1)[1].split())
    return platform.processor() or 'Unknown'


def mem_total():
    for line in sh.read('/proc/meminfo').splitlines():
        if line.startswith('MemTotal'):
            return int(line.split()[1]) * 1024
    return 0


def gpus():
    rc, out, _ = sh.run_sync(['lspci', '-mm'])
    res = []
    for line in out.splitlines():
        if 'VGA' in line or '3D controller' in line or 'Display controller' in line:
            parts = [p.strip('"') for p in line.split('" "')]
            if len(parts) >= 4:
                res.append(f'{parts[2]} {parts[3]}'.replace('Advanced Micro Devices, Inc. [AMD/ATI]', 'AMD'))
    return res


class AboutPage(Page):
    id = 'about'
    title = 'About'
    icon = 'dialog-information-symbolic'
    color = 'sky'
    category = 'system'
    blurb = 'This device, its name and what it is made of'
    keywords = 'hostname, device name, hardware, OS version, kernel, specs, model'

    def hero_extra(self):
        return W.logo(72)

    def build(self, c):
        osr = os_release()
        g = W.group('Device name', 'Shown on the network and to Bluetooth devices.')
        self.host = W.entry_row('Hostname', socket.gethostname(), self._set_hostname)
        g.add(self.host)
        c.append(g)

        g = W.group('Pastel OS')
        g.add(W.info_row('Edition', 'Pastel OS · sqsy'))
        g.add(W.info_row('Base system', osr.get('PRETTY_NAME', 'Linux')))
        g.add(W.info_row('Kernel', platform.release()))
        rc, gv, _ = sh.run_sync(['gnome-shell', '--version'])
        g.add(W.info_row('Desktop', gv.strip() or 'GNOME'))
        g.add(W.info_row('Windowing', os.environ.get('XDG_SESSION_TYPE', '–').title()))
        c.append(g)

        g = W.group('Hardware', suffix=W.button('Copy all', self._copy, 'flat', icon='edit-copy-symbolic'))
        vendor = sh.read('/sys/devices/virtual/dmi/id/sys_vendor').strip()
        model = sh.read('/sys/devices/virtual/dmi/id/product_name').strip()
        board = sh.read('/sys/devices/virtual/dmi/id/board_name').strip()
        self._facts = [('Model', ' '.join(x for x in (vendor, model) if x and 'To Be Filled' not in x) or board or 'Unknown'),
                       ('Processor', f'{cpu_model()} × {os.cpu_count()}'),
                       ('Memory', sh.human_bytes(mem_total())),
                       ('Graphics', ', '.join(gpus()) or 'Unknown'),
                       ('Firmware', sh.read('/sys/devices/virtual/dmi/id/bios_version').strip() or '–')]
        st = os.statvfs('/')
        self._facts.append(('Disk (/)', f'{sh.human_bytes(st.f_blocks * st.f_frsize)} total, {sh.human_bytes(st.f_bavail * st.f_frsize)} free'))
        for k, v in self._facts:
            g.add(W.info_row(k, v))
        c.append(g)

    def _copy(self):
        text = '\n'.join(f'{k}: {v}' for k, v in self._facts)
        Gdk.Display.get_default().get_clipboard().set(text)
        self.toast('System info copied')

    def _set_hostname(self, name):
        name = name.strip()
        if not name:
            return

        def done(rc, out, err):
            self.toast('Hostname changed' if rc == 0 else f'Could not change hostname: {err.strip()[:80]}')
        sh.run(['hostnamectl', 'set-hostname', name], done)
