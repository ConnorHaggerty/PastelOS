"""Services: systemd units (system + user) with start/stop/restart/enable/disable."""
import json

from gi.repository import Adw, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page

STATE_COLOR = {'running': 'mint', 'exited': 'sky', 'dead': 'lavender', 'failed': 'coral', 'waiting': 'lemon', 'auto-restart': 'peach'}


class ServicesPage(Page):
    id = 'services'
    title = 'Services'
    icon = 'system-run-symbolic'
    color = 'lavender'
    category = 'system'
    blurb = 'Background services: start, stop, run at boot'
    keywords = 'systemd, services, daemons, units, start, stop, restart, enable at boot, disable, failed services, background'

    def build(self, c):
        bar = W.box(False, 10)
        self.scope = Adw.ToggleGroup() if hasattr(Adw, 'ToggleGroup') else None
        self.user = Gtk.ToggleButton(label='My services', css_classes=['pill-btn'])
        self.system = Gtk.ToggleButton(label='System services', css_classes=['pill-btn'], group=self.user, active=True)
        self.failed = Gtk.ToggleButton(label='Failed only', css_classes=['pill-btn'])
        self.search = Gtk.SearchEntry(placeholder_text='Filter services…', hexpand=True)
        for w in (self.system, self.user, self.failed, self.search):
            bar.append(w)
        c.append(bar)
        self.summary = W.box(False, 10)
        c.append(self.summary)
        self.lb = Gtk.ListBox(css_classes=['boxed-list'], selection_mode=Gtk.SelectionMode.NONE)
        self.lb.set_filter_func(self._filter)
        self.holder = W.box(True, 0)
        self.holder.append(W.loading('Asking systemd…', 44))
        c.append(self.holder)
        self.search.connect('search-changed', lambda *_: self.lb.invalidate_filter())
        self.failed.connect('toggled', lambda *_: self.lb.invalidate_filter())
        self.system.connect('toggled', lambda *_: self.reload())
        self.reload()

    def _args(self):
        return ['systemctl'] + ([] if self.system.get_active() else ['--user'])

    def reload(self):
        sh.run(self._args() + ['list-units', '--type=service', '--all', '--output=json', '--no-pager'], self._got)

    def _got(self, rc, out, err):
        try:
            units = json.loads(out)
        except ValueError:
            units = []
        ch = self.holder.get_first_child()
        while ch:
            n = ch.get_next_sibling()
            self.holder.remove(ch)
            ch = n
        self.lb.remove_all()
        for w in list(_kids(self.summary)):
            self.summary.remove(w)
        counts = {'running': 0, 'failed': 0, 'other': 0}
        for u in sorted(units, key=lambda u: (u.get('active') != 'failed', u.get('unit'))):
            name = u.get('unit', '')
            sub = u.get('sub', '')
            counts['running' if sub == 'running' else 'failed' if u.get('active') == 'failed' else 'other'] += 1
            row = Adw.ActionRow(title=GLib.markup_escape_text(name.removesuffix('.service')),
                                subtitle=GLib.markup_escape_text(f"{u.get('description', '')} · {u.get('active')}/{sub}"))
            row.unit = u
            row.add_prefix(W.dot(STATE_COLOR.get(sub, 'lavender') if u.get('active') != 'failed' else 'coral'))
            menu = Gtk.MenuButton(icon_name='view-more-symbolic', valign=Gtk.Align.CENTER, css_classes=['flat'])
            pop = Gtk.Popover()
            pb = W.box(True, 2, margin_top=6, margin_bottom=6, margin_start=6, margin_end=6)
            for verb, label in [('start', 'Start'), ('stop', 'Stop'), ('restart', 'Restart'), ('enable', 'Run at boot'), ('disable', "Don't run at boot"), ('status', 'Show status')]:
                b = Gtk.Button(label=label, css_classes=['flat'])
                b.connect('clicked', lambda *_, v=verb, n=name, p=pop: (p.popdown(), self._act(v, n)))
                pb.append(b)
            pop.set_child(pb)
            menu.set_popover(pop)
            if sub == 'running':
                row.add_suffix(W.button(None, lambda n=name: self._act('restart', n), icon='view-refresh-symbolic', tooltip='Restart'))
            row.add_suffix(menu)
            self.lb.append(row)
        self.summary.append(W.stat('Running', counts['running'], 'mint'))
        self.summary.append(W.stat('Failed', counts['failed'], 'coral'))
        self.summary.append(W.stat('Inactive / done', counts['other'], 'lavender'))
        self.holder.append(self.lb)

    def _filter(self, row):
        u = row.unit
        q = self.search.get_text().lower()
        if self.failed.get_active() and u.get('active') != 'failed':
            return False
        return not q or q in u.get('unit', '').lower() or q in u.get('description', '').lower()

    def _act(self, verb, name):
        if verb == 'status':
            def show(rc, out, err):
                dlg = Adw.AlertDialog(heading=name)
                tv = Gtk.TextView(editable=False, monospace=True, wrap_mode=Gtk.WrapMode.WORD_CHAR)
                tv.get_buffer().set_text(out or err)
                sc = Gtk.ScrolledWindow(min_content_height=320, min_content_width=560)
                sc.set_child(tv)
                dlg.set_extra_child(sc)
                dlg.add_response('ok', 'Close')
                dlg.present(self.app.window)
            sh.run(self._args() + ['status', '--no-pager', '-n', '30', name], show)
            return

        def done(rc, out, err):
            self.toast(f'{verb} {name}: ok' if rc == 0 else f'{verb} failed: {(err or out).strip()[:100]}')
            self.reload()
        sh.run(self._args() + [verb, name], done, timeout=90)


def _kids(w):
    c = w.get_first_child()
    while c:
        yield c
        c = c.get_next_sibling()
