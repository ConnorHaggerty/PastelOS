import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

/** Everything is set in Pastel Settings; this window only leads there. */
export default class Prefs extends ExtensionPreferences {
    fillPreferencesWindow(win) {
        const local = GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'pastel-settings']);
        const command = GLib.find_program_in_path('pastel-settings') ?? (GLib.file_test(local, GLib.FileTest.IS_EXECUTABLE) ? local : null);
        const status = new Adw.StatusPage({icon_name: 'preferences-system-symbolic', title: 'Pastel Shell',
            description: command ? 'Its settings are in Pastel Settings, under Pastel Shell.'
                : 'Pastel Settings is not installed. Run scripts/install.sh from the Pastel OS folder.'});
        if (command) {
            const open = new Gtk.Button({label: 'Open Pastel Settings', css_classes: ['pill', 'suggested-action'], halign: Gtk.Align.CENTER});
            open.connect('clicked', () => {
                GLib.spawn_async(null, [command, '--page', 'shell'], null, GLib.SpawnFlags.DEFAULT, null);
                win.close();
            });
            status.child = open;
        }
        const group = new Adw.PreferencesGroup();
        group.add(status);
        const page = new Adw.PreferencesPage();
        page.add(group);
        win.add(page);
    }
}
