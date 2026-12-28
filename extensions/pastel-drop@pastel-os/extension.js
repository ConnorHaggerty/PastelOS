import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ThemeManager} from './lib/theme.js';
import {TimerService} from './services/timer.js';
import {RemindersService} from './services/reminders.js';
import {SysStats} from './services/sysStats.js';
import {PerfExtras} from './services/perf.js';
import {Agents} from './services/agents.js';
import {AgentGuard} from './services/agentGuard.js';
import {Mpris} from './services/mpris.js';
import {CalendarSync} from './services/calendarSync.js';
import {SystemStatus} from './services/status.js';
import {Weather} from './services/weather.js';
import {ArtCache} from './services/art.js';
import {Drop} from './drop.js';
import {CaelestiaShell} from './shell/shell.js';
import {setAssetPath} from './shell/kit.js';
import {makeFluid} from './fluidMenus.js';
import {DashboardPage} from './pages/dashboard.js';
import {CalendarPage} from './pages/calendar.js';
import {TimerPage} from './pages/timer.js';
import {RemindersPage} from './pages/reminders.js';
import {AgentsPage} from './pages/agents.js';
import {PerformancePage} from './pages/performance.js';
import {MediaPage} from './pages/media.js';
import {WeatherPage} from './pages/weather.js';

// Registry: metadata feeds the tab strip without constructing pages (lazy), make() builds on first visit.
const PAGES = {
    dashboard: {title: 'Dashboard', icon: 'dashboard', make: ctx => new DashboardPage(ctx)},
    media: {title: 'Media', icon: 'queue_music', make: ctx => new MediaPage(ctx)},
    performance: {title: 'Performance', icon: 'speed', make: ctx => new PerformancePage(ctx)},
    weather: {title: 'Weather', icon: 'cloud', make: ctx => new WeatherPage(ctx)},
    calendar: {title: 'Calendar', icon: 'calendar_month', make: ctx => new CalendarPage(ctx)},
    timer: {title: 'Timer', icon: 'timer', make: ctx => new TimerPage(ctx)},
    reminders: {title: 'Reminders', icon: 'task_alt', make: ctx => new RemindersPage(ctx)},
    agents: {title: 'Agents', icon: 'smart_toy', make: ctx => new AgentsPage(ctx)},
};

export default class PastelDrop extends Extension {
    enable() {
        this._settings = this.getSettings();
        const data = GLib.build_filenamev([GLib.get_user_data_dir(), 'pastel-os']);
        const ctx = this.ctx = {
            settings: this._settings,
            interfaceSettings: new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}),
            stockDateMenu: Main.panel.statusArea.dateMenu,
            nproc: GLib.get_num_processors(),
            jobsDir: GLib.build_filenamev([data, 'jobs']),
            relayout: () => this.drop?.relayout(),
            clockFormat: () => ctx.interfaceSettings.get_string('clock-format'),
            launchSettings: () => this._launchSettings(),
        };
        setAssetPath(this.path);
        this._loadFont();
        const cache = GLib.build_filenamev([GLib.get_user_cache_dir(), 'pastel-drop']);
        ctx.theme = new ThemeManager(this._settings, cache);
        ctx.timer = new TimerService();
        ctx.reminders = new RemindersService();
        ctx.sys = new SysStats({intervalMs: 1000});
        ctx.perf = new PerfExtras({intervalMs: 1500});
        ctx.agents = new Agents({jobsDir: ctx.jobsDir, uid: new Gio.Credentials().get_unix_user()});
        ctx.mpris = new Mpris();
        ctx.status = new SystemStatus();
        ctx.weather = new Weather(this._settings);
        ctx.art = new ArtCache(GLib.build_filenamev([cache, 'art']));
        ctx.calendarSync = new CalendarSync({
            settings: this._settings,
            cachePath: GLib.build_filenamev([GLib.get_user_cache_dir(), 'pastel-drop', 'calendar-cache.json']),
            feedDir: GLib.build_filenamev([data, 'calendars']),
        });
        ctx.calendarSync.start();
        this._guard = new AgentGuard({uid: new Gio.Credentials().get_unix_user()});

        // the shell builds the dashboard while it sets itself up, so ctx.drop exists before anything opens
        this.shell = new CaelestiaShell(ctx, c => {
            this.drop = c.drop = new Drop(c, this._specs());
            return this.drop;
        });
        this._settings.connectObject('changed::tabs', () => this.drop?.setSpecs(this._specs()),
            'changed::screen-frame', () => this.shell?.bordersChanged(), this);

        Main.wm.addKeybinding('toggle-drop', this._settings, Meta.KeyBindingFlags.NONE,
            Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP, () => this.drop.toggle());

        this._syncFluid();
        this._settings.connectObject('changed::fluid-quick-settings', () => this._syncFluid(), this);
        log('[pastel-drop] ready');
    }

    _enabledTabs() {
        return this._settings.get_strv('tabs').filter(t => PAGES[t]);
    }

    _specs() {
        const tabs = this._enabledTabs().length ? this._enabledTabs() : ['calendar'];
        return tabs.map(id => ({id, title: PAGES[id].title, icon: PAGES[id].icon, make: PAGES[id].make}));
    }

    /** The bundled font is for this process only; nothing is installed. */
    _loadFont() {
        try {
            global.stage.create_pango_context().get_font_map().add_font_file(`${this.path}/fonts/GoogleSansFlex.ttf`);
        } catch (e) {
            log(`[pastel-drop] bundled font not loaded, using the system one: ${e.message}`);
        }
    }

    _syncFluid() {
        this._unfluid?.();
        this._unfluid = null;
        const qs = Main.panel.statusArea.quickSettings;
        if (this._settings.get_boolean('fluid-quick-settings') && qs?.menu)
            this._unfluid = makeFluid(qs.menu, {pivotX: 0, pivotY: 1});    // grows out of the status icons
    }

    _launchSettings() {
        const app = Shell.AppSystem.get_default().lookup_app('org.pastelos.Settings.desktop');
        if (app) {
            app.activate();
            return;
        }
        try {
            GLib.spawn_command_line_async('pastel-settings');
        } catch {
            Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop')?.activate();
        }
    }

    disable() {
        Main.wm.removeKeybinding('toggle-drop');
        this._settings.disconnectObject(this);
        this._unfluid?.();
        this._unfluid = null;
        this.shell?.destroy();    // takes the dashboard (this.drop) with it
        this.shell = this.drop = null;
        const c = this.ctx;
        c.timer.destroy();
        c.reminders.destroy();
        c.sys.stop();
        c.perf.stop();
        c.agents.stop();
        this._guard?.destroy();
        this._guard = null;
        c.mpris.destroy();
        c.status.destroy();
        c.weather.destroy();
        c.art.destroy();
        c.calendarSync?.destroy();
        c.theme.destroy();
        this.ctx = null;
        this._settings = null;
    }
}
