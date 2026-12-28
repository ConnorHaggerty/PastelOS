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
const win = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(win);

const all = (w, out = []) => {
    out.push(w);
    for (let c = w.get_first_child(); c; c = c.get_next_sibling()) all(c, out);
    return out;
};
if (!all(win).some(w => w instanceof Adw.StatusPage && w.title === 'Pastel Shell' && w.description)) throw new Error('no pointer to Pastel Settings');
print('ALL OK');
