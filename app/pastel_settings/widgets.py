"""Reusable pieces: the pixel spinner, gsettings-bound rows, hero banners, tiles and the page base."""
import math
import os
import re

import cairo  # noqa: F401  (pycairo backs the DrawingArea context)
from gi.repository import Adw, Gdk, Gio, GLib, Gtk, Pango

from . import gs

DATA = os.path.join(os.path.dirname(__file__), 'data')
LOGO = os.path.join(DATA, 'pastel-os-logo.svg')


# ── loading spinner: the Pastel OS pixel ring, animated natively ───────────────
class PixelSpinner(Gtk.DrawingArea):
    """Renders pastel-os-spinner-*.svg's pixels and runs its CSS 'chase' keyframes in GTK."""
    _cache = {}

    def __init__(self, size=48, kind='ring'):
        super().__init__()
        self.set_content_width(size)
        self.set_content_height(size)
        self.set_halign(Gtk.Align.CENTER)
        self.set_valign(Gtk.Align.CENTER)
        self._rects, self._vb, self._dur = self._load(kind)
        self._t0 = None
        self.set_draw_func(self._draw)
        self._tick = self.add_tick_callback(self._on_tick)

    @classmethod
    def _load(cls, kind):
        if kind in cls._cache:
            return cls._cache[kind]
        svg = open(os.path.join(DATA, f'pastel-os-spinner-{kind}.svg')).read()
        vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
        dur = float((re.search(r'animation:\s*\w+\s+([\d.]+)s', svg) or [None, '1.4'])[1])
        rects = []
        for m in re.finditer(r'<rect class="px"([^>]*)/>', svg):
            a = dict(re.findall(r'([\w-]+)="([^"]*)"', m.group(1)))
            delay = float((re.search(r'animation-delay:\s*(-?[\d.]+)s', a.get('style', '')) or [0, 0])[1])
            col = a.get('fill', '#ffffff').lstrip('#')
            rects.append((float(a['x']), float(a['y']), float(a['width']), float(a['height']), float(a.get('rx', 0)),
                          tuple(int(col[i:i + 2], 16) / 255 for i in (0, 2, 4)), delay))
        cls._cache[kind] = (rects, vb, dur)
        return cls._cache[kind]

    def _on_tick(self, widget, clock):
        t = clock.get_frame_time() / 1e6
        if self._t0 is None:
            self._t0 = t
        self._now = t - self._t0
        self.queue_draw()
        return GLib.SOURCE_CONTINUE

    def _draw(self, area, cr, w, h):
        vx, vy, vw, vh = self._vb
        s = min(w / vw, h / vh)
        cr.translate((w - vw * s) / 2 - vx * s, (h - vh * s) / 2 - vy * s)
        cr.scale(s, s)
        now = getattr(self, '_now', 0)
        reduce = not Gtk.Settings.get_default().props.gtk_enable_animations
        for x, y, rw, rh, rx, (r, g, b), delay in self._rects:
            if reduce:
                op = 0.4 + 0.6 * (0.5 + 0.5 * math.sin(now * 2 * math.pi / 2.4))
            else:
                p = ((now - delay) % self._dur) / self._dur
                op = 1 - (1 - 0.16) * (p / 0.38) if p < 0.38 else 0.16
            cr.set_source_rgba(r, g, b, op)
            cr.new_sub_path()
            cr.arc(x + rw - rx, y + rx, rx, -math.pi / 2, 0)
            cr.arc(x + rw - rx, y + rh - rx, rx, 0, math.pi / 2)
            cr.arc(x + rx, y + rh - rx, rx, math.pi / 2, math.pi)
            cr.arc(x + rx, y + rx, rx, math.pi, 3 * math.pi / 2)
            cr.close_path()
            cr.fill()


def loading(text='Loading…', size=56):
    box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, valign=Gtk.Align.CENTER, halign=Gtk.Align.CENTER,
                  margin_top=24, margin_bottom=24)
    box.append(PixelSpinner(size))
    lab = Gtk.Label(label=text, css_classes=['faint'])
    box.append(lab)
    return box


def logo(size=64):
    img = Gtk.Image.new_from_file(LOGO)
    img.set_pixel_size(size)
    img.set_valign(Gtk.Align.CENTER)
    return img


# ── simple builders ─────────────────────────────────────────────────────────────
def label(text, *classes, xalign=0, wrap=False, ellipsize=False, selectable=False):
    lab = Gtk.Label(label=text, xalign=xalign, css_classes=list(classes), selectable=selectable)
    if wrap:
        lab.set_wrap(True)
        lab.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
    if ellipsize:
        lab.set_ellipsize(Pango.EllipsizeMode.END)
    return lab


def box(vertical=True, spacing=8, *children, **kw):
    b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL if vertical else Gtk.Orientation.HORIZONTAL, spacing=spacing, **kw)
    for c in children:
        b.append(c)
    return b


def icon_chip(icon, color, cls='side-icon', size=16):
    img = Gtk.Image.new_from_icon_name(icon)
    img.set_pixel_size(size)
    img.add_css_class(cls)
    img.add_css_class(f'side-{color}')
    img.set_valign(Gtk.Align.CENTER)
    return img


def chip(text, color='lavender'):
    return Gtk.Label(label=text, css_classes=['chip', f'chip-{color}'], valign=Gtk.Align.CENTER)


def dot(color):
    d = Gtk.Box(css_classes=[f'dot-{color}'], valign=Gtk.Align.CENTER, halign=Gtk.Align.CENTER)
    return d


def group(title=None, description=None, suffix=None):
    g = Adw.PreferencesGroup()
    if title:
        g.set_title(GLib.markup_escape_text(title))
    if description:
        g.set_description(GLib.markup_escape_text(description))
    if suffix:
        g.set_header_suffix(suffix)
    return g


def button(text, cb=None, *classes, icon=None, tooltip=None):
    b = Gtk.Button(valign=Gtk.Align.CENTER, css_classes=list(classes) or ['pill-btn'])
    if icon and text:
        b.set_child(Adw.ButtonContent(icon_name=icon, label=text))
    elif icon:
        b.set_icon_name(icon)
        b.add_css_class('flat')
    else:
        b.set_label(text)
    if tooltip:
        b.set_tooltip_text(tooltip)
    if cb:
        b.connect('clicked', lambda *_: cb())
    return b


def action_row(title, subtitle=None, icon=None, color=None, suffix=None, activatable_cb=None, chevron=False):
    r = Adw.ActionRow(title=GLib.markup_escape_text(title or ''))
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(str(subtitle)))
    if icon:
        r.add_prefix(icon_chip(icon, color or 'lavender') if color else Gtk.Image.new_from_icon_name(icon))
    if suffix is not None:
        for s in (suffix if isinstance(suffix, (list, tuple)) else [suffix]):
            r.add_suffix(s)
    if chevron:
        r.add_suffix(Gtk.Image.new_from_icon_name('go-next-symbolic'))
    if activatable_cb:
        r.set_activatable(True)
        r.connect('activated', lambda *_: activatable_cb())
    return r


def info_row(title, value, copy=False):
    r = Adw.ActionRow(title=GLib.markup_escape_text(title))
    value = str(value)
    v = Gtk.Label(label=value, css_classes=['muted'], selectable=True, xalign=1)
    if len(value) > 42:
        # long values wrap, but at a sensible width instead of one word per line
        v.set_wrap(True)
        v.set_wrap_mode(Pango.WrapMode.WORD_CHAR)
        v.set_width_chars(34)
        v.set_max_width_chars(56)
    r.add_suffix(v)
    if copy:
        b = Gtk.Button(icon_name='edit-copy-symbolic', valign=Gtk.Align.CENTER, css_classes=['flat'], tooltip_text='Copy')
        b.connect('clicked', lambda *_: Gdk.Display.get_default().get_clipboard().set(str(value)))
        r.add_suffix(b)
    return r


def unavailable_row(title, why='Not available on this system'):
    r = Adw.ActionRow(title=GLib.markup_escape_text(title), subtitle=why, sensitive=False)
    return r


# ── gsettings-bound rows ────────────────────────────────────────────────────────
def _resolve(settings, key):
    if isinstance(settings, str):
        settings = gs.get(settings)
    return settings if gs.has_key(settings, key) else None


def switch_row(settings, key, title, subtitle=None, invert=False):
    s = _resolve(settings, key)
    if not s:
        return unavailable_row(title)
    r = Adw.SwitchRow(title=GLib.markup_escape_text(title))
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(subtitle))
    s.bind(key, r, 'active', Gio.SettingsBindFlags.INVERT_BOOLEAN if invert else Gio.SettingsBindFlags.DEFAULT)
    return r


def combo_row(settings, key, title, options, subtitle=None, on_change=None):
    """options: list of (value, label). Works for string/enum/int keys."""
    s = _resolve(settings, key)
    if not s:
        return unavailable_row(title)
    vtype = s.get_value(key).get_type_string()
    r = Adw.ComboRow(title=GLib.markup_escape_text(title), model=Gtk.StringList.new([o[1] for o in options]))
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(subtitle))
    if len(options) > 12:
        r.set_enable_search(True)
        r.set_expression(Gtk.PropertyExpression.new(Gtk.StringObject, None, 'string'))

    def read():
        cur = s.get_value(key).unpack()
        for i, (v, _) in enumerate(options):
            if v == cur:
                return i
        return Gtk.INVALID_LIST_POSITION

    def write(*_):
        i = r.get_selected()
        if i == Gtk.INVALID_LIST_POSITION or i >= len(options):
            return
        v = options[i][0]
        if s.get_value(key).unpack() != v:
            s.set_value(key, GLib.Variant(vtype, v))
            if on_change:
                on_change(v)

    r.set_selected(read())
    r.connect('notify::selected', write)
    s.connect(f'changed::{key}', lambda *_: r.set_selected(read()))
    return r


def spin_row(settings, key, title, lo, hi, step=1, digits=0, subtitle=None, scale=1.0):
    """scale lets a key in seconds be shown in minutes etc. (value shown = stored / scale)."""
    s = _resolve(settings, key)
    if not s:
        return unavailable_row(title)
    vtype = s.get_value(key).get_type_string()
    adj = Gtk.Adjustment(lower=lo, upper=hi, step_increment=step, page_increment=step * 10)
    r = Adw.SpinRow(title=GLib.markup_escape_text(title), adjustment=adj, digits=digits)
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(subtitle))
    r.set_value(s.get_value(key).unpack() / scale)

    def write(*_):
        v = r.get_value() * scale
        v = round(v) if vtype in 'iuqnxt' else float(v)
        if s.get_value(key).unpack() != v:
            s.set_value(key, GLib.Variant(vtype, v))
    adj.connect('value-changed', write)
    s.connect(f'changed::{key}', lambda *_: r.set_value(s.get_value(key).unpack() / scale))
    return r


def scale_row(settings, key, title, lo, hi, step, subtitle=None, marks=None, fmt=None):
    s = _resolve(settings, key)
    if not s:
        return unavailable_row(title)
    vtype = s.get_value(key).get_type_string()
    r = Adw.ActionRow(title=GLib.markup_escape_text(title))
    if subtitle:
        r.set_subtitle(GLib.markup_escape_text(subtitle))
    sc = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, lo, hi, step)
    sc.set_hexpand(True)
    sc.set_size_request(260, -1)
    sc.set_valign(Gtk.Align.CENTER)
    sc.set_draw_value(fmt is not None)
    if fmt:
        sc.set_format_value_func(lambda _s, v: fmt(v))
    for m in marks or []:
        sc.add_mark(m, Gtk.PositionType.BOTTOM, None)
    sc.set_value(s.get_value(key).unpack())

    def write(*_):
        v = sc.get_value()
        v = round(v) if vtype in 'iuqnxt' else float(v)
        s.set_value(key, GLib.Variant(vtype, v))
    sc.connect('value-changed', write)
    r.add_suffix(sc)
    return r


def entry_row(title, text='', on_apply=None):
    r = Adw.EntryRow(title=GLib.markup_escape_text(title), text=text or '', show_apply_button=on_apply is not None)
    if on_apply:
        r.connect('apply', lambda *_: on_apply(r.get_text()))
    return r


# ── layout pieces ───────────────────────────────────────────────────────────────
def hero(title, subtitle, icon, color, extra=None):
    h = Gtk.Box(spacing=18, css_classes=['hero', f'hero-{color}'])
    img = Gtk.Image.new_from_icon_name(icon)
    img.set_pixel_size(28)
    img.add_css_class('hero-icon')
    img.set_valign(Gtk.Align.CENTER)
    h.append(img)
    col = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, valign=Gtk.Align.CENTER, hexpand=True)
    col.append(label(title, 'hero-title'))
    col.append(label(subtitle, 'hero-sub', wrap=True))
    h.append(col)
    if extra:
        h.append(extra)
    return h


def stat(title, value, color, sub=None):
    b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, css_classes=['stat', f'tile-{color}'], hexpand=True)
    b.append(label(title.upper(), 'eyebrow'))
    v = label(str(value), 'big-num', f'ink-{color}', ellipsize=True)
    b.append(v)
    s = None
    if sub is not None:
        s = label(sub, 'faint', ellipsize=True)
        b.append(s)
    b.value_label = v
    b.sub_label = s
    return b


def toast(widget, text):
    w = widget.get_root()
    if hasattr(w, 'toast'):
        w.toast(text)


class Page:
    """A settings page. Subclasses set the class attributes and implement build(content)."""
    id = ''
    title = ''
    icon = 'preferences-system-symbolic'
    color = 'lavender'
    category = ''
    blurb = ''
    keywords = ''

    def __init__(self, app):
        self.app = app
        self._widget = None

    @property
    def widget(self):
        if self._widget is None:
            self._widget = self._build_shell()
        return self._widget

    def _build_shell(self):
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
        clamp = Adw.Clamp(maximum_size=980, tightening_threshold=720)
        self.content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=22, margin_top=18, margin_bottom=36,
                               margin_start=22, margin_end=22)
        self.content.append(hero(self.title, self.blurb, self.icon, self.color, self.hero_extra()))
        clamp.set_child(self.content)
        scroll.set_child(clamp)
        try:
            self.build(self.content)
        except Exception as e:  # a broken page shouldn't take the app down
            import traceback
            traceback.print_exc()
            g = group('Something went wrong', str(e))
            self.content.append(g)
        return scroll

    def hero_extra(self):
        return None

    def add(self, w):
        self.content.append(w)
        return w

    def build(self, content):
        raise NotImplementedError

    def toast(self, text):
        self.app.window.toast(text)

    def refresh(self):
        """Rebuild the page content (used after big state changes)."""
        if self._widget is None:
            return
        child = self.content.get_first_child()
        child = child.get_next_sibling() if child else None
        while child:
            nxt = child.get_next_sibling()
            self.content.remove(child)
            child = nxt
        self.build(self.content)
