import os

from gi.repository import Adw, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page

FOLDERS = [('Documents', GLib.UserDirectory.DIRECTORY_DOCUMENTS, 'sky'), ('Downloads', GLib.UserDirectory.DIRECTORY_DOWNLOAD, 'peach'),
           ('Pictures', GLib.UserDirectory.DIRECTORY_PICTURES, 'rose'), ('Videos', GLib.UserDirectory.DIRECTORY_VIDEOS, 'lavender'),
           ('Music', GLib.UserDirectory.DIRECTORY_MUSIC, 'mint')]


class StoragePage(Page):
    id = 'storage'
    title = 'Storage'
    icon = 'drive-harddisk-symbolic'
    color = 'lemon'
    category = 'system'
    blurb = 'Drives, partitions, what is using space, and cleanup'
    keywords = 'disk, drive, SSD, NVMe, partition, space, usage, mount, unmount, trash, cache, cleanup, free space'

    def build(self, c):
        self.drives = W.group('Drives')
        self.drives._rows = [W.loading('Reading drives…', 40)]
        self.drives.add(self.drives._rows[0])
        c.append(self.drives)
        sh.run_json(['lsblk', '-J', '-b', '-o', 'NAME,PATH,SIZE,TYPE,MOUNTPOINTS,FSTYPE,MODEL,LABEL,FSUSED,FSSIZE,RM,TRAN'], self._got_drives)

        self.home = W.group('Home folder', 'Sizes are measured in the background.')
        self.home._rows = [W.loading('Measuring…', 40)]
        self.home.add(self.home._rows[0])
        c.append(self.home)
        sh.in_thread(self._measure, self._got_sizes)

        g = W.group('Clean up')
        g.add(W.action_row('Empty trash', 'Permanently delete everything in the trash', 'user-trash-symbolic', 'rose',
                           suffix=W.button('Empty', lambda: sh.run(['gio', 'trash', '--empty'], lambda *a: self.toast('Trash emptied')), 'pill-btn')))
        g.add(W.action_row('Thumbnail cache', 'Regenerated automatically when needed', 'folder-symbolic', 'lemon',
                           suffix=W.button('Clear', lambda: sh.run(['rm', '-rf', os.path.expanduser('~/.cache/thumbnails')], lambda *a: self.toast('Thumbnails cleared')), 'pill-btn')))
        g.add(W.switch_row('org.gnome.desktop.privacy', 'remove-old-trash-files', 'Auto-delete old trash'))
        g.add(W.switch_row('org.gnome.desktop.privacy', 'remove-old-temp-files', 'Auto-delete old temporary files'))
        g.add(W.spin_row('org.gnome.desktop.privacy', 'old-files-age', 'Delete after (days)', 1, 365))
        c.append(g)

    def _got_drives(self, data):
        for r in self.drives._rows:
            self.drives.remove(r)
        self.drives._rows = []
        for d in (data or {}).get('blockdevices', []):
            if d.get('type') not in ('disk',) or d.get('name', '').startswith(('loop', 'zram', 'ram')):
                continue
            title = d.get('model') or d.get('name')
            exp = Adw.ExpanderRow(title=GLib.markup_escape_text(title.strip()),
                                  subtitle=f"{d['path']} · {sh.human_bytes(d['size'])} · {(d.get('tran') or '').upper() or 'disk'}" + (' · removable' if d.get('rm') else ''))
            exp.add_prefix(W.icon_chip('drive-removable-media-symbolic' if d.get('rm') else 'drive-harddisk-symbolic', 'lemon'))
            for p in self._flatten(d.get('children') or []):
                mps = [m for m in (p.get('mountpoints') or []) if m]
                used, size = p.get('fsused'), p.get('fssize')
                sub = f"{p.get('fstype') or 'no filesystem'} · {sh.human_bytes(p['size'])}" + (f" · {', '.join(mps)}" if mps else ' · not mounted')
                row = W.action_row(p.get('label') or p['name'], sub)
                if used and size:
                    lb = Gtk.LevelBar(min_value=0, max_value=1, value=int(used) / int(size), valign=Gtk.Align.CENTER, width_request=140,
                                      tooltip_text=f'{sh.human_bytes(used)} of {sh.human_bytes(size)} used')
                    row.add_suffix(lb)
                if p.get('fstype') and not mps and p.get('fstype') not in ('swap', 'crypto_LUKS'):
                    row.add_suffix(W.button('Mount', lambda path=p['path']: sh.run(['udisksctl', 'mount', '-b', path], self._done), 'pill-btn', 'flat'))
                elif mps and d.get('rm'):
                    row.add_suffix(W.button('Unmount', lambda path=p['path']: sh.run(['udisksctl', 'unmount', '-b', path], self._done), 'pill-btn', 'flat'))
                exp.add_row(row)
            self.drives.add(exp)
            self.drives._rows.append(exp)

    def _flatten(self, parts):
        for p in parts:
            yield p
            yield from self._flatten(p.get('children') or [])

    def _done(self, rc, out, err):
        self.toast((out or err).strip()[:120] or ('Done' if rc == 0 else 'Failed'))
        sh.run_json(['lsblk', '-J', '-b', '-o', 'NAME,PATH,SIZE,TYPE,MOUNTPOINTS,FSTYPE,MODEL,LABEL,FSUSED,FSSIZE,RM,TRAN'], self._got_drives)

    def _measure(self):
        res = []
        for name, ud, color in FOLDERS:
            path = GLib.get_user_special_dir(ud)
            if path and os.path.isdir(path):
                rc, out, _ = sh.run_sync(['du', '-sb', path], timeout=120)
                res.append((name, path, int(out.split()[0]) if out else 0, color))
        for name, path, color in [('Cache', os.path.expanduser('~/.cache'), 'coral'), ('Trash', os.path.expanduser('~/.local/share/Trash'), 'rose')]:
            if os.path.isdir(path):
                rc, out, _ = sh.run_sync(['du', '-sb', path], timeout=120)
                res.append((name, path, int(out.split()[0]) if out else 0, color))
        st = os.statvfs(os.path.expanduser('~'))
        return res, st.f_blocks * st.f_frsize, st.f_bavail * st.f_frsize

    def _got_sizes(self, res):
        for r in self.home._rows:
            self.home.remove(r)
        self.home._rows = []
        if isinstance(res, Exception):
            return
        items, total, free = res
        stats = W.box(False, 10, margin_bottom=8)
        stats.append(W.stat('Capacity', sh.human_bytes(total), 'lemon'))
        stats.append(W.stat('Free', sh.human_bytes(free), 'mint'))
        stats.append(W.stat('Used', f'{100 * (total - free) / total:.0f}%' if total else '–', 'peach'))
        self.home.add(stats)
        self.home._rows.append(stats)
        biggest = max([i[2] for i in items] + [1])
        for name, path, size, color in sorted(items, key=lambda i: -i[2]):
            row = W.action_row(name, f'{sh.human_bytes(size)} · {path}', 'folder-symbolic', color,
                               activatable_cb=lambda p=path: Gtk.FileLauncher.new(__import__('gi.repository.Gio', fromlist=['Gio']).File.new_for_path(p)).launch(self.app.window, None, None))
            lb = Gtk.LevelBar(min_value=0, max_value=1, value=size / biggest, valign=Gtk.Align.CENTER, width_request=180)
            lb.add_css_class(f'bar-{color}')
            row.add_suffix(lb)
            self.home.add(row)
            self.home._rows.append(row)
