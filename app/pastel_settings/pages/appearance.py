"""Personalization: Sqsy theme, GTK/icon/cursor themes, fonts, wallpaper, Pastel Shell and extensions."""
import glob
import os
import shutil
import urllib.parse

from gi.repository import Adw, Gdk, Gio, GLib, Gtk, Pango

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page
from ..tokens import THEMES, VARIANT_ORDER, VARIANT_LABELS, VARIANT_BLURBS, PASTEL_NAMES, PASTELS

IFACE = 'org.gnome.desktop.interface'


class AppearancePage(Page):
    id = 'appearance'
    title = 'Appearance'
    icon = 'applications-graphics-symbolic'
    color = 'lavender'
    category = 'personal'
    blurb = 'The sqsy look: Dark, Light, River or Ink, and your pastel'
    keywords = 'theme, dark mode, light mode, river, ink, sqsy, accent colour, pastel, transparency, blur, style, colors'

    def build(self, c):
        s = gs.get('org.gnome.shell.extensions.sqsy')
        if not s:
            c.append(W.group('Sqsy Theme is not installed', 'Run scripts/install.sh from the Pastel OS folder, then log out and back in.'))
            return
        g = W.group('Variant')
        grid = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, homogeneous=True, max_children_per_line=4, min_children_per_line=2,
                           column_spacing=12, row_spacing=12)
        self._vbtn = {}
        first = None
        for v in VARIANT_ORDER:
            t = THEMES[v]
            card = Gtk.ToggleButton(css_classes=['variant-card'])
            if first:
                card.set_group(first)
            first = first or card
            prev = self._preview(t)
            card.set_child(W.box(True, 8, prev, W.label(VARIANT_LABELS[v], 'tile-title'), W.label(VARIANT_BLURBS[v], 'tile-sub', wrap=True)))
            card.set_active(s.get_string('variant') == v)
            card.connect('toggled', lambda b, v=v: b.get_active() and s.get_string('variant') != v and s.set_string('variant', v))
            self._vbtn[v] = card
            grid.append(card)
        s.connect('changed::variant', lambda *_: self._vbtn[s.get_string('variant')].set_active(True) if s.get_string('variant') in self._vbtn else None)
        g.add(grid)
        c.append(g)

        g = W.group('Accent pastel', 'Used for selections, the active tab, sliders and highlights everywhere.')
        row = W.box(False, 12, margin_top=4, margin_bottom=4)
        self._sw = {}
        firstsw = None
        for n in PASTEL_NAMES:
            b = Gtk.ToggleButton(css_classes=['swatch', 'circular'], tooltip_text=n.title())
            prov = Gtk.CssProvider()
            prov.load_from_string(f'.sw-{n} {{ background: rgb{PASTELS[n]}; }}')
            b.get_style_context().add_provider(prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 2)
            b.add_css_class(f'sw-{n}')
            b.set_size_request(38, 38)
            b.set_halign(Gtk.Align.CENTER)
            if firstsw:
                b.set_group(firstsw)
            firstsw = firstsw or b
            b.set_active(s.get_string('accent') == n)
            b.connect('toggled', lambda b, n=n: b.get_active() and s.get_string('accent') != n and s.set_string('accent', n))
            self._sw[n] = b
            row.append(W.box(True, 4, b, W.label(n.title(), 'faint', xalign=0.5)))
        g.add(row)
        c.append(g)

        g = W.group('Surfaces', 'Lower top-bar opacity lets Blur my Shell show through.')
        g.add(W.scale_row(s, 'panel-opacity', 'Top bar opacity', 0, 1, 0.05, fmt=lambda v: f'{round(v * 100)}%'))
        g.add(W.scale_row(s, 'popup-opacity', 'Menu opacity', 0.5, 1, 0.02, fmt=lambda v: f'{round(v * 100)}%'))
        g.add(W.switch_row(s, 'rainbow-toggles', 'Rainbow quick toggles', 'Each Quick Settings toggle gets its own pastel'))
        c.append(g)

        g = W.group('Apps & system')
        g.add(W.switch_row(s, 'gtk-theming', 'Theme GTK apps', 'Writes sqsy colours for libadwaita and GTK 3 apps (restart apps to see it)'))
        g.add(W.switch_row(s, 'sync-color-scheme', 'Follow with light/dark preference', 'Light variant → light apps, others → dark'))
        g.add(W.switch_row(s, 'quick-toggle', 'Quick Settings switcher'))
        g.add(W.switch_row(IFACE, 'enable-animations', 'Animations'))
        g.add(W.switch_row(IFACE, 'enable-hot-corners', 'Hot corner', 'Top-left corner opens the overview'))
        bms = gs.get('org.gnome.shell.extensions.blur-my-shell.panel')
        if bms:
            g.add(W.switch_row(bms, 'blur', 'Blur my Shell: blur the top bar'))
        c.append(g)

    def _preview(self, t):
        da = Gtk.DrawingArea(content_height=86, hexpand=True)

        def draw(_a, cr, w, h):
            def hexrgb(x):
                x = x.lstrip('#')
                return tuple(int(x[i:i + 2], 16) / 255 for i in (0, 2, 4))

            def rr(x, y, ww, hh, r):
                import math
                cr.new_sub_path()
                cr.arc(x + ww - r, y + r, r, -math.pi / 2, 0)
                cr.arc(x + ww - r, y + hh - r, r, 0, math.pi / 2)
                cr.arc(x + r, y + hh - r, r, math.pi / 2, math.pi)
                cr.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
                cr.close_path()
            cr.set_source_rgb(*hexrgb(t['bg']))
            rr(0, 0, w, h, 14)
            cr.fill()
            cr.set_source_rgb(*hexrgb(t['s2']))
            rr(10, 10, w * 0.55, h - 20, 10)
            cr.fill()
            cr.set_source_rgb(*hexrgb(t['text1']))
            rr(18, 20, w * 0.3, 7, 3.5)
            cr.fill()
            cr.set_source_rgb(*hexrgb(t['text3']))
            rr(18, 34, w * 0.42, 5, 2.5)
            cr.fill()
            for i, n in enumerate(['lavender', 'mint', 'rose', 'peach', 'sky']):
                cr.set_source_rgb(*[v / 255 for v in PASTELS[n]])
                rr(w * 0.62 + (i % 3) * (w * 0.12), 14 + (i // 3) * 30, w * 0.1, 22, 7)
                cr.fill()
        da.set_draw_func(draw)
        return da


def _theme_dirs(sub):
    roots = ['/usr/share/themes', os.path.expanduser('~/.themes'), os.path.expanduser('~/.local/share/themes')]
    return sorted({os.path.basename(os.path.dirname(p)) for r in roots for p in glob.glob(f'{r}/*/{sub}')})


def _icon_dirs():
    roots = ['/usr/share/icons', os.path.expanduser('~/.icons'), os.path.expanduser('~/.local/share/icons')]
    icons, cursors = set(), set()
    for r in roots:
        for d in glob.glob(f'{r}/*'):
            name = os.path.basename(d)
            if os.path.isdir(f'{d}/cursors'):
                cursors.add(name)
            if os.path.exists(f'{d}/index.theme') and any(os.path.isdir(x) for x in glob.glob(f'{d}/*') if not x.endswith('cursors')):
                if name not in ('default', 'hicolor', 'locolor'):
                    icons.add(name)
    return sorted(icons), sorted(cursors)


class ThemesPage(Page):
    id = 'themes'
    title = 'Themes & Cursors'
    icon = 'preferences-desktop-appearance-symbolic'
    color = 'rose'
    category = 'personal'
    blurb = 'Legacy (GTK 3) app themes, icon theme, cursor theme and size'
    keywords = 'GTK theme, legacy theme, gtk3, adw-gtk3, install theme, icon theme, icons, cursor, mouse pointer, cursor size, papirus, adwaita'

    def build(self, c):
        icons, cursors = _icon_dirs()
        gtk = _theme_dirs('gtk-3.0')
        g = W.group('Icons')
        g.add(W.combo_row(IFACE, 'icon-theme', 'Icon theme', [(t, t) for t in icons]))
        c.append(g)
        self._legacy(c, gtk)
        g = W.group('Cursor')
        g.add(W.combo_row(IFACE, 'cursor-theme', 'Cursor theme', [(t, t) for t in cursors]))
        g.add(W.combo_row(IFACE, 'cursor-size', 'Cursor size', [(24, 'Default (24)'), (32, 'Medium (32)'), (48, 'Large (48)'), (64, 'Larger (64)'), (96, 'Largest (96)')]))
        prev = W.box(False, 18, margin_top=6, margin_bottom=6)
        for name in ('default', 'pointer', 'text', 'wait', 'crosshair', 'grab', 'not-allowed'):
            b = Gtk.Button(label=name, css_classes=['pill-btn', 'flat'])
            b.set_cursor(Gdk.Cursor.new_from_name(name, None))
            prev.append(b)
        g.add(W.action_row('Try it', 'Hover each button to see that cursor'))
        g.add(prev)
        c.append(g)


    # ── legacy (GTK 3) themes ──
    THEMES_DIR = os.path.join(GLib.get_user_data_dir(), 'themes')
    ADW_API = 'https://api.github.com/repos/lassekongo83/adw-gtk3/releases/latest'

    def _legacy(self, c, gtk):
        g = W.group('Legacy apps (GTK 3)', 'Older apps (GIMP, Firefox dialogs, LibreOffice, many tools) use a GTK 3 theme. '
                                           'Modern GTK 4 apps follow Appearance; Sqsy colours apply to both when the theme is adw-gtk3.')
        g.add(W.combo_row(IFACE, 'gtk-theme', 'Theme', [(t, t) for t in gtk]))
        cur = gs.get(IFACE).get_string('gtk-theme')
        dark = self.app.style.variant != 'light' if THEMES else True
        want = 'adw-gtk3-dark' if dark else 'adw-gtk3'
        if 'adw-gtk3' not in gtk:
            r = W.action_row('Recommended: adw-gtk3', 'Makes legacy apps look like modern GNOME apps and take on Sqsy colours.',
                             icon='applications-graphics-symbolic', color='lavender')
            r.add_suffix(W.button('Get adw-gtk3', self._get_adw, 'pill-btn', 'suggested-action'))
            g.add(r)
        elif not cur.startswith('adw-gtk3'):
            r = W.action_row('adw-gtk3 is installed', 'Switch legacy apps to it so they match everything else.',
                             icon='applications-graphics-symbolic', color='lavender')
            r.add_suffix(W.button('Use adw-gtk3', lambda: (gs.get(IFACE).set_string('gtk-theme', want), self.refresh()),
                                  'pill-btn', 'suggested-action'))
            g.add(r)
        g.add(W.action_row('Install a theme from a file…', '.tar.gz, .tar.xz or .zip downloaded from a theme site',
                           icon='document-open-symbolic', color='sky', chevron=True, activatable_cb=self._from_file))
        if shutil.which('flatpak'):
            fp = Adw.SwitchRow(title='Let Flatpak apps use these themes',
                               subtitle='Gives Flatpak apps read access to your theme folders',
                               active=self._flatpak_has_themes())
            fp.connect('notify::active', lambda r, _p: self._flatpak_themes(r.get_active()))
            g.add(fp)
        c.append(g)

    def _get_adw(self):
        import json
        import threading
        import urllib.request

        def work():
            try:
                with urllib.request.urlopen(self.ADW_API, timeout=20) as r:
                    rel = json.load(r)
                url = next(a['browser_download_url'] for a in rel['assets'] if a['name'].endswith(('.tar.xz', '.tar.gz')))
                path = os.path.join(GLib.get_tmp_dir(), os.path.basename(url))
                urllib.request.urlretrieve(url, path)
                err = self._extract(path)
                os.unlink(path)
            except Exception as e:  # network / API shape
                err = str(e)[:120]
            GLib.idle_add(lambda: self._got_adw(err))
        self.toast('Downloading adw-gtk3…')
        threading.Thread(target=work, daemon=True).start()

    def _got_adw(self, err):
        if err:
            self.toast(f'Could not install adw-gtk3: {err}')
            return False
        dark = self.app.style.variant != 'light' if THEMES else True
        gs.get(IFACE).set_string('gtk-theme', 'adw-gtk3-dark' if dark else 'adw-gtk3')
        self.toast('adw-gtk3 installed and applied')
        self.refresh()
        return False

    def _extract(self, path):
        """Unpack a theme archive into ~/.local/share/themes. Returns an error string or None."""
        import tarfile
        import tempfile
        import zipfile
        tmp = tempfile.mkdtemp()
        try:
            if zipfile.is_zipfile(path):
                with zipfile.ZipFile(path) as z:
                    for n in z.namelist():
                        if n.startswith('/') or '..' in n.split('/'):
                            return 'archive has unsafe paths'
                    z.extractall(tmp)
            else:
                with tarfile.open(path) as t:
                    t.extractall(tmp, filter='data')
            found = []
            for root, dirs, _ in os.walk(tmp):
                if 'gtk-3.0' in dirs:
                    found.append(root)
                    dirs[:] = []
            if not found:
                return 'no GTK 3 theme inside'
            os.makedirs(self.THEMES_DIR, exist_ok=True)
            for d in found:
                dest = os.path.join(self.THEMES_DIR, os.path.basename(d.rstrip('/')) if d != tmp else os.path.basename(path).split('.')[0])
                shutil.rmtree(dest, ignore_errors=True)
                shutil.copytree(d, dest, symlinks=True)
            return None
        except (OSError, tarfile.TarError, zipfile.BadZipFile) as e:
            return str(e)[:120]
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def _from_file(self):
        fd = Gtk.FileDialog(title='Install a GTK theme')
        flt = Gtk.FileFilter(name='Theme archives')
        for pat in ('*.tar.gz', '*.tgz', '*.tar.xz', '*.tar.bz2', '*.zip'):
            flt.add_pattern(pat)
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(flt)
        fd.set_filters(store)

        def done(d, res):
            try:
                f = d.open_finish(res)
            except GLib.Error:
                return
            err = self._extract(f.get_path())
            self.toast(f'Could not install: {err}' if err else 'Theme installed — pick it above')
            if not err:
                self.refresh()
        fd.open(self.app.window, None, done)

    @staticmethod
    def _flatpak_has_themes():
        rc, out, _ = sh.run_sync(['flatpak', 'override', '--user', '--show'])
        return 'xdg-data/themes' in out

    def _flatpak_themes(self, on):
        args = (['--filesystem=xdg-data/themes:ro', '--filesystem=~/.themes:ro'] if on
                else ['--nofilesystem=xdg-data/themes', '--nofilesystem=~/.themes'])
        sh.run(['flatpak', 'override', '--user'] + args,
               lambda rc, o, e: self.toast(('Flatpak apps can use your themes' if on else 'Flatpak theme access removed')
                                           if rc == 0 else (e or o).strip()[:120]))


class FontsPage(Page):
    id = 'fonts'
    title = 'Fonts'
    icon = 'font-x-generic-symbolic'
    color = 'peach'
    category = 'personal'
    blurb = 'Interface, document and monospace fonts; smoothing'
    keywords = 'font, typeface, text size, antialiasing, hinting, monospace font, terminal font'

    SQSY = {'font-name': 'DM Sans 11', 'document-font-name': 'DM Sans 11', 'monospace-font-name': 'IBM Plex Mono 11'}

    def build(self, c):
        s = gs.get(IFACE)
        self._sqsy(c, s)
        g = W.group('Fonts')
        for key, title in [('font-name', 'Interface'), ('document-font-name', 'Documents'), ('monospace-font-name', 'Monospace')]:
            if not gs.has_key(s, key):
                continue
            row = Adw.ActionRow(title=title)
            btn = Gtk.FontDialogButton(dialog=Gtk.FontDialog(), valign=Gtk.Align.CENTER, use_font=True, use_size=True)
            btn.set_font_desc(Pango.FontDescription.from_string(s.get_string(key)))
            btn.connect('notify::font-desc', lambda b, *_, k=key: s.set_string(k, b.get_font_desc().to_string()))
            row.add_suffix(btn)
            g.add(row)
        g.add(W.scale_row(IFACE, 'text-scaling-factor', 'Size', 0.75, 2.0, 0.05, marks=[1.0], fmt=lambda v: f'{v:.2f}×'))
        c.append(g)
        g = W.group('Rendering')
        g.add(W.combo_row(IFACE, 'font-antialiasing', 'Smoothing', [('grayscale', 'Grayscale (standard)'), ('rgba', 'Subpixel (LCD)'), ('none', 'None')]))
        g.add(W.combo_row(IFACE, 'font-hinting', 'Hinting', [('none', 'None'), ('slight', 'Slight'), ('medium', 'Medium'), ('full', 'Full')]))
        c.append(g)

    @staticmethod
    def _have(family):
        rc, out, _ = sh.run_sync(['fc-list', ':', 'family'])
        return any(family.lower() in line.lower() for line in out.splitlines())

    def _sqsy(self, c, s):
        """Recommend the Sqsy typefaces: DM Sans for the interface, IBM Plex Mono for code
        (Fraunces is already used for headings throughout Pastel OS)."""
        g = W.group('Recommended: Sqsy fonts', 'DM Sans for the interface and documents, IBM Plex Mono for code, '
                                               'Fraunces for headings — the typefaces Pastel OS is designed around.')
        have = self._have('DM Sans') and self._have('IBM Plex Mono')
        using = all(s.get_string(k).split(' ')[0:2] == v.split(' ')[0:2] for k, v in self.SQSY.items() if gs.has_key(s, k))
        prev = W.box(True, 4, css_classes=['card', 'font-prev'])
        prev.append(W.label('Calm settings for a busy machine', 'font-prev-serif'))
        prev.append(W.label('The quick brown fox jumps over the lazy dog — 0123456789', 'font-prev-sans'))
        prev.append(W.label('$ gsettings set org.gnome.desktop.interface font-name', 'font-prev-mono'))
        if not have:
            r = W.action_row('Not installed yet', 'Downloads about 2 MB of open-licence fonts to ~/.local/share/fonts',
                             icon='font-x-generic-symbolic', color='peach')
            r.add_suffix(W.button('Install fonts', self._install, 'pill-btn', 'suggested-action'))
        elif using:
            r = W.action_row('In use', 'Your interface, document and monospace fonts are the Sqsy set.',
                             icon='emblem-ok-symbolic', color='mint')
            r.add_suffix(W.button('Back to defaults', lambda: self._apply(s, None), 'pill-btn'))
        else:
            r = W.action_row('Installed', 'Make them your system fonts? Apps update immediately.', icon='font-x-generic-symbolic',
                             color='peach')
            r.add_suffix(W.button('Use Sqsy fonts', lambda: self._apply(s, self.SQSY), 'pill-btn', 'suggested-action'))
        g.add(r)
        g.add(prev)
        c.append(g)

    def _apply(self, s, fonts):
        for k in self.SQSY:
            if gs.has_key(s, k):
                if fonts:
                    s.set_string(k, fonts[k])
                else:
                    s.reset(k)
        self.toast('Sqsy fonts applied' if fonts else 'Fonts reset to the GNOME defaults')
        self.refresh()

    def _install(self):
        script = os.path.join(os.path.dirname(__file__), '..', '..', '..', 'scripts', 'install-fonts.sh')
        if not os.path.exists(script):
            self.toast('install-fonts.sh not found next to the app')
            return
        self.toast('Downloading fonts…')
        sh.run(['bash', script], lambda rc, o, e: (self.toast('Fonts installed' if rc == 0 else f'Download failed: {(e or o).strip()[-100:]}'),
                                                   self.refresh()), timeout=180)


class WallpaperPage(Page):
    id = 'wallpaper'
    title = 'Wallpaper'
    icon = 'preferences-desktop-wallpaper-symbolic'
    color = 'sky'
    category = 'personal'
    blurb = 'Desktop and lock screen background'
    keywords = 'background, wallpaper, desktop picture, lock screen image'
    DIRS = ['/usr/share/backgrounds', '~/Pictures/Wallpapers', '~/Pictures', '~/.local/share/backgrounds']
    EXTS = ('.jpg', '.jpeg', '.png', '.webp', '.svg', '.jxl', '.avif', '.heic')

    def build(self, c):
        self.bg = gs.get('org.gnome.desktop.background')
        key = 'picture-uri-dark' if THEMES and self.app.style.variant != 'light' else 'picture-uri'
        cur = urllib.parse.unquote(self.bg.get_string(key).removeprefix('file://'))
        g = W.group('Current', suffix=W.button('Choose a picture…', self._choose, 'pill-btn', 'suggested-action', icon='document-open-symbolic'))
        self.pic = Gtk.Picture(content_fit=Gtk.ContentFit.COVER, height_request=240, css_classes=['card'])
        g.add(self.pic)
        g.add(W.combo_row(self.bg, 'picture-options', 'Fit', [('zoom', 'Fill'), ('scaled', 'Fit'), ('centered', 'Centre'), ('stretched', 'Stretch'), ('spanned', 'Span monitors'), ('wallpaper', 'Tile')]))
        c.append(g)
        self._thumb(cur, 1100, 480, self.pic)

        g = W.group('Library', 'Pictures in /usr/share/backgrounds, ~/Pictures and ~/Pictures/Wallpapers')
        fb = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, max_children_per_line=5, min_children_per_line=2,
                         column_spacing=10, row_spacing=10, homogeneous=True)
        files = self._library()
        for f in files:
            b = Gtk.Button(css_classes=['flat'])
            p = Gtk.Picture(content_fit=Gtk.ContentFit.COVER, height_request=96, width_request=150, css_classes=['card'])
            b.set_child(p)
            b.set_tooltip_text(os.path.basename(f))
            b.connect('clicked', lambda *_, f=f: self._set(f))
            fb.append(b)
            self._thumb(f, 300, 190, p)
        if not files:
            g.add(W.action_row('No wallpapers found', 'Put pictures in ~/Pictures/Wallpapers'))
        g.add(fb)
        c.append(g)

    def _library(self):
        out = []
        for d in self.DIRS:
            d = os.path.expanduser(d)
            depth = d.rstrip('/').count('/')
            for root, dirs, names in os.walk(d):
                if root.count('/') - depth >= (1 if d.endswith('/Pictures') else 3):
                    dirs[:] = []
                for n in names:
                    f = os.path.join(root, n)
                    if n.lower().endswith(self.EXTS) and os.path.getsize(f) > 0:
                        out.append(f)
        return sorted(set(out))[:120]

    # Decoding full-size wallpapers (4K JPEG/JXL) on the UI thread and uploading them as textures
    # is what used to take the app down; decode a small copy in a worker instead.
    def _thumb(self, path, w, h, picture):
        if not path or not os.path.isfile(path) or os.path.getsize(path) == 0:
            return
        import threading
        from gi.repository import GdkPixbuf

        def work():
            try:
                pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(path, w, h, True)
            except GLib.Error:
                return
            GLib.idle_add(lambda: (picture.set_paintable(Gdk.Texture.new_for_pixbuf(pb)), False)[1])
        threading.Thread(target=work, daemon=True).start()

    def _set(self, path):
        uri = Gio.File.new_for_path(path).get_uri()
        self.bg.set_string('picture-uri', uri)
        self.bg.set_string('picture-uri-dark', uri)
        ss = gs.get('org.gnome.desktop.screensaver')
        if gs.has_key(ss, 'picture-uri'):
            ss.set_string('picture-uri', uri)
        self._thumb(path, 1100, 480, self.pic)
        self.toast('Wallpaper set')

    def _choose(self):
        fd = Gtk.FileDialog(title='Choose a wallpaper')
        flt = Gtk.FileFilter()
        flt.add_pixbuf_formats()
        flt.set_name('Images')
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(flt)
        fd.set_filters(store)
        fd.open(self.app.window, None, lambda d, r: self._picked(d, r))

    def _picked(self, d, res):
        try:
            f = d.open_finish(res)
        except GLib.Error:
            return
        if f and f.get_path():
            self._set(f.get_path())


DROP_TABS = [('dashboard', 'Dashboard', 'view-grid-symbolic'), ('media', 'Media', 'audio-x-generic-symbolic'),
             ('performance', 'Performance', 'power-profile-performance-symbolic'), ('weather', 'Weather', 'weather-few-clouds-symbolic'),
             ('calendar', 'Calendar', 'x-office-calendar-symbolic'), ('timer', 'Timer', 'alarm-symbolic'),
             ('reminders', 'Reminders', 'checkbox-checked-symbolic'), ('agents', 'Agents', 'system-run-symbolic')]


class PastelShellPage(Page):
    id = 'shell'
    title = 'Pastel Shell'
    icon = 'view-reveal-symbolic'
    color = 'mint'
    category = 'personal'
    blurb = 'The bar, screen border and panels, the dashboard tabs, and weather'
    keywords = 'pastel drop, top bar, clock, dropdown, calendar, timer, reminders, agents, performance, quick settings, animations, panel'

    def build(self, c):
        s = gs.get('org.gnome.shell.extensions.pastel-drop')
        if not s:
            c.append(W.group('Pastel Shell is not installed', 'Run scripts/install.sh, log out and back in, then enable it.'))
            return
        g = W.group('Dashboard tabs', 'Choose which tabs the dashboard shows and their order. Alt+1…8 jumps straight to one; Ctrl+Tab cycles.')
        self.s = s
        self.pg = g
        g._rows = []
        c.append(g)
        self._render()
        g = W.group('Behaviour')
        g.add(W.combo_row(s, 'default-tab', 'Opens on', [(t[0], t[1]) for t in DROP_TABS]))
        g.add(W.switch_row(s, 'fluid-quick-settings', 'Fluid Quick Settings', 'Spring motion for the Quick Settings menu'))
        g.add(W.switch_row(s, 'snappy-page-switch', 'Snappy page switching', 'Quicker tab changes than Caelestia’s default'))
        g.add(W.switch_row(s, 'hover-open', 'Open panels on hover', 'Touch the top edge, right edge or bottom right corner. Off: drag from the edge instead'))
        g.add(W.switch_row(s, 'super-launcher', 'Super opens the launcher', 'Press it again for the overview'))
        g.add(W.switch_row(s, 'screen-frame', 'Border on other monitors', 'The main monitor always has it, together with the bar'))
        g.add(W.combo_row(s, 'fallback-opacity', 'Surface without Blur my Shell', [('solid', 'Solid (fully opaque)'), ('tint', 'Tinted (95% opaque)')]))
        g.add(W.entry_row('Shortcut to open the dashboard', ' '.join(s.get_strv('toggle-drop')), lambda t: s.set_strv('toggle-drop', t.split())))
        g.add(W.combo_row(s, 'variant', 'Colours', [('auto', 'Follow Sqsy theme'), ('dark', 'Dark'), ('light', 'Light'), ('river', 'River'), ('ink', 'Ink')]))
        c.append(g)
        g = W.group('Weather', 'The place is sent to open-meteo.com. Leave it empty and nothing is requested.')
        g.add(W.entry_row('Town or city', s.get_string('weather-location'), lambda t: s.set_string('weather-location', t.strip())))
        g.add(W.combo_row(s, 'weather-units', 'Units', [('celsius', 'Celsius, km/h'), ('fahrenheit', 'Fahrenheit, mph')]))
        c.append(g)
        g = W.group('Calendar sync', 'Extra calendars merged into the dashboard’s Calendar page, next to GNOME Online Accounts / Evolution events.')
        self.calg = g
        self.cal_rows = []
        g.add(W.switch_row(s, 'calendar-sync-enabled', 'Sync external calendars'))
        g.add(W.info_row('Google Calendar', 'Signed into GNOME Online Accounts it syncs automatically; or paste its secret iCal address: Google Calendar → ⋮ → Settings → your calendar → Integrate calendar → Secret address.'))
        self._render_cal()
        g.add(W.entry_row('Add ICS feed URL', '', lambda t: self._add_cal_url(t)))
        g.add(W.action_row('Local calendar file', None, suffix=W.button('Choose .ics…', lambda: self._choose_ics())))
        g.add(W.combo_row(s, 'calendar-refresh-minutes', 'Refresh feeds', [(5, 'Every 5 minutes'), (15, 'Every 15 minutes'), (30, 'Every 30 minutes'), (60, 'Every hour')]))
        g.add(W.info_row('Feed folder', os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'calendars'), copy=True))
        c.append(g)
        g = W.group('Agents feed', 'Any script can show progress in the Agents page by writing JSON.')
        g.add(W.info_row('Folder', os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'jobs'), copy=True))
        g.add(W.info_row('Format', '{"id":"build","title":"Build","agent":"ci","status":"running","progress":0.4,"updated":<unix>}', copy=True))
        c.append(g)

    def _render(self):
        for r in self.pg._rows:
            self.pg.remove(r)
        self.pg._rows = []
        on = self.s.get_strv('tabs')
        order = on + [t[0] for t in DROP_TABS if t[0] not in on]
        meta = {t[0]: t for t in DROP_TABS}
        for i, tid in enumerate(order):
            if tid not in meta:
                continue
            _, name, icon = meta[tid]
            row = Adw.SwitchRow(title=name, active=tid in on)
            row.add_prefix(W.icon_chip(icon, 'mint' if tid in on else 'lavender'))
            if tid in on and on.index(tid) > 0:
                up = W.button(None, lambda tid=tid: self._move(tid, -1), icon='go-up-symbolic', tooltip='Move earlier')
                row.add_suffix(up)
            if tid in on and on.index(tid) < len(on) - 1:
                down = W.button(None, lambda tid=tid: self._move(tid, 1), icon='go-down-symbolic', tooltip='Move later')
                row.add_suffix(down)
            row.connect('notify::active', lambda r, *_, tid=tid: self._toggle(tid, r.get_active()))
            self.pg.add(row)
            self.pg._rows.append(row)

    def _toggle(self, tid, active):
        cur = self.s.get_strv('tabs')
        if active and tid not in cur:
            cur.append(tid)
        elif not active and tid in cur and len(cur) > 1:
            cur.remove(tid)
        self.s.set_strv('tabs', cur)
        GLib.idle_add(lambda: (self._render(), False)[1])

    def _move(self, tid, d):
        cur = self.s.get_strv('tabs')
        i = cur.index(tid)
        j = i + d
        if i < 0 or j < 0 or j >= len(cur):
            return
        cur[i], cur[j] = cur[j], cur[i]
        self.s.set_strv('tabs', cur)
        self._render()

    def _render_cal(self):
        for r in self.cal_rows:
            self.calg.remove(r)
        self.cal_rows = []
        for url in self.s.get_strv('calendar-urls'):
            host = urllib.parse.urlparse(url).netloc
            row = W.action_row(host or 'ICS feed', url, suffix=W.button(None, lambda u=url: self._del_cal('calendar-urls', u), icon='user-trash-symbolic', tooltip='Remove feed'))
            self.calg.add(row)
            self.cal_rows.append(row)
        for path in self.s.get_strv('calendar-files'):
            row = W.action_row(os.path.basename(path), path, suffix=W.button(None, lambda p=path: self._del_cal('calendar-files', p), icon='user-trash-symbolic', tooltip='Remove file'))
            self.calg.add(row)
            self.cal_rows.append(row)

    def _del_cal(self, key, value):
        self.s.set_strv(key, [v for v in self.s.get_strv(key) if v != value])
        self._render_cal()

    def _add_cal_url(self, text):
        url = (text or '').strip()
        if url and url not in self.s.get_strv('calendar-urls'):
            self.s.set_strv('calendar-urls', [*self.s.get_strv('calendar-urls'), url])
            self._render_cal()

    def _choose_ics(self):
        fd = Gtk.FileDialog(title='Choose a calendar (.ics) file')
        flt = Gtk.FileFilter()
        flt.add_mime_type('text/calendar')
        flt.set_name('iCalendar')
        store = Gio.ListStore.new(Gtk.FileFilter)
        store.append(flt)
        fd.set_filters(store)
        fd.open(self.app.window, None, lambda d, r: self._picked_ics(d, r))

    def _picked_ics(self, d, res):
        try:
            f = d.open_finish(res)
        except GLib.Error:
            return
        if f and f.get_path() and f.get_path() not in self.s.get_strv('calendar-files'):
            self.s.set_strv('calendar-files', [*self.s.get_strv('calendar-files'), f.get_path()])
            self._render_cal()


class ExtensionsPage(Page):
    id = 'extensions'
    title = 'Extensions'
    icon = 'application-x-addon-symbolic'
    color = 'coral'
    category = 'shell-ext'
    blurb = 'Turn GNOME Shell extensions on and off, open their settings'
    keywords = 'extensions, add-ons, plugins, gnome shell extensions, blur my shell, dash to dock'

    def build(self, c):
        try:
            self.proxy = Gio.DBusProxy.new_for_bus_sync(Gio.BusType.SESSION, Gio.DBusProxyFlags.NONE, None, 'org.gnome.Shell.Extensions',
                                                        '/org/gnome/Shell/Extensions', 'org.gnome.Shell.Extensions', None)
            exts = self.proxy.call_sync('ListExtensions', None, Gio.DBusCallFlags.NONE, 5000, None).unpack()[0]
        except GLib.Error as e:
            c.append(W.group('GNOME Shell is not reachable', e.message))
            return
        g = W.group('Global')
        g.add(W.switch_row('org.gnome.shell', 'disable-user-extensions', 'Use extensions', invert=True))
        c.append(g)
        mine = sorted(exts.values(), key=lambda e: (not e['uuid'].endswith('@pastel-os'), e.get('name', '').lower()))
        g = W.group(f'Installed ({len(mine)})')
        for e in mine:
            state = int(e.get('state', 0))
            err = e.get('error')
            sub = (e.get('description') or '').split('\n')[0][:110]
            if err:
                sub = f'Error: {err}'
            row = Adw.ActionRow(title=GLib.markup_escape_text(e.get('name', e['uuid'])), subtitle=GLib.markup_escape_text(sub))
            row.add_prefix(W.icon_chip('application-x-addon-symbolic', 'mint' if e['uuid'].endswith('@pastel-os') else 'coral' if err else 'lavender'))
            if e.get('hasPrefs'):
                row.add_suffix(W.button(None, lambda u=e['uuid']: self.proxy.call('LaunchExtensionPrefs', GLib.Variant('(s)', (u,)), 0, -1, None, None),
                                        icon='emblem-system-symbolic' if Gtk.IconTheme.get_for_display(Gdk.Display.get_default()).has_icon('emblem-system-symbolic') else 'preferences-system-symbolic', tooltip='Settings'))
            sw = Gtk.Switch(active=state == 1 or bool(e.get('enabled')), valign=Gtk.Align.CENTER)
            sw.connect('state-set', lambda s, on, u=e['uuid']: self._set(u, on) or False)
            row.add_suffix(sw)
            g.add(row)
        c.append(g)

    def _set(self, uuid, on):
        try:
            self.proxy.call_sync('EnableExtension' if on else 'DisableExtension', GLib.Variant('(s)', (uuid,)), Gio.DBusCallFlags.NONE, 5000, None)
        except GLib.Error as e:
            self.toast(e.message[:100])
