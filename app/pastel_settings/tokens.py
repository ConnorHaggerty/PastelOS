"""sqsy design tokens (mirrors design-language.html)."""
PASTELS = {
    'rose': (242, 160, 184), 'lavender': (186, 168, 232), 'mint': (126, 221, 181), 'peach': (240, 184, 136),
    'sky': (130, 196, 238), 'lemon': (226, 212, 120), 'coral': (240, 144, 128),
}
PASTEL_NAMES = list(PASTELS)

DARK = dict(name='dark', bg='#1c1c21', s1='#232329', s2='#2a2a31', s3='#32323a', s4='#3a3a43', border='#3a3a43',
            text1='#eae8e4', text2='#a09ca6', text3='#6e6b76', on_accent='#1c1c21', tint=0.15, tint_line=0.34,
            ink={k: '#%02x%02x%02x' % v for k, v in PASTELS.items()})
THEMES = {
    'dark': DARK,
    'light': {**DARK, 'name': 'light', 'bg': '#ede8bb', 's1': '#f7f3d6', 's2': '#e4dfae', 's3': '#d9d3a0', 's4': '#ccc592',
              'border': '#d3cd99', 'text1': '#23211a', 'text2': '#575340', 'text3': '#7c775a', 'tint': 0.30, 'tint_line': 0.60,
              'ink': {'rose': '#c0587a', 'lavender': '#7a62c4', 'mint': '#23845f', 'peach': '#b8733a', 'sky': '#3a86bd',
                      'lemon': '#8f7d14', 'coral': '#c2564a'}},
    'river': {**DARK, 'name': 'river', 'bg': '#141c2b', 's1': '#1b2537', 's2': '#222d41', 's3': '#2b374d', 's4': '#354259',
              'border': '#2f3b52', 'text1': '#e8ecf3', 'text2': '#9ba6b9', 'text3': '#6c788d'},
    'ink': {**DARK, 'name': 'ink', 'bg': '#100f0f', 's1': '#191817', 's2': '#211f1e', 's3': '#2a2827', 's4': '#353231',
            'border': '#2e2c2a', 'text1': '#ece8e2', 'text2': '#a29d97', 'text3': '#6f6a65', 'tint': 0.13, 'tint_line': 0.30},
}
VARIANT_ORDER = ['dark', 'light', 'river', 'ink']
VARIANT_LABELS = {'dark': 'Dark', 'light': 'Light', 'river': 'River', 'ink': 'Ink'}
VARIANT_BLURBS = {'dark': 'The default: warm charcoal.', 'light': 'Paper: a warm cream ground.',
                  'river': 'Deep Susquehanna navy.', 'ink': 'Near-black for OLED and dark rooms.'}


def rgb(name):
    return 'rgb(%d,%d,%d)' % PASTELS[name]


def rgba(name, a):
    return 'rgba(%d,%d,%d,%.2f)' % (*PASTELS[name], a)


def current():
    """Tokens for the active Sqsy variant, plus 'pastel' as hex strings."""
    from . import gs
    s = gs.get('org.gnome.shell.extensions.sqsy')
    v = s.get_string('variant') if s and gs.has_key(s, 'variant') else 'river'
    return {**THEMES.get(v, DARK), 'pastel': {k: '#%02x%02x%02x' % c for k, c in PASTELS.items()}}
