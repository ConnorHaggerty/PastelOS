from .. import gs
from .. import widgets as W
from ..widgets import Page

A11Y = 'org.gnome.desktop.a11y'


class AccessibilityPage(Page):
    id = 'accessibility'
    title = 'Accessibility'
    icon = 'preferences-desktop-accessibility-symbolic'
    color = 'mint'
    category = 'access'
    blurb = 'Seeing, hearing, typing and pointing made easier'
    keywords = 'accessibility, high contrast, large text, screen reader, magnifier, zoom, sticky keys, slow keys, reduce motion, visual alerts'

    def build(self, c):
        g = W.group('Seeing')
        g.add(W.switch_row('org.gnome.desktop.a11y.interface', 'high-contrast', 'High contrast'))
        g.add(W.switch_row('org.gnome.desktop.interface', 'enable-animations', 'Animations', 'Turn off to reduce motion'))
        g.add(W.scale_row('org.gnome.desktop.interface', 'text-scaling-factor', 'Text size', 0.75, 2.5, 0.05, marks=[1.0, 1.5, 2.0], fmt=lambda v: f'{v:.2f}×'))
        g.add(W.combo_row('org.gnome.desktop.interface', 'cursor-size', 'Cursor size', [(24, 'Default'), (32, 'Medium'), (48, 'Large'), (64, 'Larger'), (96, 'Largest')]))
        g.add(W.switch_row('org.gnome.desktop.a11y.applications', 'screen-reader-enabled', 'Screen reader'))
        g.add(W.switch_row('org.gnome.desktop.a11y.applications', 'screen-magnifier-enabled', 'Zoom'))
        g.add(W.scale_row('org.gnome.desktop.a11y.magnifier', 'mag-factor', 'Zoom level', 1, 8, 0.25, fmt=lambda v: f'{v:.2f}×'))
        g.add(W.switch_row('org.gnome.desktop.interface', 'overlay-scrolling', 'Overlay scrollbars', 'Off keeps scrollbars always visible'))
        c.append(g)
        g = W.group('Hearing')
        g.add(W.switch_row('org.gnome.desktop.wm.preferences', 'visual-bell', 'Visual alerts', 'Flash the screen when an alert sound plays'))
        g.add(W.combo_row('org.gnome.desktop.wm.preferences', 'visual-bell-type', 'Flash', [('frame-flash', 'Window title'), ('fullscreen-flash', 'Entire screen')]))
        c.append(g)
        g = W.group('Typing')
        kb = 'org.gnome.desktop.a11y.keyboard'
        g.add(W.switch_row('org.gnome.desktop.a11y.applications', 'screen-keyboard-enabled', 'On-screen keyboard'))
        g.add(W.switch_row(kb, 'stickykeys-enable', 'Sticky keys', 'Press shortcuts one key at a time'))
        g.add(W.switch_row(kb, 'slowkeys-enable', 'Slow keys', 'Hold a key before it counts'))
        g.add(W.spin_row(kb, 'slowkeys-delay', 'Slow keys delay (ms)', 0, 2000, 10))
        g.add(W.switch_row(kb, 'bouncekeys-enable', 'Bounce keys', 'Ignore fast repeated presses'))
        g.add(W.switch_row(kb, 'togglekeys-enable', 'Beep for Caps and Num Lock'))
        c.append(g)
        g = W.group('Pointing & clicking')
        m = 'org.gnome.desktop.a11y.mouse'
        g.add(W.switch_row(m, 'secondary-click-enabled', 'Simulated secondary click', 'Hold the primary button'))
        g.add(W.switch_row(m, 'dwell-click-enabled', 'Hover click', 'Click by resting the pointer'))
        g.add(W.switch_row('org.gnome.desktop.a11y.keyboard', 'mousekeys-enable', 'Mouse keys', 'Move the pointer with the keypad'))
        g.add(W.switch_row('org.gnome.desktop.interface', 'locate-pointer', 'Locate pointer with Ctrl'))
        c.append(g)
