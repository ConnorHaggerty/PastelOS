from gi.repository import Adw, Gio, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page


class UpdatesPage(Page):
    id = 'updates'
    title = 'Updates'
    icon = 'software-update-available-symbolic'
    color = 'peach'
    category = 'system'
    blurb = 'Pending package and app updates'
    keywords = 'update, upgrade, apt, flatpak, packages, security updates, software'

    def build(self, c):
        self.g = W.group('Available updates', suffix=W.button('Check', self.check, 'pill-btn', 'flat', icon='view-refresh-symbolic'))
        self.g._rows = []
        c.append(self.g)
        g = W.group('Install')
        g.add(W.action_row('Open Software', 'Review and install updates with GNOME Software', 'system-software-install-symbolic', 'peach',
                           suffix=W.button('Open', lambda: sh.run(['gnome-software', '--mode=updates']), 'pill-btn')))
        g.add(W.action_row('Upgrade everything now', 'Runs apt full-upgrade and flatpak update (asks for your password)', 'software-update-available-symbolic', 'coral',
                           suffix=W.button('Upgrade', self._upgrade, 'pill-btn', 'suggested-action')))
        g.add(W.switch_row('org.gnome.software', 'download-updates', 'Download updates automatically'))
        c.append(g)
        self.check()

    def check(self):
        for r in self.g._rows:
            self.g.remove(r)
        self.g._rows = [W.loading('Checking…', 40)]
        self.g.add(self.g._rows[0])

        def work():
            apt = sh.run_sync(['apt', 'list', '--upgradable'], timeout=60)[1] if sh.have('apt') else ''
            pk = [l.split('/')[0] for l in apt.splitlines() if '/' in l and 'Listing' not in l]
            fp = sh.run_sync(['flatpak', 'remote-ls', '--updates', '--columns=application'], timeout=60)[1].split() if sh.have('flatpak') else []
            return pk, fp
        sh.in_thread(work, self._got)

    def _got(self, res):
        for r in self.g._rows:
            self.g.remove(r)
        self.g._rows = []
        if isinstance(res, Exception):
            return
        pk, fp = res
        stats = W.box(False, 10)
        stats.append(W.stat('System packages', len(pk), 'peach'))
        stats.append(W.stat('Flatpak apps', len(fp), 'sky'))
        self.g.add(stats)
        self.g._rows.append(stats)
        if pk:
            exp = Adw.ExpanderRow(title='Packages', subtitle=', '.join(pk[:6]) + (' …' if len(pk) > 6 else ''))
            for p in pk[:200]:
                exp.add_row(Adw.ActionRow(title=GLib.markup_escape_text(p)))
            self.g.add(exp)
            self.g._rows.append(exp)

    def _upgrade(self):
        term = next((t for t in ('kgx', 'gnome-terminal', 'ptyxis', 'x-terminal-emulator') if sh.have(t)), None)
        cmd = 'sudo apt update && sudo apt full-upgrade; command -v flatpak >/dev/null && flatpak update; read -p "Done. Press Enter…"'
        if term == 'gnome-terminal':
            sh.run([term, '--', 'bash', '-c', cmd])
        elif term:
            sh.run([term, '-e', 'bash', '-c', cmd])
        else:
            self.toast('No terminal found')
