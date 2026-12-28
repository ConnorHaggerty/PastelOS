import os
import socket

from gi.repository import Adw, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..tokens import VARIANT_ORDER, VARIANT_LABELS, THEMES, PASTEL_NAMES
from . import CATEGORIES


def _greeting():
    h = GLib.DateTime.new_now_local().get_hour()
    return 'Good morning' if h < 12 else 'Good afternoon' if h < 18 else 'Good evening'


def _uptime():
    try:
        s = int(float(sh.read('/proc/uptime', '0').split()[0]))
    except ValueError:
        return '–'
    d, s = divmod(s, 86400)
    h, s = divmod(s, 3600)
    return f'{d}d {h}h' if d else f'{h}h {s // 60}m'


def _os_name():
    for line in sh.read('/etc/os-release').splitlines():
        if line.startswith('PRETTY_NAME='):
            return line.split('=', 1)[1].strip('"')
    return 'Linux'


def build_home(app):
    scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, vexpand=True)
    clamp = Adw.Clamp(maximum_size=1100)
    col = W.box(True, 24, margin_top=20, margin_start=24, margin_end=24, margin_bottom=32)

    # hero
    hero = Gtk.Box(spacing=22, css_classes=['hero', f'hero-{app.style.accent}'])
    hero.append(W.logo(84))
    txt = W.box(True, 4, valign=Gtk.Align.CENTER, hexpand=True)
    name = GLib.get_real_name() or GLib.get_user_name()
    txt.append(W.label(f'{_greeting()}, {name.split()[0]}', 'title-xl'))
    txt.append(W.label('Everything about this machine, in one calm place. Press Ctrl+K to search.', 'hero-sub', wrap=True))
    chips = W.box(False, 6, margin_top=6)
    chips.append(W.chip(socket.gethostname(), 'sky'))
    chips.append(W.chip(_os_name(), 'mint'))
    chips.append(W.chip(f'up {_uptime()}', 'peach'))
    chips.append(W.chip(os.environ.get('XDG_SESSION_TYPE', 'wayland').title(), 'lavender'))
    txt.append(chips)
    hero.append(txt)
    col.append(hero)

    # quick look: theme switcher right on the home page
    sqsy = gs.get('org.gnome.shell.extensions.sqsy')
    if sqsy:
        q = W.box(True, 10)
        q.append(W.label('LOOK', 'eyebrow'))
        row = W.box(False, 10)
        btns = {}
        for v in VARIANT_ORDER:
            t = THEMES[v]
            card = Gtk.ToggleButton(css_classes=['variant-card'], hexpand=True)
            prev = Gtk.Box(css_classes=['preview-surface'])
            prev.set_size_request(-1, 40)
            prov = Gtk.CssProvider()
            prov.load_from_string(f".pv-{v} {{ background-image: linear-gradient(110deg, {t['bg']} 55%, {t['s3']} 55%, {t['s3']} 70%, rgb(186,168,232) 70%, rgb(186,168,232) 80%, rgb(126,221,181) 80%, rgb(126,221,181) 90%, rgb(242,160,184) 90%); }}")
            prev.get_style_context().add_provider(prov, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 2)
            prev.add_css_class(f'pv-{v}')
            card.set_child(W.box(True, 6, prev, W.label(VARIANT_LABELS[v], 'tile-title', xalign=0.5)))
            card.set_active(sqsy.get_string('variant') == v)
            card.connect('toggled', lambda b, v=v: b.get_active() and sqsy.get_string('variant') != v and sqsy.set_string('variant', v))
            btns[v] = card
            row.append(card)
        sqsy.connect('changed::variant', lambda *_: [b.set_active(k == sqsy.get_string('variant')) for k, b in btns.items()])
        q.append(row)
        col.append(q)

    # control-panel categories
    col.append(W.label('CATEGORIES', 'eyebrow'))
    tiles = []
    for cid, cname, icon, color in CATEGORIES:
        pages = [p for p in app.pages.values() if p.category == cid]
        tiles.append(app._tile(cname, ' · '.join(p.title for p in pages[:3]) + (' …' if len(pages) > 3 else ''), icon, color,
                               lambda c=cid: app.window.open_category(c)))
    col.append(app._grid(tiles, 1, 4))

    # popular shortcuts
    col.append(W.label('JUMP TO', 'eyebrow'))
    jump = Gtk.FlowBox(selection_mode=Gtk.SelectionMode.NONE, column_spacing=8, row_spacing=8, max_children_per_line=8)
    for pid in ['adapters', 'sound', 'display', 'appearance', 'themes', 'wifi', 'power', 'services', 'startup', 'shell']:
        p = app.pages.get(pid)
        if not p:
            continue
        b = Gtk.Button(css_classes=['pill-btn', f'chip-{p.color}'])
        b.set_child(Adw.ButtonContent(icon_name=p.icon, label=p.title))
        b.connect('clicked', lambda *_, pid=pid: app.window.open_page(pid))
        jump.append(b)
    col.append(jump)

    clamp.set_child(col)
    scroll.set_child(clamp)
    return scroll
