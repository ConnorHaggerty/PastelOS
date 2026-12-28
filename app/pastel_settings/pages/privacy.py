import os

from gi.repository import Adw, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

PRIV = 'org.gnome.desktop.privacy'
SAVER = 'org.gnome.desktop.screensaver'


class PrivacyPage(Page):
    id = 'privacy'
    title = 'Privacy & Security'
    icon = 'security-high-symbolic'
    color = 'rose'
    category = 'system'
    blurb = 'Screen lock, location, camera and mic, history, firewall'
    keywords = 'lock screen, password on wake, location services, camera, microphone, recent files, history, firewall, ufw, security'

    def build(self, c):
        g = W.group('Screen lock')
        g.add(W.switch_row(SAVER, 'lock-enabled', 'Automatic screen lock'))
        g.add(W.combo_row(SAVER, 'lock-delay', 'Lock after screen blanks', [(0, 'Immediately'), (30, '30 seconds'), (60, '1 minute'), (120, '2 minutes'), (300, '5 minutes'), (1800, '30 minutes'), (3600, '1 hour')]))
        g.add(W.switch_row('org.gnome.desktop.notifications', 'show-in-lock-screen', 'Notifications on the lock screen'))
        g.add(W.switch_row(SAVER, 'show-full-name-in-top-bar', 'Show full name in the top bar'))
        c.append(g)
        g = W.group('Devices & location')
        g.add(W.switch_row('org.gnome.system.location', 'enabled', 'Location services', 'Let apps ask where you are'))
        g.add(W.switch_row(PRIV, 'disable-camera', 'Camera', 'Allow apps to use the camera', invert=True))
        g.add(W.switch_row(PRIV, 'disable-microphone', 'Microphone', 'Allow apps to use the microphone', invert=True))
        g.add(W.switch_row(PRIV, 'usb-protection', 'USB protection', 'Block new USB devices while locked (needs usbguard)'))
        c.append(g)
        g = W.group('History')
        g.add(W.switch_row(PRIV, 'remember-recent-files', 'Remember recently used files'))
        g.add(W.combo_row(PRIV, 'recent-files-max-age', 'Keep history for', [(1, '1 day'), (7, '7 days'), (30, '30 days'), (-1, 'Forever')]))
        g.add(W.action_row('Clear history', 'Forget recently used files now', 'edit-clear-all-symbolic', 'rose',
                           suffix=W.button('Clear', self._clear_recent, 'pill-btn')))
        g.add(W.switch_row(PRIV, 'remember-app-usage', 'Remember app usage', 'Used to sort frequent apps'))
        g.add(W.switch_row(PRIV, 'report-technical-problems', 'Report technical problems'))
        c.append(g)
        g = W.group('Firewall')
        found = False
        for svc in ('ufw', 'firewalld', 'nftables'):
            rc, out, _ = sh.run_sync(['systemctl', 'is-active', svc])
            rc2, en, _ = sh.run_sync(['systemctl', 'is-enabled', svc])
            if en.strip() in ('enabled', 'disabled', 'static', 'masked') or out.strip() == 'active':
                found = True
                active = out.strip() == 'active'
                row = W.action_row(svc, f'{"active" if active else "inactive"} · {en.strip()}', 'security-high-symbolic', 'mint' if active else 'coral')
                sw = Gtk.Switch(active=active, valign=Gtk.Align.CENTER)
                sw.connect('state-set', lambda s, on, svc=svc: sh.run(['pkexec', 'systemctl', 'enable' if on else 'disable', '--now', svc],
                                                                       lambda rc, o, e: self.toast('Firewall updated' if rc == 0 else 'Cancelled or failed')) or False)
                row.add_suffix(sw)
                g.add(row)
        if not found:
            g.add(W.action_row('No firewall service installed', 'sudo apt install ufw — then turn it on here.', 'security-low-symbolic', 'coral'))
        c.append(g)

    def _clear_recent(self):
        try:
            os.remove(os.path.join(GLib.get_user_data_dir(), 'recently-used.xbel'))
        except OSError:
            pass
        self.toast('History cleared')
