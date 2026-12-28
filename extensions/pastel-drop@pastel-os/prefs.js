import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const ALL = [['dashboard', 'Dashboard'], ['media', 'Media'], ['performance', 'Performance'], ['weather', 'Weather'],
    ['calendar', 'Calendar'], ['timer', 'Timer'], ['reminders', 'Reminders'], ['agents', 'Agents']];
const META = Object.fromEntries(ALL);
/** Adw.PreferencesGroup can't list its rows, so remember the ones that get rebuilt. */
class Rows {
    constructor(group) {
        this._group = group;
        this._rows = [];
    }

    clear() {
        this._rows.forEach(r => this._group.remove(r));
        this._rows = [];
    }

    add(row) {
        this._group.add(row);
        this._rows.push(row);
    }
}

const REFRESH = [[5, 'Every 5 minutes'], [15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour']];

export default class Prefs extends ExtensionPreferences {
    fillPreferencesWindow(win) {
        const s = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Pastel Shell', icon_name: 'view-reveal-symbolic'});

        // Pages: visibility + order. Rows follow the `tabs` order; disabled pages sit below.
        const g = new Adw.PreferencesGroup({title: 'Dashboard tabs', description: 'Use the arrows to move tabs. Everything here is also in Pastel Settings → Personalization → Pastel Shell.'});
        page.add(g);
        const pageRows = new Rows(g);
        const renderPages = () => {
            pageRows.clear();
            const on = s.get_strv('tabs').filter(t => META[t]);
            const order = [...on, ...ALL.map(a => a[0]).filter(id => !on.includes(id))];
            for (const id of order) {
                const enabled = on.includes(id);
                const row = new Adw.SwitchRow({title: META[id], active: enabled,
                    subtitle: enabled ? `Position ${on.indexOf(id) + 1} · Alt+${on.indexOf(id) + 1}` : 'Hidden'});
                row.connect('notify::active', () => {
                    const cur = s.get_strv('tabs').filter(t => t !== id);
                    if (row.active) cur.push(id);
                    else if (cur.length === 0) {
                        row.active = true;
                        return;
                    }
                    s.set_strv('tabs', cur);
                    renderPages();
                });
                const move = (delta, icon) => {
                    const b = new Gtk.Button({icon_name: icon, css_classes: ['flat'], valign: Gtk.Align.CENTER});
                    b.connect('clicked', () => {
                        const cur = s.get_strv('tabs');
                        const i = cur.indexOf(id);
                        const j = i + delta;
                        if (i < 0 || j < 0 || j >= cur.length) return;
                        [cur[i], cur[j]] = [cur[j], cur[i]];
                        s.set_strv('tabs', cur);
                        renderPages();
                    });
                    return b;
                };
                if (enabled && on.indexOf(id) > 0) row.add_suffix(move(-1, 'go-up-symbolic'));
                if (enabled && on.indexOf(id) < on.length - 1) row.add_suffix(move(1, 'go-down-symbolic'));
                pageRows.add(row);
            }
        };
        renderPages();

        const openOn = new Adw.ComboRow({title: 'Opens on',
            model: Gtk.StringList.new(ALL.map(a => a[1]))});
        openOn.selected = Math.max(0, ALL.findIndex(a => a[0] === s.get_string('default-tab')));
        openOn.connect('notify::selected', () => {
            const id = ALL[openOn.selected]?.[0];
            if (id) s.set_string('default-tab', id);
        });
        const start = new Adw.PreferencesGroup();
        start.add(openOn);
        page.add(start);

        const look = new Adw.PreferencesGroup({title: 'Shell',
            description: 'With Blur my Shell popup blur on, the bar, border and panels take its glass. With it off they use the surface below, never see-through.'});
        const surf = new Adw.ComboRow({title: 'Surface without Blur my Shell',
            model: Gtk.StringList.new(['Solid (fully opaque)', 'Tinted (95% opaque)'])});
        surf.selected = s.get_string('fallback-opacity') === 'tint' ? 1 : 0;
        surf.connect('notify::selected', () => {
            s.set_string('fallback-opacity', surf.selected === 1 ? 'tint' : 'solid');
        });
        look.add(surf);
        const frameRow = new Adw.SwitchRow({title: 'Border on other monitors', subtitle: 'The main monitor always has it, together with the bar'});
        s.bind('screen-frame', frameRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        look.add(frameRow);
        const hoverRow = new Adw.SwitchRow({title: 'Open panels on hover', subtitle: 'Touch the top edge, right edge or bottom right corner. Off: drag from the edge instead'});
        s.bind('hover-open', hoverRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        look.add(hoverRow);
        const superRow = new Adw.SwitchRow({title: 'Super opens the launcher', subtitle: 'Press it again for the overview'});
        s.bind('super-launcher', superRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        look.add(superRow);
        page.add(look);

        const sky = new Adw.PreferencesGroup({title: 'Weather', description: 'The place is sent to open-meteo.com. Leave it empty and nothing is requested.'});
        const place = new Adw.EntryRow({title: 'Town or city', show_apply_button: true, text: s.get_string('weather-location')});
        place.connect('apply', () => s.set_string('weather-location', place.text.trim()));
        sky.add(place);
        const unit = new Adw.ComboRow({title: 'Units', model: Gtk.StringList.new(['Celsius, km/h', 'Fahrenheit, mph'])});
        unit.selected = s.get_string('weather-units') === 'fahrenheit' ? 1 : 0;
        unit.connect('notify::selected', () => s.set_string('weather-units', unit.selected ? 'fahrenheit' : 'celsius'));
        sky.add(unit);
        page.add(sky);

        const m = new Adw.PreferencesGroup({title: 'Motion'});
        const fluid = new Adw.SwitchRow({title: 'Fluid Quick Settings', subtitle: 'Spring motion for the Quick Settings menu'});
        s.bind('fluid-quick-settings', fluid, 'active', Gio.SettingsBindFlags.DEFAULT);
        m.add(fluid);
        const snappy = new Adw.SwitchRow({title: 'Snappy page switching', subtitle: 'Quicker tab changes than Caelestia’s default'});
        s.bind('snappy-page-switch', snappy, 'active', Gio.SettingsBindFlags.DEFAULT);
        m.add(snappy);
        page.add(m);

        // Calendar sync: ICS URLs (e.g. a Google Calendar secret iCal address) and the feed folder.
        const cal = new Adw.PreferencesGroup({title: 'Calendar sync',
            description: 'Google Calendar signed into GNOME Online Accounts already shows up. For other/Google feeds, paste an ICS address, or drop .ics files into the feed folder.'});
        const syncOn = new Adw.SwitchRow({title: 'Sync external calendars'});
        s.bind('calendar-sync-enabled', syncOn, 'active', Gio.SettingsBindFlags.DEFAULT);
        cal.add(syncOn);
        const feeds = new Adw.PreferencesGroup();
        const calRows = new Rows(feeds);
        const renderCal = () => {
            calRows.clear();
            const urls = s.get_strv('calendar-urls');
            const files = s.get_strv('calendar-files');
            for (const url of urls) {
                let host = url;
                try {
                    host = GLib.Uri.parse(url, GLib.UriFlags.NONE).get_host() ?? url;
                } catch {}
                const row = new Adw.ActionRow({title: host, subtitle: url});
                const del = new Gtk.Button({icon_name: 'user-trash-symbolic', css_classes: ['flat', 'destructive-action'], valign: Gtk.Align.CENTER});
                del.connect('clicked', () => {
                    s.set_strv('calendar-urls', s.get_strv('calendar-urls').filter(u => u !== url));
                    renderCal();
                });
                row.add_suffix(del);
                calRows.add(row);
            }
            for (const path of files) {
                const row = new Adw.ActionRow({title: GLib.path_get_basename(path), subtitle: path});
                const del = new Gtk.Button({icon_name: 'user-trash-symbolic', css_classes: ['flat', 'destructive-action'], valign: Gtk.Align.CENTER});
                del.connect('clicked', () => {
                    s.set_strv('calendar-files', s.get_strv('calendar-files').filter(p => p !== path));
                    renderCal();
                });
                row.add_suffix(del);
                calRows.add(row);
            }
            const feed = new Adw.ActionRow({title: 'Feed folder (auto-syncs *.ics)',
                subtitle: GLib.build_filenamev([GLib.get_user_data_dir(), 'pastel-os', 'calendars'])});
            calRows.add(feed);
        };
        renderCal();
        const urlRow = new Adw.ActionRow({title: 'Add ICS URL'});
        const urlEntry = new Gtk.Entry({placeholder_text: 'https://calendar.google.com/calendar/ical/…/basic.ics',
            hexpand: true, valign: Gtk.Align.CENTER});
        const addUrl = () => {
            const url = urlEntry.text.trim();
            if (!url || s.get_strv('calendar-urls').includes(url)) return;
            s.set_strv('calendar-urls', [...s.get_strv('calendar-urls'), url]);
            urlEntry.text = '';
            renderCal();
        };
        urlEntry.connect('activate', addUrl);
        const addBtn = new Gtk.Button({label: 'Add', css_classes: ['pill'], valign: Gtk.Align.CENTER});
        addBtn.connect('clicked', addUrl);
        urlRow.add_suffix(urlEntry);
        urlRow.add_suffix(addBtn);
        cal.add(urlRow);
        const refresh = new Adw.ComboRow({title: 'Refresh feeds',
            model: Gtk.StringList.new(REFRESH.map(r => r[1]))});
        refresh.selected = Math.max(0, REFRESH.findIndex(r => r[0] === s.get_int('calendar-refresh-minutes')));
        refresh.connect('notify::selected', () => {
            const mins = REFRESH[refresh.selected]?.[0];
            if (mins) s.set_int('calendar-refresh-minutes', mins);
        });
        cal.add(refresh);
        page.add(cal);
        page.add(feeds);

        const open = new Adw.PreferencesGroup();
        const btn = new Gtk.Button({label: 'Open Pastel Settings', css_classes: ['pill', 'suggested-action'], halign: Gtk.Align.CENTER});
        btn.connect('clicked', () => GLib.spawn_command_line_async('pastel-settings'));
        open.add(btn);
        page.add(open);
        win.add(page);
    }
}
