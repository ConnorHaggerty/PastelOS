// The window wheel: what the title on the bar can open instead of the window's preview.
// Point at an icon or scroll to choose, click to go there; a middle click closes the window.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {SIZE, HUB, MAX_WINDOWS, iconSize, slotAngle, slotPosition, nearestTurn, hit} from '../lib/wheel.js';
import {bezier, SPATIAL} from '../lib/easing.js';
import {text, col, materialIcon, scrollStep, windowPreview, Shape} from './kit.js';
import {Tween} from './tween.js';

const {CENTER} = Clutter.ActorAlign;
const M = Clutter.AnimationMode;
const LINEAR = [0, 0, 1, 1];
const OPEN_MS = 720, STAGGER = 0.4;     // the last icon sets off after this share of the opening
const HOVER_MS = 60;                    // crossing the ring on the way to the middle chooses nothing
const MARKS = ['cookie9', 'clover4', 'sunny', 'cookie7', 'cookie12', 'cookie6'];
const arrive = bezier(...SPATIAL.curve);

/** Windows of every workspace, most recently used first. */
export function switchable() {
    const wins = global.display.get_tab_list(Meta.TabList.NORMAL, null).map(w => (w.is_attached_dialog() ? w.get_transient_for() : w));
    return [...new Set(wins)].filter(w => w && !w.skip_taskbar).slice(0, MAX_WINDOWS);
}

export class Switcher {
    /** `onDone` runs when a window was chosen or none is left. */
    constructor(ctx, onDone) {
        this._onDone = onDone;
        this._hover = 0;
        this.actor = new St.Widget({width: SIZE, height: SIZE, reactive: true, accessible_name: 'Windows'});
        const wins = switchable();
        const n = wins.length, size = iconSize(n);

        this._mark = new Shape(ctx, {size: size + 22, shape: MARKS[0], role: 'primary'});
        this._mark.actor.set_pivot_point(0.5, 0.5);
        this.actor.add_child(this._mark.actor);
        this._hub = new St.Widget({style_class: 'pdb-surfaceContainerHigh', style: 'border-radius: 999px;', width: HUB, height: HUB,
            x: (SIZE - HUB) / 2, y: (SIZE - HUB) / 2, clip_to_allocation: true});
        this._hub.set_pivot_point(0.5, 0.5);
        this.actor.add_child(this._hub);

        const tracker = Shell.WindowTracker.get_default();
        this._slots = wins.map((win, i) => {
            const app = tracker.get_window_app(win);
            const actor = new St.Bin({width: size, height: size, child: app?.create_icon_texture(size)
                ?? new St.Icon({gicon: materialIcon('desktop_windows'), icon_size: size, style_class: 'pdc-onSurface'})});
            actor.set_pivot_point(0.5, 0.5);
            this.actor.add_child(actor);
            const angle = slotAngle(i, n);
            const slot = {win, app, actor, size, from: angle, to: angle};
            slot.id = win.connect('unmanaged', () => this._remove(slot));
            return slot;
        });

        const place = () => this._place();
        this._open = new Tween(this.actor, 0, place);
        this._spread = new Tween(this.actor, 1, place);
        this._turn = new Tween(this.actor, slotAngle(0, n), place);

        this.actor.connect('motion-event', (_a, ev) => {
            this._point(this._at(ev));
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('leave-event', () => {
            this._point(null);
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('scroll-event', (_a, ev) => {
            this.step(-scrollStep(ev));
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('button-release-event', (_a, ev) => {
            const at = this._at(ev);
            if (at === null) return Clutter.EVENT_PROPAGATE;
            if (at !== 'hub') this.select(at);
            if (ev.get_button() === Clutter.BUTTON_MIDDLE) this.selected?.win.delete(global.get_current_time());
            else if (ev.get_button() === Clutter.BUTTON_PRIMARY) this.activate();
            return Clutter.EVENT_PROPAGATE;
        });
        this.actor.connect('destroy', () => this._destroyed());

        // like Alt+Tab: start on the window before this one
        this.select(n > 1 && wins[0] === global.display.focus_window ? 1 : 0);
        this._place();
    }

    /** Call once it is on the stage. */
    start() {
        this._open.to(1, {curve: LINEAR, duration: OPEN_MS});
    }

    get selected() {
        return this._slots[this._index] ?? null;
    }

    get count() {
        return this._slots.length;
    }

    select(i) {
        const slot = this._slots[i];
        if (!slot || slot === this._shown) return;
        const first = !this._shown;
        this._index = i;
        const to = nearestTurn(this._turn.target, slot.to), way = to - this._turn.target;
        if (first) this._turn.snap(to);
        else this._turn.to(to);
        this._mark.set({shape: MARKS[i % MARKS.length]});
        for (const s of this._slots) s.actor.ease({opacity: s === slot ? 255 : 190, duration: 200, mode: M.EASE_OUT_QUAD});
        this._show(slot, first ? 0 : Math.sign(way));
    }

    step(d) {
        const n = this._slots.length;
        if (d && n) this.select((this._index + d + n) % n);
    }

    activate() {
        const win = this.selected?.win;
        this._onDone();
        if (win) Main.activateWindow(win);    // goes to its workspace too
    }

    /** A finger at a stage position: selects at once. False when it is not on the wheel. */
    touch(x, y) {
        const at = this._hit(x, y);
        if (typeof at === 'number') this.select(at);
        return at !== null;
    }

    // ── inside ──
    _hit(sx, sy) {
        const [ok, x, y] = this.actor.transform_stage_point(sx, sy);
        return ok ? hit(x, y, this._slots.length) : null;
    }

    _at(ev) {
        return this._hit(...ev.get_coords());
    }

    _point(at) {
        if (at === this._pointed) return;
        this._pointed = at;
        if (this._hover) GLib.source_remove(this._hover);
        this._hover = 0;
        if (typeof at !== 'number') return;
        this._hover = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_MS, () => {
            this._hover = 0;
            this.select(at);
            return GLib.SOURCE_REMOVE;
        });
    }

    /** The middle: the new window drifts in the way the marker moves, the old one drifts out. */
    _show(slot, way) {
        const old = this._layer;
        this._shown = slot;
        const {win, app} = slot;
        const layer = this._layer = col(4, {width: HUB, height: HUB, style: 'padding: 34px 22px 0 22px; spacing: 4px;'});
        const view = windowPreview(win, HUB - 58, 104);
        const box = new St.Bin({height: 108, x_expand: true, x_align: CENTER, y_align: CENTER});
        box.set_child(view ?? new St.Icon({gicon: materialIcon('desktop_windows'), icon_size: 48, style_class: 'pdc-onSurfaceVariant'}));
        layer.add_child(box);
        layer.add_child(text(win.title || app?.get_name() || '', 'body-mb', 'onSurface', {x_align: CENTER}));
        const ws = win.get_workspace();
        const where = win.minimized ? 'Minimised' : win.on_all_workspaces || !ws ? 'All workspaces'
            : ws.active ? 'This workspace' : `Workspace ${ws.index() + 1}`;
        layer.add_child(text(where, 'body-s', 'onSurfaceVariant', {x_align: CENTER}));
        this._hub.add_child(layer);
        if (!way) {
            old?.destroy();
            return;
        }
        layer.set({opacity: 0, translation_x: 46 * way});
        layer.ease({opacity: 255, translation_x: 0, duration: 320, mode: M.EASE_OUT_QUINT});
        old?.ease({opacity: 0, translation_x: -46 * way, duration: 180, mode: M.EASE_OUT_QUAD, onStopped: () => old.destroy()});
    }

    _remove(slot) {
        slot.win.disconnect(slot.id);
        slot.id = 0;
        const i = this._slots.indexOf(slot);
        const p = this._spread.value;
        for (const s of this._slots) s.from += (s.to - s.from) * p;
        this._slots.splice(i, 1);
        const n = this._slots.length;
        slot.actor.ease({opacity: 0, scale_x: 0, scale_y: 0, duration: 180, mode: M.EASE_IN_QUAD, onStopped: () => slot.actor.destroy()});
        if (!n) {
            this._onDone();
            return;
        }
        this._slots.forEach((s, k) => {
            s.to = nearestTurn(s.from, slotAngle(k, n));
        });
        this._spread.snap(0);
        this._spread.to(1);
        const next = this._shown === slot ? Math.min(i, n - 1) : this._slots.indexOf(this._shown);
        this._shown = null;    // the ring moved, so the marker has to follow even if the window is the same
        this._pointed = undefined;
        const at = this._turn.value;
        this.select(next);
        this._turn.snap(at);
        this._turn.to(nearestTurn(at, this._slots[next].to));
    }

    /** Icons spiral out of the middle one after the other, overshooting a little. */
    _place() {
        const t = this._open.value, n = this._slots.length, spread = this._spread.value;
        const progress = k => arrive(Math.min(1, Math.max(0, (t - k * STAGGER) / (1 - STAGGER))));
        this._slots.forEach((s, i) => {
            const p = progress(n > 1 ? i / (n - 1) : 0);
            const [x, y] = slotPosition(s.from + (s.to - s.from) * spread - (1 - p) * 1.1, p);
            s.actor.set_position(Math.round(x - s.size / 2), Math.round(y - s.size / 2));
            s.actor.scale_x = s.actor.scale_y = Math.max(0, p);
        });
        const p = progress(0.5), m = this._mark.actor, a = this._turn.value;
        const [x, y] = slotPosition(a - (1 - p) * 1.1, p);
        m.set_position(Math.round(x - m.width / 2), Math.round(y - m.height / 2));
        m.scale_x = m.scale_y = Math.max(0, p);
        m.rotation_angle_z = a * 180 / Math.PI * 1.5;    // it rolls along the ring
        const h = progress(0);
        this._hub.scale_x = this._hub.scale_y = 0.7 + 0.3 * h;
        this._hub.opacity = Math.round(255 * Math.min(1, h));
    }

    _destroyed() {
        if (this._hover) GLib.source_remove(this._hover);
        this._hover = 0;
        for (const s of this._slots) if (s.id) s.win.disconnect(s.id);
        this._slots = [];
        [this._open, this._spread, this._turn].forEach(t => t.destroy());
    }
}
