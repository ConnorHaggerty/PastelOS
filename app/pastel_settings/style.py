"""App stylesheet built from the sqsy tokens; follows the Sqsy variant live."""
from gi.repository import Adw, Gdk, Gtk

from . import gs
from .tokens import THEMES, PASTEL_NAMES, rgb, rgba

SERIF = "'Fraunces', 'Source Serif 4', Georgia, serif"


def build_css(t, accent):
    A = accent
    pastel_rules = '\n'.join(f"""
.chip-{n} {{ background-color: {rgba(n, t['tint'])}; color: {t['ink'][n]}; border: 1px solid {rgba(n, t['tint_line'])}; }}
.tile-{n} {{ background-color: {rgba(n, t['tint'])}; border: 1px solid {rgba(n, t['tint_line'])}; }}
.tile-{n}:hover {{ background-color: {rgba(n, t['tint'] + 0.08)}; }}
.tile-{n} .tile-icon {{ background-color: {rgb(n)}; color: {t['on_accent']}; }}
.hero-{n} .hero-icon {{ background-color: {rgb(n)}; color: {t['on_accent']}; }}
.ink-{n} {{ color: {t['ink'][n]}; }}
.fill-{n} {{ background-color: {rgb(n)}; }}
.dot-{n} {{ background-color: {rgb(n)}; min-width: 9px; min-height: 9px; border-radius: 99px; }}
.side-{n} {{ background-color: {rgba(n, t['tint'] + 0.05)}; color: {t['ink'][n]}; }}
row:selected .side-{n} {{ background-color: {rgb(n)}; color: {t['on_accent']}; }}
levelbar.bar-{n} block.filled {{ background-color: {rgb(n)}; }}
""" for n in PASTEL_NAMES)
    return f"""
@define-color accent_color {t['ink'][A]};
@define-color accent_bg_color {rgb(A)};
@define-color accent_fg_color {t['on_accent']};
@define-color window_bg_color {t['bg']};
@define-color window_fg_color {t['text1']};
@define-color view_bg_color {t['s1']};
@define-color view_fg_color {t['text1']};
@define-color headerbar_bg_color {t['bg']};
@define-color headerbar_fg_color {t['text1']};
@define-color sidebar_bg_color {t['s1']};
@define-color sidebar_fg_color {t['text1']};
@define-color card_bg_color {t['s2']};
@define-color card_fg_color {t['text1']};
@define-color dialog_bg_color {t['s1']};
@define-color popover_bg_color {t['s2']};
@define-color popover_fg_color {t['text1']};
@define-color destructive_bg_color {rgb('rose')};
@define-color destructive_fg_color {t['on_accent']};
@define-color success_color {t['ink']['mint']};
@define-color warning_color {t['ink']['peach']};
@define-color error_color {t['ink']['coral']};
:root {{
  --accent-color: {t['ink'][A]}; --accent-bg-color: {rgb(A)}; --accent-fg-color: {t['on_accent']};
  --window-bg-color: {t['bg']}; --window-fg-color: {t['text1']}; --view-bg-color: {t['s1']}; --view-fg-color: {t['text1']};
  --headerbar-bg-color: {t['bg']}; --headerbar-fg-color: {t['text1']}; --sidebar-bg-color: {t['s1']}; --sidebar-fg-color: {t['text1']};
  --card-bg-color: {t['s2']}; --card-fg-color: {t['text1']}; --dialog-bg-color: {t['s1']}; --popover-bg-color: {t['s2']};
  --popover-fg-color: {t['text1']}; --destructive-bg-color: {rgb('rose')}; --border-color: {t['border']};
  --success-color: {t['ink']['mint']}; --warning-color: {t['ink']['peach']}; --error-color: {t['ink']['coral']};
}}
window, .background {{ font-family: Inter, 'Cantarell', sans-serif; }}
.serif {{ font-family: {SERIF}; font-weight: 500; }}
.title-xl {{ font-family: {SERIF}; font-size: 30px; font-weight: 500; }}
.title-l {{ font-family: {SERIF}; font-size: 22px; font-weight: 500; }}
.eyebrow {{ font-size: 10.5px; font-weight: 800; letter-spacing: 1.6px; color: {t['text3']}; }}
.muted {{ color: {t['text2']}; }}
.faint {{ color: {t['text3']}; }}
.mono {{ font-family: 'IBM Plex Mono', monospace; font-size: 12px; }}
.big-num {{ font-family: {SERIF}; font-size: 26px; font-weight: 500; }}

/* sidebar */
.pastel-sidebar {{ background-color: {t['s1']}; }}
.pastel-sidebar .navigation-sidebar {{ background: transparent; padding: 4px 8px; }}
.pastel-sidebar .navigation-sidebar row {{ border-radius: 12px; padding: 7px 8px; margin: 1px 0; }}
.pastel-sidebar .navigation-sidebar row:selected {{ background-color: {t['s3']}; }}
.side-icon {{ border-radius: 9px; padding: 6px; min-width: 16px; min-height: 16px; }}
.side-label {{ font-weight: 600; }}
.brand-title {{ font-family: {SERIF}; font-size: 17px; font-weight: 500; }}
.side-section {{ font-size: 10px; font-weight: 800; letter-spacing: 1.5px; color: {t['text3']}; margin: 10px 14px 2px 14px; }}

/* page header (plain, no card) */
.hero {{ padding: 4px 2px 0 2px; }}
.hero-icon {{ border-radius: 16px; padding: 12px; min-width: 24px; min-height: 24px; }}
.hero-title {{ font-family: {SERIF}; font-size: 28px; font-weight: 500; }}
.hero-sub {{ color: {t['text2']}; font-size: 14px; }}

/* tiles (control-panel grid) */
.tile {{ border-radius: 20px; padding: 16px; transition: all 220ms cubic-bezier(0.16, 1, 0.3, 1); }}
.tile:hover {{ transform: translateY(-2px); }}
.tile:active {{ transform: scale(0.98); }}
.tile-icon {{ border-radius: 14px; padding: 10px; min-width: 22px; min-height: 22px; }}
.tile-title {{ font-weight: 700; font-size: 14.5px; }}
.tile-sub {{ color: {t['text2']}; font-size: 12px; }}
.tile-link {{ color: {t['text2']}; font-size: 12px; padding: 1px 0; }}
.tile-link:hover {{ color: {t['text1']}; text-decoration: underline; }}

/* category list (quick links) */
.cat-list > row.cat-row {{ transition: background-color 160ms; }}
.cat-icon {{ border-radius: 12px; padding: 9px; min-width: 18px; min-height: 18px; }}
.cat-title {{ font-weight: 700; font-size: 14.5px; }}
.cat-sub {{ color: {t['text2']}; font-size: 12.5px; }}
.cat-link {{ color: {t['ink'][A]}; font-size: 12px; font-weight: 600; padding: 2px 8px; min-height: 0; border-radius: 99px; }}
.cat-link:hover {{ background-color: {rgba(A, t['tint'])}; }}
.cat-link:first-child {{ margin-left: -8px; }}

/* font previews */
.font-prev {{ padding: 14px 16px; margin-top: 10px; }}
.font-prev-serif {{ font-family: 'Fraunces', serif; font-size: 22px; }}
.font-prev-sans {{ font-family: 'DM Sans', sans-serif; font-size: 14px; color: {t['text2']}; }}
.font-prev-mono {{ font-family: 'IBM Plex Mono', monospace; font-size: 12.5px; color: {t['text2']}; }}

/* cards & stat blocks */
.pcard {{ background-color: {t['s2']}; border-radius: 18px; padding: 16px; }}
.stat {{ border-radius: 16px; padding: 12px 14px; }}
.chip {{ border-radius: 99px; padding: 2px 10px; font-size: 11px; font-weight: 700; }}
.variant-card {{ border-radius: 20px; padding: 10px; border: 2px solid transparent; background-color: {t['s2']}; }}
.variant-card:checked {{ border-color: {rgb(A)}; }}
.variant-card:hover {{ background-color: {t['s3']}; }}
.swatch {{ border-radius: 99px; min-width: 30px; min-height: 30px; padding: 0; border: 3px solid transparent; }}
.swatch:checked {{ border-color: {t['text1']}; }}
.preview-surface {{ border-radius: 14px; min-height: 64px; }}
.pill-btn {{ border-radius: 99px; padding: 6px 16px; font-weight: 700; }}
button.suggested-action {{ background-color: {rgb(A)}; color: {t['on_accent']}; }}
button.suggested-action:hover {{ background-color: {rgba(A, 0.85)}; }}
switch:checked {{ background-color: {rgb('mint')}; }}
switch:checked > slider {{ background-color: {t['on_accent']}; }}
.boxed-list, .card {{ border-radius: 16px; }}
preferencesgroup > box > label.heading {{ font-family: {SERIF}; font-size: 17px; font-weight: 500; }}
levelbar block.filled {{ background-color: {rgb(A)}; border-radius: 99px; }}
levelbar block.empty {{ background-color: {t['s4']}; border-radius: 99px; }}
levelbar trough {{ border-radius: 99px; }}
scale highlight {{ background-color: {rgb(A)}; }}
progressbar progress {{ background-color: {rgb(A)}; border-radius: 99px; }}
.status-dot {{ min-width: 9px; min-height: 9px; border-radius: 99px; }}
.search-entry-big {{ border-radius: 99px; padding: 4px 10px; background-color: {t['s2']}; }}
.toast {{ border-radius: 99px; }}
{pastel_rules}
"""


class StyleManager:
    """Owns the CSS provider and re-renders it whenever Sqsy's variant/accent change."""

    def __init__(self):
        self.provider = Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), self.provider,
                                                  Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION + 1)
        self.sqsy = gs.get('org.gnome.shell.extensions.sqsy')
        self._listeners = []
        if self.sqsy:
            self.sqsy.connect('changed', lambda *_: self.apply())
        self.apply()

    @property
    def variant(self):
        v = self.sqsy.get_string('variant') if self.sqsy else 'river'
        return v if v in THEMES else 'river'

    @property
    def accent(self):
        a = self.sqsy.get_string('accent') if self.sqsy else 'lavender'
        return a if a in PASTEL_NAMES else 'lavender'

    @property
    def tokens(self):
        return THEMES[self.variant]

    def on_change(self, fn):
        self._listeners.append(fn)

    def apply(self):
        t = self.tokens
        Adw.StyleManager.get_default().set_color_scheme(
            Adw.ColorScheme.FORCE_LIGHT if t['name'] == 'light' else Adw.ColorScheme.FORCE_DARK)
        self.provider.load_from_string(build_css(t, self.accent))
        for fn in self._listeners:
            fn()
