// Standalone check of CalendarSync's URL (Soup) path.
// Serve any .ics at PASTEL_TEST_PORT (default 18765), then: gjs -m devtools/test-url-sync.js
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {CalendarSync} from '../extensions/pastel-drop@pastel-os/services/calendarSync.js';

const here = GLib.path_get_dirname(GLib.path_get_dirname(GLib.build_filenamev([GLib.get_current_dir(), 'x'])));
const port = GLib.getenv('PASTEL_TEST_PORT') || '18765';
const schemaDir = GLib.build_filenamev([GLib.get_current_dir(), 'extensions', 'pastel-drop@pastel-os', 'schemas']);
const src = Gio.SettingsSchemaSource.new_from_directory(schemaDir, Gio.SettingsSchemaSource.get_default(), false);
const schema = src.lookup('org.gnome.shell.extensions.pastel-drop', true);
// in memory: this must never touch the real calendar settings
const settings = new Gio.Settings({settings_schema: schema, backend: Gio.memory_settings_backend_new()});
settings.set_strv('calendar-urls', [`http://127.0.0.1:${port}/feed.ics`]);
settings.set_strv('calendar-files', []);
settings.set_boolean('calendar-sync-enabled', true);

const tmp = GLib.build_filenamev([GLib.get_tmp_dir(), 'pastel-cal-test']);
const sync = new CalendarSync({
    settings,
    cachePath: GLib.build_filenamev([tmp, 'cache.json']),
    feedDir: GLib.build_filenamev([tmp, 'feeds']),
});
sync.start();
const t0 = Date.now();
let evs = [];
while (Date.now() - t0 < 15000) {
    evs = sync.getEvents(new Date(2026, 0, 1), new Date(2027, 0, 1));
    if (evs.length) break;
    await new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => { r(); return GLib.SOURCE_REMOVE; }));
}
sync.destroy();
if (!evs.some(e => e.summary === 'URL sync event')) {
    printerr(`FAIL url sync: got ${JSON.stringify(evs.map(e => e.summary))}`);
    throw new Error('url sync produced no event');
}
print(`URL SYNC OK (${evs.length} events, first: ${evs[0].summary} ${evs[0].date.toISOString()})`);
void here;
