import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const VARIANTS = ['dark', 'light', 'river', 'ink'];
const ACCENTS = ['rose', 'lavender', 'mint', 'peach', 'sky', 'lemon', 'coral'];

export default class Prefs extends ExtensionPreferences {
    fillPreferencesWindow(win) {
        const s = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Sqsy', icon_name: 'applications-graphics-symbolic'});
        const g = new Adw.PreferencesGroup({title: 'Look', description: 'The full editor lives in Pastel Settings → Personalization.'});
        const combo = (title, key, list) => {
            const row = new Adw.ComboRow({title, model: Gtk.StringList.new(list.map(v => v[0].toUpperCase() + v.slice(1)))});
            row.selected = Math.max(0, list.indexOf(s.get_string(key)));
            row.connect('notify::selected', () => s.set_string(key, list[row.selected]));
            g.add(row);
        };
        combo('Variant', 'variant', VARIANTS);
        combo('Accent', 'accent', ACCENTS);
        const spin = (title, key, lo, hi) => {
            const row = new Adw.SpinRow({title, adjustment: new Gtk.Adjustment({lower: lo, upper: hi, step_increment: 0.05}), digits: 2});
            s.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            g.add(row);
        };
        spin('Top bar opacity', 'panel-opacity', 0, 1);
        spin('Popup opacity', 'popup-opacity', 0.5, 1);
        for (const [key, title] of [['rainbow-toggles', 'Rainbow quick toggles'], ['gtk-theming', 'Theme GTK apps'], ['sync-color-scheme', 'Sync light/dark preference'], ['quick-toggle', 'Quick Settings switcher']]) {
            const row = new Adw.SwitchRow({title});
            s.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            g.add(row);
        }
        page.add(g);
        win.add(page);
    }
}
