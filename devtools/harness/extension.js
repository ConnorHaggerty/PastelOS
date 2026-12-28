// Drives the Caelestia shell inside scripts/smoke.sh's throwaway session: opens every drawer the way
// a person would (pointer, clicks, keys), checks where things land, and takes screenshots.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

Gio._promisify(Shell.Screenshot.prototype, 'screenshot', 'screenshot_finish');
const DROP = 'pastel-drop@pastel-os';
const THEME = 'sqsy-theme@pastel-os';
const BAR = 60, BORDER = 10;
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
const say = m => log(`[pastel-harness] ${m}`);
let failed = 0;
const check = (name, ok, detail = '') => {
    if (!ok) failed++;
    say(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail === '' ? '' : ` (${detail})`}`);
};

async function waitFor(fn, what, ms = 20000) {
    const t0 = Date.now();
    for (;;) {
        const v = fn();
        if (v) return v;
        if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
        await sleep(200);
    }
}

async function shot(out, name) {
    const stream = Gio.File.new_for_path(`${out}/${name}.png`).replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot(false, stream);
    stream.close(null);
    say(`shot ${name}`);
}

const PLAYER = `<node><interface name="org.mpris.MediaPlayer2.Player"><method name="PlayPause"/><method name="Next"/><method name="Previous"/>
<method name="SetPosition"><arg type="o" direction="in"/><arg type="x" direction="in"/></method>
<property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/><property name="Position" type="x" access="read"/>
<property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/><property name="CanSeek" type="b" access="read"/>
<property name="Shuffle" type="b" access="readwrite"/><property name="LoopStatus" type="s" access="readwrite"/></interface></node>`;
const ROOT = `<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/><property name="Identity" type="s" access="read"/>
<property name="DesktopEntry" type="s" access="read"/></interface></node>`;

function fakePlayer(art) {
    const v = (t, x) => new GLib.Variant(t, x);
    const impl = {PlayPause() {}, Next() {}, Previous() {}, SetPosition() {}, PlaybackStatus: 'Playing', Position: 83e6, CanGoNext: true, CanGoPrevious: true,
        CanSeek: true, Shuffle: false, LoopStatus: 'None', Metadata: {'mpris:trackid': v('o', '/t/1'), 'mpris:length': v('x', 214e6), 'mpris:artUrl': v('s', art),
            'xesam:title': v('s', 'Harness Song'), 'xesam:artist': v('as', ['The Smoke Tests']), 'xesam:album': v('s', 'Headless')}};
    const root = {Raise() {}, Identity: 'Harness Player', DesktopEntry: ''};
    const keep = [Gio.DBusExportedObject.wrapJSObject(PLAYER, impl), Gio.DBusExportedObject.wrapJSObject(ROOT, root)];
    keep.forEach(o => o.export(Gio.DBus.session, '/org/mpris/MediaPlayer2'));
    Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.harness', Gio.BusNameOwnerFlags.NONE, null, null, null);
    return keep;
}

const WEATHER = {temp: 14.2, feels: 12.6, humidity: 71, wind: 13, icon: 'partly_cloudy_day', text: 'Partly cloudy', sunrise: '2026-04-20T06:01', sunset: '2026-04-20T20:03',
    days: ['partly_cloudy_day', 'rainy', 'rainy', 'cloud', 'clear_day', 'thunderstorm', 'foggy'].map((icon, i) => ({date: `2026-04-${20 + i}`, icon, max: 15 + i, min: 6 + i}))};

export default class Harness extends Extension {
    enable() {
        if (globalThis._pastelHarness) return;    // toggling another extension restarts this one
        globalThis._pastelHarness = true;
        this._run().catch(e => {
            say(`FAILED ${e.message}\n${e.stack}`);
            global.context.terminate();
        });
    }

    disable() {}

    async _run() {
        const out = GLib.getenv('PASTEL_OUT');
        await sleep(2500);
        const ext = await waitFor(() => Main.extensionManager.lookup(DROP)?.stateObj, 'extension');
        await waitFor(() => ext.shell, 'shell');
        const sqsy = Main.extensionManager.lookup(THEME)?.stateObj;
        say(`theme ext loaded: ${!!sqsy}`);
        const {ctx} = ext, sh = ext.shell, drop = ext.drop;
        const mon = Main.layoutManager.primaryMonitor;
        const backend = global.stage.context?.get_backend() ?? Clutter.get_default_backend();
        const seat = backend.get_default_seat();
        const mouse = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const keys = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const now = () => GLib.get_monotonic_time();
        const move = async (x, y, ms = 60) => {
            mouse.notify_absolute_motion(now(), mon.x + x, mon.y + y);
            await sleep(ms);
        };
        const press = async down => {
            mouse.notify_button(now(), Clutter.BUTTON_PRIMARY, down ? Clutter.ButtonState.PRESSED : Clutter.ButtonState.RELEASED);
            await sleep(60);
        };
        const click = async (x, y) => {
            await move(x, y);
            await press(true);
            await press(false);
        };
        const key = async sym => {
            keys.notify_keyval(now(), sym, Clutter.KeyState.PRESSED);
            keys.notify_keyval(now(), sym, Clutter.KeyState.RELEASED);
            await sleep(80);
        };
        const drag = async (x1, y1, x2, y2) => {
            await move(x1, y1);
            await press(true);
            for (let i = 1; i <= 6; i++) await move(x1 + (x2 - x1) * i / 6, y1 + (y2 - y1) * i / 6, 20);
            await press(false);
        };
        const away = () => move(mon.width / 2, mon.height * 0.8, 500);
        const at = a => {
            const [x, y] = a.get_transformed_position();
            return [x - mon.x + a.width / 2, y - mon.y + a.height / 2];
        };
        const settle = () => sleep(750);

        // the pointer starts in the hot corner: leaving it can open the overview, and its barrier eats the first move
        await away();
        await away();
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible && !Main.overview.animationInProgress, 'overview hidden');

        // ── the frame ──
        const wa = Main.layoutManager.getWorkAreaForMonitor(mon.index);
        check('windows keep clear of bar and border', wa.x === mon.x + BAR && wa.y === mon.y + BORDER && wa.width === mon.width - BAR - BORDER && wa.height === mon.height - BORDER * 2,
            `${wa.x},${wa.y} ${wa.width}x${wa.height}`);
        const pbox = Main.layoutManager.panelBox;
        const panelGone = () => pbox.get_transformed_size()[1] < 1;
        check('stock panel gone', panelGone());
        Main.panel.show();
        pbox.show();
        pbox.scale_y = 1;
        await sleep(100);
        check('stock panel stays gone when something shows it', panelGone());
        check('stock panel keeps a size, or Blur my Shell loses its clip', pbox.height > 0 && Main.panel.height > 0, pbox.height);

        for (const m of Main.layoutManager.monitors.filter(o => o !== mon)) {
            const w = Main.layoutManager.getWorkAreaForMonitor(m.index);
            check('other monitor has the plain border', w.x === m.x + BORDER && w.y === m.y + BORDER && w.width === m.width - BORDER * 2, `${w.x - m.x},${w.y - m.y} ${w.width}x${w.height}`);
        }

        const tray = sh.bar?.tray ?? sh.bar?._tray;
        if (tray) log(`tray: ${tray.actor.get_n_children() - 1} in the bar, ${tray.overflow.get_n_children()} behind the arrow`);

        const calSync = ctx.calendarSync;
        const inWindow = () => calSync?.getEvents(new Date(Date.now() - 86400e3), new Date(Date.now() + 2 * 86400e3)) ?? [];
        await waitFor(() => inWindow().some(e => e.summary === 'Harness sync event'), 'calendar sync event');
        check('calendar feed merged', true, `${inWindow().length} events`);

        this._player = fakePlayer(`file://${this.path}/cover.png`);
        ctx.weather.now = WEATHER;
        ctx.weather.city = 'Harnessville';
        ctx.weather.emit('changed');
        await waitFor(() => ctx.mpris.active, 'media player');
        GLib.spawn_async(null, ['gjs', '-m', `${this.path}/win.js`], null, GLib.SpawnFlags.SEARCH_PATH, null);
        const win = await waitFor(() => global.display.list_all_windows().find(w => w.title?.includes('Harness window')), 'test window');
        win.move_frame(true, mon.x + 420, mon.y + 360);
        await sleep(500);

        // ── every colour theme ──
        for (const v of (GLib.getenv('PASTEL_VARIANTS') || 'dark,light,river,ink').split(',')) {
            sqsy?._settings?.set_string('variant', v);
            ext._settings.set_string('variant', sqsy ? 'auto' : v);
            await sleep(600);
            await shot(out, `${v}-desktop`);
            drop.show('dashboard');
            sh.set('dashboard', true);
            await sleep(110);
            await shot(out, `${v}-opening`);
            await sleep(1600);
            await shot(out, `${v}-dashboard`);
            sh.closeAll();
            await settle();
        }
        const bmsOn = ctx.theme.glass;
        say(`blur my shell glass: ${bmsOn}`);

        // ── dashboard: hover, tabs, keyboard ──
        const top = mon.width / 2 + (BAR - BORDER) / 2;
        await move(top, 4, 700);
        check('touching the top edge opens the dashboard', sh.isOpen('dashboard'));
        const d = () => sh._last.rects.dashboard;
        await settle();
        check('dashboard hangs from the border, centred', Math.abs(d().y - BORDER) < 1 && Math.abs(d().x + d().w / 2 - top) < 1, `${Math.round(d().w)}x${Math.round(d().h)}`);
        for (const p of (GLib.getenv('PASTEL_TABS') || drop.pages.map(q => q.id).join(',')).split(',')) {
            drop.show(p);
            await sleep(p === 'performance' ? 4200 : 1300);
            const a = drop.actor;
            check(`tab ${p}`, drop.currentId === p && Math.abs(d().w - a.width) < 2 && Math.abs(d().h - Math.min(a.height, mon.height - 20)) < 2, `${Math.round(d().w)}x${Math.round(d().h)}`);
            await shot(out, `tab-${p}`);
        }
        await away();
        await settle();
        check('moving away closes the dashboard', !sh.isOpen('dashboard') && !sh._holders.dashboard.visible);
        await drag(top, 3, top, 160);
        check('dragging the top edge down opens the dashboard', sh.isOpen('dashboard'));
        sh.closeAll();
        await away();
        await click(...at(sh.bar.clock.actor));
        await settle();
        check('clicking the clock opens the dashboard', sh.isOpen('dashboard'));
        await key(Clutter.KEY_Escape);
        await settle();
        check('Escape closes it', !sh.isOpen('dashboard') && !sh._grab);

        // ── launcher ──
        await click(...at(sh.bar.entries[0]));
        await settle();
        const l = () => sh._last.rects.launcher;
        check('logo opens the launcher on the bottom border', sh.isOpen('launcher') && Math.abs(l().y + l().h - (mon.height - BORDER)) < 1, `${Math.round(l().w)}x${Math.round(l().h)}`);
        check('launcher lists apps', sh.panels.launcher.titles.length > 0, sh.panels.launcher.titles.length);
        await shot(out, 'launcher');
        const [ex, ey] = at(sh.panels.launcher.entry);
        const under = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, mon.x + ex, mon.y + ey);
        check('nothing covers the search field', sh.root.contains(under), under?.name || under?.constructor.name);
        for (const c of 'zzqx') await key(Clutter.unicode_to_keysym(c.codePointAt(0)));
        await settle();
        check('typing reaches the search field', sh.panels.launcher.entry.text === 'zzqx', sh.panels.launcher.entry.text);
        await shot(out, 'launcher-none');
        sh.panels.launcher.entry.text = '>';
        await settle();
        await shot(out, 'launcher-commands');
        sh.panels.launcher.entry.text = '>calc 12 * (3 + 4)';
        await settle();
        check('calculator', sh.panels.launcher.titles[0] === '84', sh.panels.launcher.titles[0]);
        if (Main.brightnessManager) {    // from 49; a headless screen has no backlight, so lend it a scale
            const {BrightnessScale} = await import('resource:///org/gnome/shell/misc/brightnessManager.js');
            const bm = Main.brightnessManager, scale = new BrightnessScale('harness', 0.5, 20);
            let heard = 0;
            const id = ctx.status.connect('brightness', () => heard++);
            check('brightness: none without a backlight', ctx.status.brightness === null);
            Object.defineProperty(bm, 'globalScale', {configurable: true, get: () => scale});
            bm.emit('changed');
            check('brightness: read from the shell', ctx.status.brightness === 0.5, ctx.status.brightness);
            ctx.status.setBrightness(0.8);
            check('brightness: set through the shell', Math.abs(scale.value - 0.8) < 0.01 && heard >= 2, `${scale.value}, ${heard} signals`);
            delete bm.globalScale;
            bm.emit('changed');
            check('brightness: gone with the backlight', ctx.status.brightness === null);
            ctx.status.disconnect(id);
        }
        await click(mon.width - 300, 300);
        await settle();
        check('clicking elsewhere closes the launcher', !sh.isOpen('launcher') && !sh._grab);
        await key(Clutter.KEY_Super_L);
        await sleep(600);
        check('Super opens the launcher', sh.isOpen('launcher'));
        // opened twice without typing in between: the panel keeps its size, which used to cost it the focus
        const field = sh.panels.launcher.entry;
        for (const round of ['first', 'second', 'third']) {
            if (!sh.isOpen('launcher')) await key(Clutter.KEY_Super_L);
            await sleep(600);
            check(`Super puts the cursor in the search field, ${round} time`, field.clutter_text.has_key_focus());
            await key(Clutter.KEY_Escape);
            await sleep(900);
            check(`closing the launcher gives the keyboard back, ${round} time`, !field.clutter_text.has_key_focus() && !sh._grab);
        }
        await key(Clutter.KEY_Super_L);
        for (const c of 'calc') await key(Clutter.unicode_to_keysym(c.codePointAt(0)));
        await sleep(300);
        check('typing straight after Super searches', field.text === 'calc', field.text);
        await key(Clutter.KEY_Super_L);
        await sleep(1200);
        check('Super again goes to the overview', !sh.isOpen('launcher') && Main.overview.visible);
        await shot(out, 'overview');
        await key(Clutter.KEY_Super_L);
        await sleep(600);
        sh.closeAll();
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible, 'overview hidden again');

        // ── right side ──
        await click(...at(sh.bar.entries.at(-1)));
        await settle();
        check('power button opens the session menu', sh.isOpen('session'));
        check('and focuses its first button', sh.panels.session.buttons[0].has_key_focus());
        await key(Clutter.KEY_Down);
        check('arrow keys move through it', sh.panels.session.buttons[1].has_key_focus());
        await shot(out, 'session');
        await key(Clutter.KEY_Escape);
        await away();
        await settle();
        await move(mon.width - 2, mon.height / 2, 700);
        check('right edge shows the volume OSD', sh.isOpen('osd'));
        await settle();
        await shot(out, 'osd');
        await away();
        const osdIcon = new Gio.ThemedIcon({name: 'audio-volume-high-symbolic'}), osd = Main.osdWindowManager;
        if (osd.showAll) osd.showAll(osdIcon, null, 0.5, 1);    // from 49
        else osd.show(-1, osdIcon, null, 0.5, 1);
        await sleep(500);
        check('volume keys use the same OSD', sh.isOpen('osd') && !Main.osdWindowManager._osdWindows.some(o => o.visible));
        await sleep(2600);
        check('and it goes away', !sh.isOpen('osd'));
        await move(mon.width - 60, mon.height - 3, 900);
        check('bottom right corner opens utilities', sh.isOpen('utilities'));
        await settle();
        await shot(out, 'utilities');
        await away();

        // ── notifications ──
        const src = new MessageTray.Source({title: 'Harness', iconName: 'mail-unread-symbolic'});
        Main.messageTray.add(src);
        const notify = (title, body) => src.addNotification(new MessageTray.Notification({source: src, title, body}));
        notify('Build finished', 'All 42 tests passed in 3 minutes.');
        await sleep(1400);
        const bin = Main.messageTray._bannerBin;
        const n = sh._last.rects.notifs;
        const [bx] = bin.get_transformed_position();
        check('banner sits on the corner surface', n.h > 40 && bx - mon.x >= n.x - 1, `banner x ${Math.round(bx - mon.x)}, surface ${Math.round(n.x)} ${Math.round(n.w)}x${Math.round(n.h)}`);
        await shot(out, 'banner');
        await sleep(5500);
        notify('Lunch?', 'Sam: the usual place at half twelve');
        await sleep(600);
        Main.panel.statusArea.dateMenu.menu.open({animate: false});
        await settle();
        check('Super+V opens the sidebar', sh.isOpen('sidebar') && !Main.panel.statusArea.dateMenu.menu.isOpen);
        check('and the stock calendar is out of sight', !Main.panel.statusArea.dateMenu.menu.actor.visible);
        await sleep(1200);
        check('sidebar counts notifications', sh.panels.sidebar.count >= 1, sh.panels.sidebar.count);
        check('and the clock shows a dot', sh.bar.clock._dot.visible);
        await shot(out, 'sidebar');
        await key(Clutter.KEY_Escape);
        await settle();
        src.destroy();
        await sleep(200);
        check('the dot goes with the last notification', sh.bar.clock._dot.visible === ctx.notifications.count > 0 && !Main.messageTray.contains(src), ctx.notifications.count);
        await drag(mon.width - 3, 200, mon.width - 200, 200);
        await settle();
        check('dragging the right edge in opens the sidebar', sh.isOpen('sidebar'));
        sh.closeAll();
        await settle();

        // ── bar popouts and workspaces ──
        for (const [name, target] of [['network', sh.bar.status._net], ['battery', sh.bar.status._bat]]) {
            if (!target.visible) {
                say(`popout ${name}: nothing to show here`);
                continue;
            }
            await move(...at(target), 700);
            check(`hovering shows the ${name} popout`, sh.state.popout?.name === name, sh.state.popout?.name);
            await settle();
            await shot(out, `popout-${name}`);
            await away();
        }
        global.display.focus_window ?? win.activate(global.get_current_time());
        await sleep(400);
        const [wx, wy] = sh.bar.window.actor.get_transformed_position();
        await move(wx - mon.x + 20, wy - mon.y + sh.bar.window.extent[0] + 10, 900);
        check('hovering the window title previews it', sh.state.popout?.name === 'activewindow');
        await settle();
        await shot(out, 'popout-window');
        await away();
        await settle();
        check('popouts close', !sh.state.popout && !sh._holders.popout.visible);
        const wm = global.workspace_manager;
        await click(...at(sh.bar.workspaces._cells[1].actor));
        await sleep(900);
        check('clicking a workspace switches to it', wm.get_active_workspace_index() === 1);
        await shot(out, 'workspace-2');
        wm.get_workspace_by_index(0).activate(global.get_current_time());
        await sleep(600);
        await click(...at(sh.bar.status.actor));
        await sleep(1000);
        const qs = Main.panel.statusArea.quickSettings.menu;
        const [qx] = qs.actor.get_transformed_position();
        check('status icons open Quick Settings beside the bar', qs.isOpen && qx - mon.x < 200, Math.round(qx));
        await shot(out, 'quick-settings');
        qs.close({animate: false});

        // ── fullscreen, timer, tint, second window of life ──
        win.make_fullscreen();
        await sleep(900);
        check('everything hides behind a fullscreen window', !sh.root.visible);
        await shot(out, 'fullscreen');
        win.unmake_fullscreen();
        await sleep(700);
        check('and comes back', sh.root.visible);
        ctx.reminders.add('harness check in 10m');
        ctx.timer.setDuration(5);
        ctx.timer.start();
        await sleep(1500);
        check('running timer shows in the bar', !!sh.bar.clock.timerText, sh.bar.clock.timerText);
        await shot(out, 'timer');
        ctx.timer.reset();
        if (!bmsOn) {
            check('surface is opaque', sh.surface._color[3] === 1);
            ext._settings.set_string('fallback-opacity', 'tint');
            await sleep(400);
            check('tinted surface is 95%', sh.surface._color[3] === 0.95, sh.surface._color[3]);
            await shot(out, 'tint');
            ext._settings.set_string('fallback-opacity', 'solid');
        }

        // ── leaving no trace ──
        const kids = Main.panel._rightBox.get_n_children();
        Main.extensionManager.disableExtension(DROP);
        await sleep(900);
        check('disable: panel back', Main.panel.visible && !panelGone());
        check('disable: message list back', !!Main.panel.statusArea.dateMenu._messageList?.get_parent());
        check('disable: Quick Settings anchored to the panel again', Main.panel.statusArea.quickSettings.menu.sourceActor === Main.panel.statusArea.quickSettings);
        check('disable: indicators back', Main.panel._rightBox.get_n_children() >= kids, `${kids} -> ${Main.panel._rightBox.get_n_children()}`);
        const wb = Main.layoutManager.getWorkAreaForMonitor(mon.index);
        check('disable: work area released', wb.x === mon.x && wb.width === mon.width && wb.y === mon.y + pbox.height, `${wb.x} ${wb.width}`);
        await shot(out, 'disabled');
        await key(Clutter.KEY_Super_L);
        await sleep(900);
        check('disable: Super opens the overview once', Main.overview.visible);
        Main.overview.hide();
        await sleep(700);
        Main.extensionManager.enableExtension(DROP);
        await waitFor(() => Main.extensionManager.lookup(DROP)?.stateObj?.shell, 're-enable');
        await sleep(800);
        check('re-enable', panelGone());
        if (failed) say(`${failed} checks failed`);
        else say('all checks passed');
        say('DONE');
        global.context.terminate();
    }
}
