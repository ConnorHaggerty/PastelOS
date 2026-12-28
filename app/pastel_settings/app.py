"""Pastel Settings: the Pastel OS control panel."""
import os
import sys
import time

import gi

gi.require_version('Gtk', '4.0')
gi.require_version('Adw', '1')
gi.require_version('Gdk', '4.0')
gi.require_version('Graphene', '1.0')
gi.require_version('Pango', '1.0')
from gi.repository import Adw, Gdk, Gio, GLib, Graphene, Gtk  # noqa: E402

from . import APP_ID, VERSION  # noqa: E402
from .style import StyleManager  # noqa: E402
from . import widgets as W  # noqa: E402
from .pages import CATEGORIES, PAGE_CLASSES  # noqa: E402


class Window(Adw.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title='Pastel Settings', default_width=1240, default_height=820)
        self.app = app
        self.set_size_request(760, 520)
        self.toasts = Adw.ToastOverlay()
        self.split = Adw.NavigationSplitView(min_sidebar_width=250, max_sidebar_width=290, sidebar_width_fraction=0.24)
        self.toasts.set_child(self.split)
        self.set_content(self.toasts)

        # narrow windows collapse the sidebar like a phone
        bp = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 820sp'))
        bp.add_setter(self.split, 'collapsed', True)
        self.add_breakpoint(bp)

        self.split.set_sidebar(self._build_sidebar())
        self.nav = Adw.NavigationView()
        self.content_page = Adw.NavigationPage(title='Home', child=self.nav)
        self.split.set_content(self.content_page)

        key = Gtk.EventControllerKey()
        key.connect('key-pressed', self._on_key)
        self.add_controller(key)

    # ── sidebar ──
    def _build_sidebar(self):
        tv = Adw.ToolbarView()
        hb = Adw.HeaderBar(show_title=True)
        brand = W.box(False, 10, W.logo(26), W.label('Pastel Settings', 'brand-title'))
        hb.set_title_widget(brand)
        tv.add_top_bar(hb)

        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6, css_classes=['pastel-sidebar'])
        self.search = Gtk.SearchEntry(placeholder_text='Search every setting…', margin_start=12, margin_end=12, margin_top=4,
                                      css_classes=['search-entry-big'])
        self.search.connect('search-changed', self._on_search)
        self.search.connect('activate', self._on_search_activate)
        body.append(self.search)

        scroll = Gtk.ScrolledWindow(vexpand=True, hscrollbar_policy=Gtk.PolicyType.NEVER)
        self.side = Gtk.ListBox(css_classes=['navigation-sidebar'], selection_mode=Gtk.SelectionMode.SINGLE)
        self.side.set_header_func(self._side_header)
        self._rows = {}
        for cid, name, icon, color in [('home', 'Home', 'go-home-symbolic', 'sky')] + CATEGORIES:
            row = Gtk.ListBoxRow()
            row.cid = cid
            row.set_child(W.box(False, 12, W.icon_chip(icon, color), W.label(name, 'side-label')))
            self.side.append(row)
            self._rows[cid] = row
        self.side.connect('row-activated', lambda _l, row: self.open_category(row.cid))
        scroll.set_child(self.side)
        body.append(scroll)
        foot = W.box(False, 8, W.label(f'Pastel OS · v{VERSION}', 'faint', xalign=0), margin_start=18, margin_bottom=12)
        body.append(foot)
        tv.set_content(body)
        return Adw.NavigationPage(title='Pastel Settings', child=tv)

    def _side_header(self, row, before):
        if before is not None and before.cid == 'home':
            row.set_header(W.label('CATEGORIES', 'side-section'))
        else:
            row.set_header(None)

    # ── navigation ──
    def _root(self, page):
        self.nav.replace([page])
        self.content_page.set_title(page.get_title())
        self.split.set_show_content(True)

    def _wrap(self, title, child, tag=None):
        tv = Adw.ToolbarView()
        tv.add_top_bar(Adw.HeaderBar())
        tv.set_content(child)
        return Adw.NavigationPage(title=title, child=tv, tag=tag or title)

    def open_category(self, cid):
        row = self._rows.get(cid)
        if row and self.side.get_selected_row() is not row:
            self.side.select_row(row)
        if cid == 'home':
            self._root(self._wrap('Home', self.app.home_view(), 'home'))
        else:
            self._root(self._wrap(dict((c[0], c[1]) for c in CATEGORIES)[cid], self.app.category_view(cid), cid))

    def open_page(self, pid, push=True):
        page = self.app.pages.get(pid)
        if not page:
            return
        # already on the stack: just go back to it
        for p in list(self.nav.get_navigation_stack()):
            if p.get_tag() == pid:
                self.nav.pop_to_tag(pid)
                self.split.set_show_content(True)
                return
        if not push or self.nav.get_visible_page() is None:
            self.open_category(page.category)
        # a page widget can only live in one NavigationPage: detach it from any old one first
        old = page.widget.get_parent()
        if isinstance(old, Adw.ToolbarView):
            old.set_content(None)
        self.nav.push(self._wrap(page.title, page.widget, pid))
        self.split.set_show_content(True)

    def toast(self, text, timeout=3):
        self.toasts.add_toast(Adw.Toast(title=GLib.markup_escape_text(text), timeout=timeout))

    # ── search ──
    def _on_search(self, entry):
        q = entry.get_text().strip()
        if not q:
            self.open_category('home')
            return
        self.side.unselect_all()
        self._root(self._wrap(f'Search: {q}', self.app.search_view(q), 'search'))

    def _on_search_activate(self, entry):
        hits = self.app.search(entry.get_text().strip())
        if hits:
            self.open_page(hits[0].id)

    def _on_key(self, _c, keyval, _code, state):
        if state & Gdk.ModifierType.CONTROL_MASK and keyval in (Gdk.KEY_f, Gdk.KEY_k):
            self.search.grab_focus()
            return True
        if keyval == Gdk.KEY_Escape and self.search.get_text():
            self.search.set_text('')
            return True
        return False


class App(Adw.Application):
    def __init__(self):
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.HANDLES_COMMAND_LINE)
        self.add_main_option('page', 0, GLib.OptionFlags.NONE, GLib.OptionArg.STRING, 'Open a page by id', 'ID')
        self.add_main_option('screenshot', 0, GLib.OptionFlags.NONE, GLib.OptionArg.STRING, 'Save a PNG and quit (testing)', 'PATH')
        self.add_main_option('list-pages', 0, GLib.OptionFlags.NONE, GLib.OptionArg.NONE, 'Print page ids', None)
        self.window = None
        self.pages = {}

    def do_command_line(self, cmd):
        opts = cmd.get_options_dict().end().unpack()
        if opts.get('list-pages'):
            for cls in PAGE_CLASSES:
                print(f'{cls.id:16} {cls.category:10} {cls.title}')
            return 0
        self.activate()
        if opts.get('page'):
            pid, _, sub = opts['page'].partition(':')
            if pid not in self.pages and any(c[0] == pid for c in CATEGORIES):
                self.window.open_category(pid)
            self.window.open_page(pid, push=False)
            if sub and hasattr(self.pages.get(pid), 'open_sub'):
                GLib.timeout_add(400, lambda: (self.pages[pid].open_sub(sub), False)[1])
        if opts.get('screenshot'):
            GLib.timeout_add(float(os.environ.get('PASTEL_SHOT_DELAY', '3500')), self._screenshot, opts['screenshot'])
        return 0

    def do_activate(self):
        if not self.window:
            self.style = StyleManager()
            self.pages = {cls.id: cls(self) for cls in PAGE_CLASSES}
            self.window = Window(self)
            self.window.open_category('home')
        self.window.present()

    # ── views ──
    def search(self, q):
        q = q.lower()
        words = q.split()
        scored = []
        for p in self.pages.values():
            hay = f'{p.title} {p.blurb} {p.keywords}'.lower()
            if all(w in hay for w in words):
                scored.append((0 if p.title.lower().startswith(q) else 1 if q in p.title.lower() else 2, p.title, p))
        return [s[2] for s in sorted(scored, key=lambda s: s[:2])]

    def search_view(self, q):
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
        clamp = Adw.Clamp(maximum_size=820)
        col = W.box(True, 16, margin_top=24, margin_start=22, margin_end=22, margin_bottom=24)
        hits = self.search(q)
        col.append(W.label(f'{len(hits)} result{"s" if len(hits) != 1 else ""} for “{q}”', 'title-l'))
        if hits:
            lb = Gtk.ListBox(css_classes=['boxed-list'], selection_mode=Gtk.SelectionMode.NONE)
            for p in hits:
                cat = dict((c[0], c[1]) for c in CATEGORIES).get(p.category, '')
                lb.append(W.action_row(p.title, f'{cat} · {p.blurb}', p.icon, p.color, chevron=True,
                                       activatable_cb=lambda pid=p.id: self.window.open_page(pid)))
            col.append(lb)
        else:
            col.append(W.label('Nothing matched. Try “ip address”, “cursor”, “microphone” or “startup”.', 'muted'))
        clamp.set_child(col)
        scroll.set_child(clamp)
        return scroll

    def _tile(self, title, sub, icon, color, on_click, links=()):
        btn = Gtk.Button(css_classes=['tile', f'tile-{color}', 'flat'], hexpand=True)
        inner = W.box(True, 10)
        top = W.box(False, 12)
        img = Gtk.Image.new_from_icon_name(icon)
        img.set_pixel_size(22)
        img.add_css_class('tile-icon')
        top.append(img)
        top.append(W.box(True, 2, W.label(title, 'tile-title', ellipsize=True), W.label(sub, 'tile-sub', wrap=True), valign=Gtk.Align.CENTER, hexpand=True))
        inner.append(top)
        if links:
            lk = W.box(True, 0, margin_start=4)
            for text in links[:4]:
                lk.append(W.label(f'·  {text}', 'tile-link', ellipsize=True))
            inner.append(lk)
        btn.set_child(inner)
        btn.connect('clicked', lambda *_: on_click())
        return btn

    def _grid(self, tiles, min_cols=1, max_cols=3):
        fb = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, homogeneous=True, column_spacing=14, row_spacing=14,
                         min_children_per_line=min_cols, max_children_per_line=max_cols)
        for t in tiles:
            fb.append(t)
        return fb

    def category_view(self, cid):
        """Control-panel style: one clean row per area, its title and summary on the left, and a few
        quick links underneath that jump straight into it."""
        name, icon, color = next((c[1], c[2], c[3]) for c in CATEGORIES if c[0] == cid)
        pages = [p for p in self.pages.values() if p.category == cid]
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
        clamp = Adw.Clamp(maximum_size=900)
        col = W.box(True, 18, margin_top=18, margin_start=22, margin_end=22, margin_bottom=30)
        col.append(W.hero(name, f'{len(pages)} areas', icon, color))
        lb = Gtk.ListBox(css_classes=['boxed-list', 'cat-list'], selection_mode=Gtk.SelectionMode.NONE)
        for p in pages:
            lb.append(self._cat_row(p))
        lb.connect('row-activated', lambda _lb, row: self.window.open_page(row.pid))
        col.append(lb)
        clamp.set_child(col)
        scroll.set_child(clamp)
        return scroll

    def _cat_row(self, p):
        row = Gtk.ListBoxRow(activatable=True, css_classes=['cat-row'])
        row.pid = p.id
        h = W.box(False, 14, margin_top=12, margin_bottom=12, margin_start=14, margin_end=12)
        h.append(W.icon_chip(p.icon, p.color, 'cat-icon', 18))
        txt = W.box(True, 3, hexpand=True, valign=Gtk.Align.CENTER)
        txt.append(W.label(p.title, 'cat-title'))
        txt.append(W.label(p.blurb, 'cat-sub', wrap=True))
        links = getattr(p, 'links', None) or [k.strip().capitalize() for k in p.keywords.split(',')[:3] if k.strip()]
        if links:
            lk = W.box(False, 4, margin_top=4)
            for text in links[:4]:
                b = Gtk.Button(label=text, css_classes=['flat', 'cat-link'])
                b.connect('clicked', lambda *_, pid=p.id: self.window.open_page(pid))
                lk.append(b)
            txt.append(lk)
        h.append(txt)
        h.append(Gtk.Image(icon_name='go-next-symbolic', css_classes=['dim-label'], valign=Gtk.Align.CENTER))
        row.set_child(h)
        return row

    def home_view(self):
        from .pages.home import build_home
        return build_home(self)

    # ── test hook ──
    def _screenshot(self, path):
        w = self.window
        frac = os.environ.get('PASTEL_SHOT_SCROLL')
        if frac and not getattr(self, '_scrolled', False):
            # testing aid: scroll every visible page to a fraction of its height, then shoot
            self._scrolled = True
            stack = [w]
            while stack:
                x = stack.pop()
                if isinstance(x, Gtk.ScrolledWindow) and x.get_mapped():
                    a = x.get_vadjustment()
                    a.set_value((a.get_upper() - a.get_page_size()) * float(frac))
                c = x.get_first_child()
                while c:
                    stack.append(c)
                    c = c.get_next_sibling()
            GLib.timeout_add(400, self._screenshot, path)
            return False
        width, height = w.get_width(), w.get_height()
        paintable = Gtk.WidgetPaintable.new(w)
        snap = Gtk.Snapshot()
        paintable.snapshot(snap, width, height)
        node = snap.to_node()
        if node is None:
            print('screenshot: empty node', file=sys.stderr)
        else:
            tex = w.get_native().get_renderer().render_texture(node, Graphene.Rect().init(0, 0, width, height))
            tex.save_to_png(path)
            print(f'screenshot saved {path}')
        self.quit()
        return False


def main(argv):
    # native crashes (GTK/GSK/loaders) leave a trace instead of vanishing silently
    import faulthandler
    log = os.path.join(GLib.get_user_cache_dir(), 'pastel-os', 'pastel-settings-crash.log')
    os.makedirs(os.path.dirname(log), exist_ok=True)
    faulthandler.enable(open(log, 'a'))
    Adw.init()
    return App().run(argv)
