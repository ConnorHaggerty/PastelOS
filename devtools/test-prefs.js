// Builds the preferences window without showing it — run:
//   GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0 LD_LIBRARY_PATH=/usr/lib/gnome-shell GSETTINGS_BACKEND=memory gjs -m devtools/test-prefs.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Adw from 'gi://Adw?version=1';

Gio.Resource.load('/usr/share/gnome-shell/org.gnome.Shell.Extensions.src.gresource')._register();
Adw.init();
const dir = Gio.File.new_for_path(`${GLib.get_current_dir()}/extensions/pastel-drop@pastel-os`);
const {default: Prefs} = await import(`${dir.get_uri()}/prefs.js`);
const meta = JSON.parse(new TextDecoder().decode(dir.get_child('metadata.json').load_contents(null)[1]));
const prefs = new Prefs({...meta, dir, path: dir.get_path()});
const s = prefs.getSettings();
s.set_strv('calendar-urls', ['https://example.org/a.ics']);
const win = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(win);

const all = (w, out = []) => {
    out.push(w);
    for (let c = w.get_first_child(); c; c = c.get_next_sibling()) all(c, out);
    return out;
};
const row = title => all(win).find(w => w instanceof Adw.PreferencesRow && w.title === title);
const need = (what, ok) => {
    print(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
    if (!ok) throw new Error(what);
};
need('every tab is listed', ['Dashboard', 'Media', 'Performance', 'Weather', 'Calendar', 'Timer', 'Reminders', 'Agents'].every(row));
need('calendar feed shows its host', !!row('example.org'));
row('Agents').active = false;
need('switching a tab off is saved and the list rebuilt', !s.get_strv('tabs').includes('agents') && row('Agents').subtitle === 'Hidden');
print('ALL OK');
