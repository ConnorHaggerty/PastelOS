from gi.repository import Adw, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page
from .about import cpu_model, mem_total, gpus


class DevicesPage(Page):
    id = 'devices'
    title = 'Devices'
    icon = 'computer-symbolic'
    color = 'peach'
    category = 'hardware'
    blurb = 'Device Manager: processor, memory, PCI and USB devices, sensors'
    keywords = 'device manager, hardware, PCI, USB, lspci, lsusb, CPU, GPU, RAM, sensors, temperatures, drivers, input devices'

    def build(self, c):
        import os
        stats = W.box(False, 10)
        stats.append(W.stat('Processor', f'{os.cpu_count()} threads', 'peach', cpu_model()))
        stats.append(W.stat('Memory', sh.human_bytes(mem_total()), 'lavender'))
        stats.append(W.stat('Graphics', len(gpus()) or '–', 'sky', ', '.join(gpus())[:60]))
        c.append(stats)
        self.temps = W.group('Sensors')
        c.append(self.temps)
        self._sensors()
        for title, cmd, parse in [('PCI devices', ['lspci', '-k'], self._pci), ('USB devices', ['lsusb'], self._usb)]:
            g = W.group(title)
            g._rows = [W.loading('Scanning…', 32)]
            g.add(g._rows[0])
            c.append(g)
            sh.run(cmd, lambda rc, out, err, g=g, parse=parse: self._fill(g, parse(out)))
        g = W.group('Input devices')
        names = [l.split('=', 1)[1].strip('"') for l in sh.read('/proc/bus/input/devices').splitlines() if l.startswith('N: Name=')]
        for n in sorted(set(names)):
            g.add(Adw.ActionRow(title=GLib.markup_escape_text(n)))
        c.append(g)

    def _sensors(self):
        import glob
        import os
        rows = 0
        for hw in sorted(glob.glob('/sys/class/hwmon/hwmon*')):
            name = sh.read(f'{hw}/name').strip()
            temps = []
            for t in sorted(glob.glob(f'{hw}/temp*_input')):
                lab = sh.read(t.replace('_input', '_label')).strip() or os.path.basename(t).split('_')[0]
                try:
                    temps.append(f'{lab} {int(sh.read(t)) / 1000:.0f}°C')
                except ValueError:
                    pass
            fans = []
            for f in sorted(glob.glob(f'{hw}/fan*_input')):
                v = sh.read(f).strip()
                if v.isdigit() and int(v) > 0:
                    fans.append(f'{v} rpm')
            if temps or fans:
                self.temps.add(W.action_row(name, '   ·   '.join(temps + fans)))
                rows += 1
        if not rows:
            self.temps.add(W.action_row('No sensors exposed'))

    def _fill(self, g, rows):
        for r in g._rows:
            g.remove(r)
        g._rows = []
        for title, sub in rows:
            r = Adw.ActionRow(title=GLib.markup_escape_text(title), subtitle=GLib.markup_escape_text(sub))
            g.add(r)
            g._rows.append(r)

    def _pci(self, out):
        rows, cur = [], None
        for line in out.splitlines():
            if line and not line[0].isspace():
                slot, rest = line.split(' ', 1)
                kind, _, name = rest.partition(': ')
                cur = [name, f'{kind} · {slot}']
                rows.append(cur)
            elif cur and 'Kernel driver in use' in line:
                cur[1] += ' · driver ' + line.split(':', 1)[1].strip()
        return [tuple(r) for r in rows]

    def _usb(self, out):
        rows = []
        for line in out.splitlines():
            parts = line.split(' ', 6)
            if len(parts) >= 7:
                rows.append((parts[6] or 'Unknown device', f'Bus {parts[1]} · Device {parts[3].rstrip(":")} · {parts[5]}'))
        return rows


class PrintersPage(Page):
    id = 'printers'
    title = 'Printers'
    icon = 'printer-symbolic'
    color = 'mint'
    category = 'hardware'
    blurb = 'Printers, the default printer and print queues'
    keywords = 'printer, print queue, CUPS, default printer, scanner'

    def build(self, c):
        g = W.group('Printers', suffix=W.button('Add printer…', lambda: sh.run(['xdg-open', 'http://localhost:631/admin']), 'pill-btn', 'flat', icon='list-add-symbolic'))
        if not sh.have('lpstat'):
            g.add(W.action_row('CUPS is not installed', 'sudo apt install cups'))
            c.append(g)
            return
        _, out, _ = sh.run_sync(['lpstat', '-p', '-d'], timeout=5)
        default = next((l.split(':', 1)[1].strip() for l in out.splitlines() if 'system default destination:' in l), None)
        printers = [l.split()[1] for l in out.splitlines() if l.startswith('printer ')]
        if not printers:
            g.add(W.action_row('No printers', 'Network printers usually appear automatically.'))
        for p in printers:
            line = next(l for l in out.splitlines() if l.startswith(f'printer {p} '))
            row = W.action_row(p, line.split(' ', 2)[2] + (' · default' if p == default else ''), 'printer-symbolic', 'mint' if p == default else 'lavender')
            if p != default:
                row.add_suffix(W.button('Make default', lambda p=p: sh.run(['lpoptions', '-d', p], lambda *a: self.refresh()), 'pill-btn', 'flat'))
            row.add_suffix(W.button(None, lambda p=p: sh.run(['lp', '-d', p, '/usr/share/cups/data/testprint'], lambda rc, o, e: self.toast('Test page sent' if rc == 0 else e.strip()[:80])),
                                    icon='document-print-symbolic', tooltip='Print test page'))
            g.add(row)
        c.append(g)
        _, q, _ = sh.run_sync(['lpstat', '-o'], timeout=5)
        g = W.group('Queue')
        jobs = [l for l in q.splitlines() if l.strip()]
        if not jobs:
            g.add(W.action_row('Nothing printing'))
        for j in jobs:
            jid = j.split()[0]
            g.add(W.action_row(jid, j, suffix=W.button('Cancel', lambda jid=jid: sh.run(['cancel', jid], lambda *a: self.refresh()), 'pill-btn', 'flat')))
        c.append(g)
