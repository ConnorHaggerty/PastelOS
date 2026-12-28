// The left bar, ported from caelestia-dots/shell modules/bar: logo, workspaces, active window,
// tray, clock, status icons and power, top to bottom, 40px wide inside a 60px strip.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BAR_W, BAR_INNER} from '../lib/drawers.js';
import {FOCUS_SHAPES} from '../lib/shapes.js';
import {SPATIAL} from '../lib/easing.js';
import {VERTICAL} from '../lib/compat.js';
import {icon, text, col, Shape, scrollStep} from './kit.js';
import {switchable} from './switcher.js';
import {Tween} from './tween.js';

const {CENTER, FILL, START} = Clutter.ActorAlign;
const V_PAD = 16, SPACING = 12, CELL = BAR_INNER - 8, WIN = 21;
const SHOWN = 5, MAX_ICONS = 5;

// Icons.qml categoryIcons, first match wins
const CATEGORIES = Object.entries({
    WebBrowser: 'web', Printing: 'print', Security: 'security', Network: 'chat', Archiving: 'archive', Compression: 'archive',
    Development: 'code', IDE: 'code', TextEditor: 'edit_note', Audio: 'music_note', Music: 'music_note', Player: 'music_note',
    Recorder: 'mic', Game: 'sports_esports', FileTools: 'files', FileManager: 'files', Filesystem: 'files', FileTransfer: 'files',
    Settings: 'settings', DesktopSettings: 'settings', HardwareSettings: 'settings', TerminalEmulator: 'terminal', ConsoleOnly: 'terminal',
    Utility: 'build', Monitor: 'monitor_heart', Midi: 'graphic_eq', Mixer: 'graphic_eq', AudioVideoEditing: 'video_settings',
    AudioVideo: 'music_video', Video: 'videocam', Building: 'construction', Graphics: 'photo_library', TV: 'tv', System: 'host', Office: 'content_paste',
});

export function windowIcon(win, fallback = 'terminal') {
    const cats = win ? (Shell.WindowTracker.get_default().get_window_app(win)?.get_app_info()?.get_categories?.() ?? '').split(';') : [];
    return CATEGORIES.find(([k]) => cats.includes(k))?.[1] ?? fallback;
}

/** Runs fn once on the next idle, however often it is asked for. */
function coalesce(fn) {
    let id = 0;
    const run = () => {
        id ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            id = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        });
    };
    run.cancel = () => {
        if (id) GLib.source_remove(id);
        id = 0;
    };
    return run;
}

class Workspaces {
    constructor(ctx) {
        this._ctx = ctx;
        this.actor = new St.Widget({style_class: 'pd-bar-pill', width: BAR_INNER, x_align: CENTER, clip_to_allocation: true});
        this._ind = new St.Widget({style_class: 'pdb-primary', style: 'border-radius: 999px;', x: 4, width: CELL});
        this.actor.add_child(this._ind);
        const place = () => {
            this._ind.y = Math.round(this._start.value);
            this._ind.height = Math.max(1, Math.round(this._end.value - this._start.value));
        };
        this._start = new Tween(this.actor, 4, place);
        this._end = new Tween(this.actor, 4 + CELL, place);
        this._cells = Array.from({length: SHOWN}, (_, i) => this._makeCell(i));
        this._sync = coalesce(() => this._update());
        const wm = global.workspace_manager;
        this._ids = [
            [wm, wm.connect('active-workspace-changed', () => this._update())],
            [wm, wm.connect('notify::n-workspaces', () => this._sync())],
            [global.window_manager, global.window_manager.connect('map', () => this._sync())],
            [global.window_manager, global.window_manager.connect('destroy', () => this._sync())],
            [global.display, global.display.connect('window-entered-monitor', () => this._sync())],
        ];
        const tracker = Shell.WindowTracker.get_default();
        this._ids.push([tracker, tracker.connect('tracked-windows-changed', () => this._sync())]);
        this._update();
    }

    _makeCell(i) {
        const actor = new St.Button({reactive: true, track_hover: true, x: 4, y: 4 + i * (CELL + 4), width: CELL, accessible_name: `Workspace ${i + 1}`});
        const box = new St.BoxLayout({...VERTICAL, x_align: CENTER, y_align: START});
        const shape = new Shape(this._ctx, {size: CELL, shape: 'circle', role: 'outlineVariant', scale: 1 / 4});
        const wins = new St.BoxLayout({...VERTICAL, x_align: CENTER});
        box.add_child(shape.actor);
        box.add_child(wins);
        actor.set_child(box);
        this.actor.add_child(actor);
        const cell = {actor, shape, wins, index: i, key: '', focused: false};
        actor.connect('clicked', () => {
            const wm = global.workspace_manager;
            // with dynamic workspaces the ones past the end don't exist yet: go to the spare one
            wm.get_workspace_by_index(Math.min(cell.index, wm.n_workspaces - 1))?.activate(global.get_current_time());
        });
        return cell;
    }

    _update() {
        const wm = global.workspace_manager;
        const active = wm.get_active_workspace_index();
        const base = Math.floor(active / SHOWN) * SHOWN;
        let y = 4;
        this._cells.forEach((c, i) => {
            c.index = base + i;
            const ws = c.index < wm.n_workspaces ? wm.get_workspace_by_index(c.index) : null;
            const wins = (ws?.list_windows() ?? []).filter(w => !w.skip_taskbar && !(w.on_all_workspaces && c.index !== active));
            const focused = c.index === active;
            const names = wins.slice(0, MAX_ICONS).map(w => windowIcon(w));
            const key = `${focused}|${names.join()}`;
            if (key !== c.key) {
                c.key = key;
                c.wins.destroy_all_children();
                names.forEach(n => c.wins.add_child(icon(n, 17, focused ? 'onPrimary' : 'onSurfaceVariant', {height: WIN})));
            }
            c.shape.set({
                role: focused ? 'onPrimary' : wins.length ? 'onSurface' : 'outlineVariant',
                scale: focused ? 2 / 3 : wins.length ? 1 / 3 : 1 / 4,
                ...(focused === c.focused ? focused ? {} : {shape: wins.length ? 'square' : 'circle'}
                    : {shape: focused ? FOCUS_SHAPES[Math.floor(Math.random() * FOCUS_SHAPES.length)] : wins.length ? 'square' : 'circle'}),
            });
            c.focused = focused;
            const h = CELL + (names.length ? names.length * WIN + 2 : 0);
            c.actor.height = h;
            if (c.actor.mapped) c.actor.ease({y, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_QUINT});
            else c.actor.y = y;
            if (focused) {
                // the leading edge arrives first, the trailing one follows (activeTrail)
                const up = y < this._start.target;
                const slow = {...SPATIAL, duration: SPATIAL.duration * 1.5};
                this._start.to(y, up ? SPATIAL : slow);
                this._end.to(y + h, up ? slow : SPATIAL);
            }
            y += h + 4;
        });
        if (this.actor.mapped) this.actor.ease({height: y, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_QUINT});
        else this.actor.height = y;
    }

    scroll(d) {
        const wm = global.workspace_manager;
        const i = Math.min(wm.n_workspaces - 1, Math.max(0, wm.get_active_workspace_index() - d));
        wm.get_workspace_by_index(i).activate(global.get_current_time());
    }

    destroy() {
        this._sync.cancel();
        for (const [o, id] of this._ids) o.disconnect(id);
        this._start.destroy();
        this._end.destroy();
    }
}

class ActiveWindow {
    constructor() {
        this.actor = new St.Widget({width: BAR_INNER, x_align: CENTER, y_expand: true, y_align: FILL, clip_to_allocation: true});
        this._icon = icon('desktop_windows', 22, 'primary');
        this.actor.add_child(this._icon);
        this._labels = [0, 1].map(() => {
            const l = text('', 'body-m', 'primary', {opacity: 0, rotation_angle_z: 90});
            this.actor.add_child(l);
            return l;
        });
        this._cur = 0;
        this._sync = coalesce(() => this._place());
        this.actor.connect('notify::height', () => this._sync());
        this._id = global.display.connect('notify::focus-window', () => this._follow());
        this._follow();
    }

    _follow() {
        const w = global.display.focus_window;
        if (this._win) this._win.disconnect(this._tid);
        this._win = w && !w.skip_taskbar ? w : null;
        this._tid = this._win ? this._win.connect('notify::title', () => this._sync()) : 0;
        this._sync();
    }

    get window() {
        return this._win;
    }

    _place() {
        const H = this.actor.height;
        if (H < 60) return;
        this._icon.setName(windowIcon(this._win, 'desktop_windows'));
        const title = this._win?.title || 'Desktop';
        let l = this._labels[this._cur];
        if (l.text !== title) {
            const old = l;
            this._cur ^= 1;
            l = this._labels[this._cur];
            l.text = title;
            old.ease({opacity: 0, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            l.ease({opacity: 255, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        l.width = -1;    // or it would report the width it was given for an earlier title
        const [, nat] = l.get_preferred_width(-1);
        const [, lh] = l.get_preferred_height(-1);
        const len = Math.min(Math.ceil(nat), H - 30);
        const top = Math.round((H - (30 + len)) / 2);
        l.width = len;
        // turned a quarter clockwise about its top-left corner, so it hangs left of x
        l.set_position(Math.round((BAR_INNER + lh) / 2), top + 30);
        this._icon.set_position((BAR_INNER - 22) / 2, top);
        this.extent = [top, top + 30 + len];
    }

    destroy() {
        this._sync.cancel();
        global.display.disconnect(this._id);
        if (this._win) this._win.disconnect(this._tid);
    }
}

// Main.panel items Caelestia replaces; everything else (extensions, privacy icons) moves to the tray
const REPLACED = ['activities', 'appMenu', 'dateMenu', 'quickSettings'];

class Tray {
    constructor() {
        this.actor = col(6, {style_class: 'pd-tray', width: BAR_INNER, x_align: CENTER, visible: false});
        this.more = icon('expand_more', 22, 'onSurfaceVariant', {reactive: true, visible: false});
        this.actor.add_child(this.more);
        this.overflow = col(4, {style_class: 'pd-tray', x_expand: true});
        this._homes = new Map();
        this._sync = coalesce(() => this._collect());
        this._boxes = [Main.panel._leftBox, Main.panel._centerBox, Main.panel._rightBox];
        this._ids = this._boxes.map(b => [b, b.connect('child-added', () => this._sync())]);
        this._collect();
        // labels (sensor read-outs and the like) only know their width once they have data
        this._later = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => {
            this._later = 0;
            this._sort();
            return GLib.SOURCE_REMOVE;
        });
    }

    _collect() {
        const skip = new Set(REPLACED.map(r => Main.panel.statusArea[r]?.container).filter(Boolean));
        for (const box of this._boxes) {
            box.get_children().forEach((c, index) => {
                if (skip.has(c)) return;
                const id = c.connect('destroy', () => {
                    this._homes.delete(c);
                    this._show();
                });
                const vis = c.connect('notify::visible', () => this._sync());
                this._homes.set(c, {box, index, ids: [id, vis], menu: this._sideways(c)});
                box.remove_child(c);
                c.x_align = CENTER;
                this.actor.add_child(c);
            });
        }
        this._sort();
    }

    /** Menus of tray items open to the right of the bar instead of below it. */
    _sideways(container) {
        const menu = container.get_first_child()?.menu;
        const bp = menu?._boxPointer;
        if (!bp) return null;
        const side = bp._userArrowSide;
        bp._userArrowSide = St.Side.LEFT;
        return {bp, side};
    }

    _sort() {
        for (const c of this._homes.keys()) {
            if (!c.get_stage()) continue;    // parked in the closed overflow popout
            const [, w] = c.get_preferred_width(-1);
            const to = w > BAR_INNER + 4 ? this.overflow : this.actor;
            if (c.get_parent() !== to) {
                c.get_parent()?.remove_child(c);
                to.add_child(c);
            }
        }
        this._show();
    }

    _show() {
        const shown = p => p.get_children().some(c => c !== this.more && c.visible);
        this.more.visible = shown(this.overflow);
        this.actor.set_child_above_sibling(this.more, null);
        this.actor.visible = shown(this.actor) || this.more.visible;
    }

    /** True while a menu opened from the overflow popout is up. */
    get menuOpen() {
        return this.overflow.get_children().some(c => c.get_first_child()?.menu?.isOpen);
    }

    destroy() {
        this._sync.cancel();
        if (this._later) GLib.source_remove(this._later);
        for (const [o, id] of this._ids) o.disconnect(id);
        // lowest index first, so everything lands back where it was
        for (const [c, h] of [...this._homes].sort((a, b) => a[1].index - b[1].index)) {
            h.ids.forEach(id => c.disconnect(id));
            c.get_parent()?.remove_child(c);
            c.x_align = FILL;
            if (h.menu) h.menu.bp._userArrowSide = h.menu.side;
            h.box.insert_child_at_index(c, Math.min(h.index, h.box.get_n_children()));
        }
        this._homes.clear();
        this.overflow.destroy();
    }
}

class Clock {
    constructor(ctx) {
        this._ctx = ctx;
        this.actor = new St.Button({style_class: 'pd-bar-hot', width: BAR_INNER, x_align: CENTER, reactive: true, track_hover: true, can_focus: true, accessible_name: 'Clock'});
        const c = col(2, {x_align: CENTER, style: 'spacing: 2px; padding: 5px 0;'});
        this._timer = col(0, {x_align: CENTER, visible: false, style: 'padding-bottom: 4px;'});
        this._timer.add_child(icon('timer', 18, 'primary'));
        this._timerText = text('', 'label-s', 'primary', {x_align: CENTER});
        this._timer.add_child(this._timerText);
        c.add_child(this._timer);
        const cal = new St.Widget({layout_manager: new Clutter.BinLayout(), x_align: CENTER});
        cal.add_child(icon('calendar_month', 22, 'tertiary', {style: 'margin: 0 3px;'}));
        this._dot = new St.Widget({style_class: 'pd-unread', width: 8, height: 8, x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.END, y_align: START, visible: false});
        cal.add_child(this._dot);
        c.add_child(cal);
        // tighter than the font's own line height, like upstream's stacked digits
        this._h = text('', 'bar-clock', 'tertiary', {x_align: CENTER, height: 18});
        this._m = text('', 'bar-clock', 'tertiary', {x_align: CENTER, height: 18});
        this._ap = text('', 'label-s', 'tertiary', {x_align: CENTER, height: 13});
        [this._h, this._m, this._ap].forEach(l => c.add_child(l));
        this.actor.set_child(c);
        this.actor.connect('clicked', () => ctx.shell.toggle('dashboard'));
        // fires when the minute, the time zone or the clock format changes, also after a suspend
        this._clock = new GnomeDesktop.WallClock();
        this._ids = [
            [this._clock, this._clock.connect('notify::clock', () => this._tick())],
            [ctx.interfaceSettings, ctx.interfaceSettings.connect('changed::clock-format', () => this._tick())],
            [ctx.notifications, ctx.notifications.connect('changed', () => this._syncDot())],
            ...['tick', 'changed'].map(s => [ctx.timer, ctx.timer.connect(s, () => this._syncTimer())]),
            [ctx.reminders, ctx.reminders.connect('changed', () => this._syncDot())],
        ];
        this._tick();
        this._syncDot();
        this._syncTimer();
    }

    _tick() {
        const now = GLib.DateTime.new_now_local();
        const twelve = this._ctx.clockFormat() === '12h';
        const set = (l, s) => {
            if (l.text !== s) l.text = s;
        };
        set(this._h, now.format(twelve ? '%I' : '%H'));
        set(this._m, now.format('%M'));
        set(this._ap, twelve ? (now.get_hour() >= 12 ? 'pm' : 'am') : '');
        this._ap.visible = twelve;
    }

    _syncTimer() {
        const t = this._ctx.timer;
        this._timer.visible = t.running || (t.mode === 'countdown' ? t.remaining < t.duration && t.remaining > 0 : t.elapsed > 0);
        if (this._timerText.text !== t.display) this._timerText.text = t.display;
    }

    get timerText() {
        return this._timer.visible ? this._timerText.text : null;
    }

    _syncDot() {
        const overdue = this._ctx.reminders.pending.some(r => r.due && r.due <= Date.now());
        this._dot.visible = overdue || this._ctx.notifications.count > 0;
    }

    destroy() {
        for (const [o, id] of this._ids) o.disconnect(id);
        this._clock = null;
    }
}

class StatusIcons {
    constructor(ctx) {
        const s = this._s = ctx.status;
        this.actor = new St.Button({style_class: 'pd-bar-pill', width: BAR_INNER, x_align: CENTER, reactive: true, can_focus: true, accessible_name: 'Quick settings'});
        const c = col(6, {x_align: CENTER, style: 'spacing: 6px; padding: 12px 0;'});
        this.actor.set_child(c);
        const mk = (id, name) => {
            const i = icon(name, 22, 'secondary');
            i._popout = id;
            c.add_child(i);
            return i;
        };
        this._caps = mk('lockstatus', 'keyboard_capslock_badge');
        this._num = mk('lockstatus', 'looks_one');
        this._net = mk('network', 'wifi_off');
        this._bt = mk('bluetooth', 'bluetooth_disabled');
        this._bat = mk('battery', 'balance');
        this.items = [this._caps, this._num, this._net, this._bt, this._bat];
        this.actor.connect('clicked', () => ctx.shell.openQuickSettings());
        this._ids = ['locks', 'network', 'bluetooth', 'battery'].map(e => s.connect(e, () => this._update()));
        this._update();
    }

    _update() {
        const s = this._s;
        this._caps.visible = s.caps;
        this._num.visible = s.num;
        this._net.setName(s.networkIcon);
        this._bt.visible = s.hasBluetooth;
        this._bt.setName(s.bluetoothIcon);
        this._bat.visible = !!(s.battery || s.profile);
        this._bat.setName(s.batteryIcon);
        this._bat.setRole(s.battery && !s.battery.charging && s.battery.pct < 20 ? 'error' : 'secondary');
    }

    destroy() {
        this._ids.forEach(id => this._s.disconnect(id));
    }
}

export class Bar {
    constructor(ctx) {
        this._ctx = ctx;
        this.actor = new St.BoxLayout({name: 'pastelBar', ...VERTICAL, reactive: true, width: BAR_W, style: `padding: ${V_PAD}px 0; spacing: ${SPACING}px;`});
        const logo = new St.Button({style_class: 'pd-bar-hot', width: 36, height: 36, x_align: CENTER, reactive: true, track_hover: true, can_focus: true, accessible_name: 'Launcher'});
        const os = GLib.get_os_info('LOGO') ?? 'start-here';
        logo.set_child(new St.Icon({style_class: 'pdc-tertiary', icon_size: 24, x_align: CENTER, y_align: CENTER,
            gicon: Gio.ThemedIcon.new_from_names([`${os}-symbolic`, `${GLib.get_os_info('ID')}-logo-symbolic`, 'start-here-symbolic', 'view-app-grid-symbolic'])}));
        logo.connect('clicked', () => ctx.shell.toggle('launcher'));
        this.workspaces = new Workspaces(ctx);
        this.window = new ActiveWindow();
        // with the wheel open, the title takes the click too: hover, scroll, click without leaving the bar
        this.window.actor.reactive = true;
        this.window.actor.connect('button-release-event', (_a, ev) => {
            if (ev.get_button() === Clutter.BUTTON_PRIMARY) ctx.shell.popouts.switcher?.activate();
            return Clutter.EVENT_PROPAGATE;
        });
        this.tray = new Tray();
        this.clock = new Clock(ctx);
        this.status = new StatusIcons(ctx);
        const power = new St.Button({style_class: 'pd-bar-hot', width: 36, height: 36, x_align: CENTER, reactive: true, track_hover: true, can_focus: true, accessible_name: 'Session'});
        power.set_child(icon('power_settings_new', 22, 'error'));
        power.connect('clicked', () => ctx.shell.toggle('session'));
        this.entries = [logo, this.workspaces.actor, this.window.actor, this.tray.actor, this.clock.actor, this.status.actor, power];
        this.entries.forEach(e => this.actor.add_child(e));
        this.actor.connect('scroll-event', (_a, ev) => {
            this._scroll(ev);
            return Clutter.EVENT_STOP;
        });
    }

    _within(actor, y, slack = 0) {
        if (!actor.visible || !actor.mapped) return null;
        const [, ay] = actor.get_transformed_position();
        const top = ay - this._ctx.shell.monitor.y, h = actor.height;
        return y >= top - slack && y < top + h + slack ? top + h / 2 : null;
    }

    /** Which popout belongs to this height on the bar: {name, center} or null. */
    popoutAt(y) {
        for (const i of this.status.items) {
            const c = this._within(i, y, 3);
            if (c !== null) return {name: i._popout, center: c};
        }
        const more = this._within(this.tray.more, y, 3);
        if (more !== null) return {name: 'tray', center: more};
        const w = this.window;
        const wheel = this._ctx.settings.get_string('title-flyout') === 'switcher';
        if ((w.window || wheel) && w.extent && this._within(w.actor, y) !== null) {
            const [, ay] = w.actor.get_transformed_position();
            const top = ay - this._ctx.shell.monitor.y;
            if (y >= top + w.extent[0] && y <= top + w.extent[1] && (!wheel || switchable().length))
                return {name: wheel ? 'switcher' : 'activewindow', center: top + (w.extent[0] + w.extent[1]) / 2};
        }
        return null;
    }

    _scroll(ev) {
        const d = scrollStep(ev);
        if (!d) return;
        const [, sy] = ev.get_coords();
        const m = this._ctx.shell.monitor, y = sy - m.y, s = this._ctx.status;
        if (this._within(this.workspaces.actor, y) !== null) {
            this.workspaces.scroll(d);
        } else if (this._ctx.shell.popouts.switcher && this._within(this.window.actor, y) !== null) {
            this._ctx.shell.popouts.switcher.step(-d);
        } else if (y < m.height / 2) {
            s.setVolume(s.volume + d * 0.05);
            this._ctx.shell.flashOsd();
        } else if (s.brightness !== null) {
            s.setBrightness(s.brightness + d * 0.05);
            this._ctx.shell.flashOsd();
        }
    }

    destroy() {
        // the tray gives its borrowed indicators back before anything here is destroyed
        this.tray.destroy();
        [this.workspaces, this.window, this.clock, this.status].forEach(p => p.destroy());
        this.actor.destroy();
    }
}
