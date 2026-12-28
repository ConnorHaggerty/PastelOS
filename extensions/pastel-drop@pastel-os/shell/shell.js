// The Caelestia drawer window (modules/drawers): one actor covering the main monitor that holds the
// surface, the bar and every panel that flows out of the border, and decides what is open.
// Layout and pointer rules live in lib/drawers.js; this file applies them to GNOME Shell.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {BAR_W, BORDER, ROUNDING, PANEL_RADIUS, DRAWERS, layout, blobRects, popoutRadius, interact, contains, newState} from '../lib/drawers.js';
import {hexToRgba} from '../lib/geometry.js';
import {SPATIAL} from '../lib/easing.js';
import {INSTANT, chrome, hasKeyboard, silenceStockSuper} from '../lib/compat.js';
import {Tween} from './tween.js';
import {Surface, dropPipeline} from './surface.js';
import {Bar} from './bar.js';
import {Popouts} from './popouts.js';
import {Launcher} from './launcher.js';
import {Session, Osd, Sidebar, Utilities} from './panels.js';

const OSD_MS = 2000, DWELL_MS = 90, WATCH_MS = 200;
const TAP_SLOP = 14;                                  // a finger that moved less than this tapped
const TAP_POPOUTS = ['activewindow', 'switcher', 'tray'];    // the status icons open Quick Settings instead
const MODAL = ['launcher', 'session', 'sidebar'];
const GLASS_ALPHA = 0.82;
const RAISED = ['dashboard', 'launcher', 'session', 'sidebar', 'utilities'];

export class CaelestiaShell {
    /** `makeDashboard(ctx)` builds the dashboard panel (drop.js). */
    constructor(ctx, makeDashboard) {
        ctx.shell = this;
        this._ctx = ctx;
        this.state = newState();
        this._pressed = false;
        this._grab = null;
        this._touch = null;    // the last touch, until the mouse moves again
        this._timers = {};
        this._ids = [];
        this._live = new Set();    // open drawers, shown even while still tucked behind their edge

        const lm = Main.layoutManager, ui = lm.uiGroup;
        ui.add_style_class_name('pastel-shell');
        this.root = new St.Widget({name: 'pastelShell', clip_to_allocation: true, reactive: false});
        lm.addChrome(this.root, chrome({affectsInputRegion: false, trackFullscreen: true}));
        ui.set_child_above_sibling(Main.messageTray, this.root);    // banners lie on the surface

        this._scrim = new St.Widget({style_class: 'pd-scrim-session', opacity: 0});
        this.root.add_child(this._scrim);
        this._glass = new Map();
        for (const id of ['bar', ...DRAWERS]) {
            const g = new St.Widget({style_class: 'pd-glass bms-popup-blur-target', visible: false,
                style: `border-radius: ${id === 'bar' ? 0 : PANEL_RADIUS}px;`});
            g.connect('style-changed', () => this._syncGlass());
            this._glass.set(id, g);
            this.root.add_child(g);
        }
        this.surface = new Surface({bar: BAR_W});
        this.root.add_child(this.surface);
        this._edges = ['top', 'right', 'bottom'].map(side => {
            const e = new St.Widget({name: `pastelEdge-${side}`, reactive: true});
            this.root.add_child(e);
            return e;
        });

        this.popouts = new Popouts(ctx);
        this.panels = {
            dashboard: makeDashboard(ctx), launcher: new Launcher(ctx), session: new Session(ctx), osd: new Osd(ctx),
            sidebar: new Sidebar(ctx), utilities: new Utilities(ctx), popout: this.popouts,
        };
        this._holders = {};
        this._off = {};
        this._w = {};
        this._h = {};
        const place = () => this._place();
        for (const id of DRAWERS) {
            const holder = this._holders[id] = new St.Widget({name: `pastel-${id}`, reactive: true, clip_to_allocation: true, visible: false});
            holder.add_child(this.panels[id].actor);
            this.root.add_child(holder);
            this._off[id] = new Tween(this.root, 1, place);
            this._w[id] = new Tween(this.root, id === 'sidebar' ? 430 : 1, place);
            this._h[id] = new Tween(this.root, 1, place);
        }
        this._center = new Tween(this.root, 0, place);
        this._round = new Tween(this.root, 0, place);    // 1: the popout is the round window wheel
        this._keyboard = new Tween(this.root, 0, place);
        this.bar = new Bar(ctx);
        this.root.add_child(this.bar.actor);

        for (const a of [this.bar.actor, ...this._edges]) lm.trackChrome(a, chrome({affectsStruts: true, affectsInputRegion: true, trackFullscreen: false}));
        for (const h of Object.values(this._holders)) lm.trackChrome(h, chrome({affectsStruts: false, affectsInputRegion: true, trackFullscreen: false}));
        // each needs its own: the root only sees events while it is reactive, and a drag that opens a panel
        // still sends its release to the edge it began on
        for (const a of [this.root, this.bar.actor, ...this._edges, ...Object.values(this._holders)]) a.connect('captured-event', (_a, ev) => this._event(ev));

        this._extra = [];
        this._ids.push(
            [lm, lm.connect('monitors-changed', () => this._relocate())],
            [Main.keyboard, Main.keyboard.connect('visibility-changed', () => this._syncKeyboard())],
            [lm.keyboardBox, lm.keyboardBox.connect('notify::height', () => this._syncKeyboard())],
            [Main.overview, Main.overview.connect('showing', () => this.closeAll())],
            [ctx.theme, ctx.theme.connect('changed', () => this._paint())],
            [this.root, this.root.connect('notify::visible', () => {
                if (!this.root.visible) this.closeAll();
            })]);
        this._takeOver();
        this._relocate();
        this._paint();
    }

    // ── replacing the stock pieces ──
    _takeOver() {
        const ctx = this._ctx;
        // The panel stays alive (indicators, message list and menus all belong to it) but squashed to
        // nothing. Hiding it, or giving it no height, makes Blur my Shell lose the clip of its panel
        // blur and spread it over the whole screen; and the banner position is tied to its visibility.
        const box = Main.layoutManager.panelBox;
        Main.layoutManager.untrackChrome(box);    // no strut, no input region
        box.scale_y = 0;
        this._ids.push([box, box.connect('notify::scale-y', () => {
            if (box.scale_y !== 0 && !this._dead) box.scale_y = 0;
        })]);

        // Super+V / Super+M ask for the stock message tray
        const date = Main.panel.statusArea.dateMenu;
        if (date) {
            this._ids.push([date.menu, date.menu.connect('open-state-changed', (_m, open) => {
                if (!open) return;
                date.menu.close(INSTANT);
                // from 51 the menu only draws itself after this signal, so close it again once it has
                Promise.resolve().then(() => date.menu.isOpen || date.menu.close(INSTANT));
                this.set('sidebar', true);
            })]);
        }
        // Quick Settings (Super+S or a click on the status icons) opens beside the bar
        const qs = Main.panel.statusArea.quickSettings;
        const bp = qs?.menu?._boxPointer;
        if (bp) {
            this._qs = {menu: qs.menu, source: qs.menu.sourceActor, side: bp._userArrowSide};
            qs.menu.sourceActor = this.bar.status.actor;
            bp._userArrowSide = St.Side.LEFT;
        }

        // volume and brightness use our OSD; everything else keeps GNOME's
        const osd = Main.osdWindowManager;
        this._osdFns = {};
        for (const fn of ['show', 'showOne', 'showAll']) {
            const real = osd[fn];
            if (typeof real !== 'function') continue;
            this._osdFns[fn] = Object.hasOwn(osd, fn) ? real : null;
            osd[fn] = (...args) => {
                const gicon = args.find(a => a?.to_string && typeof a !== 'string');
                if (this.root.visible && /audio-volume|display-brightness/.test(gicon?.to_string() ?? '')) this.flashOsd();
                else real.apply(osd, args);
            };
        }

        // notification banners slide out of the top right corner of the surface
        const tray = Main.messageTray, bin = tray._bannerBin;
        this._bannerAlign = tray.bannerAlignment;
        tray.bannerAlignment = Clutter.ActorAlign.END;
        if (bin) {
            bin.translation_x = -6;
            bin.translation_y = 6;
            this._ids.push(...['notify::y', 'notify::allocation', 'child-added', 'child-removed', 'notify::mapped']
                .map(s => [bin, bin.connect(s, () => this._place())]));
        }

        // Super opens the launcher; pressing it again goes on to the overview
        this._overlayId = global.display.connect('overlay-key', () => {
            if (!this._ctx.settings.get_boolean('super-launcher')) return;
            if (this.state.launcher || Main.overview.visible) {
                this.closeAll();
                Main.overview.toggle();
            } else {
                this.set('launcher', true);
            }
        });
        this._stockOverlay = Main.overview._overview?.controls ?? null;
        this._ids.push([ctx.settings, ctx.settings.connect('changed::super-launcher', () => this._syncSuper())]);
        this._syncSuper();
    }

    /** The overview's own Super handler steps aside while ours is on. */
    _syncSuper() {
        const want = this._ctx.settings.get_boolean('super-launcher');
        const c = this._stockOverlay;
        if (!c || want === !!this._superTaken) return;
        this._superTaken = want;
        if (want) {
            this._restoreSuper = silenceStockSuper(c);
        } else {
            this._restoreSuper();
        }
        Main.wm.allowKeybinding('overlay-key', want ? Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP
            : Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
    }

    // ── geometry ──
    _relocate() {
        const lm = Main.layoutManager;
        this.closeAll();
        const m = this.monitor = lm.primaryMonitor;
        if (!m) return;
        this.root.set_position(m.x, m.y);
        for (const a of [this.root, this._scrim, this.surface]) a.set_size(m.width, m.height);
        this.bar.actor.set_position(0, 0);
        this.bar.actor.height = m.height;
        const [t, r, b] = this._edges;
        t.set_position(0, 0);
        t.set_size(m.width, BORDER);
        r.set_position(m.width - BORDER, 0);
        r.set_size(BORDER, m.height);
        b.set_position(0, m.height - BORDER);
        b.set_size(m.width, BORDER);
        const g = this._glass.get('bar');
        g.set_position(0, 0);
        g.set_size(BAR_W, m.height);
        g.show();
        this.surface.reset();
        this._center.snap(m.height / 2);
        this._borders();
        this.panels.dashboard.relayout();
        DRAWERS.forEach(id => this._measure(id));
        this._place();
    }

    _syncKeyboard() {
        const lm = Main.layoutManager;
        this._keyboard.to(Main.keyboard.visible && lm.keyboardMonitor === this.monitor ? lm.keyboardBox.height : 0);
    }

    /** Other monitors get the plain border, as Caelestia does for screens without a bar. */
    _borders() {
        this._extra.forEach(a => a.destroy());
        this._extra = [];
        const lm = Main.layoutManager;
        if (!this._ctx.settings.get_boolean('screen-frame')) return;
        for (const m of lm.monitors) {
            if (m === lm.primaryMonitor) continue;
            const s = new Surface({bar: BORDER, x: m.x, y: m.y, width: m.width, height: m.height});
            lm.addChrome(s, chrome({affectsInputRegion: false, trackFullscreen: true}));
            this._extra.push(s);
            for (const [x, y, w, h] of [[0, 0, m.width, BORDER], [0, m.height - BORDER, m.width, BORDER], [0, 0, BORDER, m.height], [m.width - BORDER, 0, BORDER, m.height]]) {
                const e = new St.Widget({x: m.x + x, y: m.y + y, width: w, height: h});
                lm.addChrome(e, chrome({affectsStruts: true, affectsInputRegion: false}));
                this._extra.push(e);
            }
        }
        this._paint();
    }

    bordersChanged() {
        this._borders();
    }

    _paint() {
        const t = this._ctx.theme;
        this.panels.dashboard.relayout();
        const c = hexToRgba(t.m3.surface, t.glass ? GLASS_ALPHA : t.tokens.surfaceAlpha);
        this.surface.setColor(c);
        for (const s of this._extra) s.setColor?.(hexToRgba(t.m3.surface, t.tokens.surfaceAlpha));
        DRAWERS.forEach(id => this.resized(id));
    }

    /** Blur my Shell tags what it blurs; only then may the surface be see-through. */
    _syncGlass() {
        const on = this._glass.get('bar')?.has_style_class_name('bms-popup-blurred') ?? false;
        if (on === this._ctx.theme.glass || this._timers.glass) return;
        this._after('glass', 0, () => {
            this._ctx.theme.setGlass(this._glass.get('bar').has_style_class_name('bms-popup-blurred'));
        });
    }

    /** Natural size of a drawer: animated while it is open, applied at once while it is away. */
    _measure(id) {
        if (id === 'sidebar') return;
        const a = this.panels[id].actor;
        const [, w] = a.get_preferred_width(-1);
        const [, h] = a.get_preferred_height(w);
        const room = this.monitor.height - BORDER * 2;
        const shown = this._off[id].value < 1;
        for (const [tw, v] of [[this._w[id], Math.ceil(w)], [this._h[id], Math.min(room, Math.ceil(h))]]) {
            if (shown) tw.to(v);
            else tw.snap(v);
        }
    }

    /** A panel's content changed size. */
    resized(id) {
        this._stale ??= new Set();
        this._stale.add(id);
        this._after('measure', 0, () => {
            const ids = this._stale;
            this._stale = null;
            ids.forEach(i => this._measure(i));
            this._place();
        });
    }

    get _offsets() {
        return Object.fromEntries(DRAWERS.map(id => [id, this._off[id].value]));
    }

    _bannerRect() {
        const bin = Main.messageTray._bannerBin;
        if (!bin?.mapped || !bin.get_n_children()) return [430, 0];
        return [Math.max(430, bin.width + 22), Math.max(0, bin.y + bin.height + 22)];
    }

    _rects() {
        const [nw, nh] = this._bannerRect();
        const sizes = {notifs: [nw, nh]};
        for (const id of DRAWERS) sizes[id] = [this._w[id].value, this._h[id].value];
        return layout({W: this.monitor.width, H: this.monitor.height, sizes, offsets: this._offsets, popoutCenter: this._center.value, notifsH: nh, keyboard: this._keyboard.value});
    }

    _place() {
        if (!this.monitor || !this.bar || this._placing) return;
        this._placing = true;
        const o = this._offsets, r = this._rects();
        this._last = {rects: r, offsets: o};
        for (const id of DRAWERS) {
            const h = this._holders[id], g = this._glass.get(id), p = r[id], a = this.panels[id].actor;
            // hiding a drawer takes the keyboard focus away from whatever is in it
            const on = this._live.has(id) || o[id] < 1;
            if (h.visible !== on) h.visible = on;
            if (g.visible !== on) g.visible = on;
            if (!on) continue;
            const w = Math.round(p.w), ht = Math.round(p.h);
            h.set_position(Math.round(p.x), Math.round(p.y));
            h.set_size(w, ht);
            h.opacity = Math.round(255 * Math.min(1, Math.max(0, 1 - o[id])));
            // to the screen edge, not just the border: some glass draws a rim, which would cut the panel off
            const {width: W, height: H} = this.monitor;
            const gx = Math.round(p.x), gy = p.y <= BORDER + 1 ? Math.min(0, Math.round(p.y)) : Math.round(p.y);
            const gr = p.x + p.w >= W - BORDER - 1 ? Math.max(W, gx + w) : gx + w;
            const gb = p.y + p.h >= H - BORDER - 1 ? Math.max(H, Math.round(p.y) + ht) : Math.round(p.y) + ht;
            g.set_position(gx, gy);
            g.set_size(gr - gx, gb - gy);
            if (id === 'sidebar') {
                a.set_size(w, ht);
            } else if (id === 'dashboard' || id === 'launcher') {
                a.set_position(Math.round((w - a.width) / 2), Math.round(ht - a.height));
            } else if (id === 'popout') {
                a.set_position(0, Math.round((ht - a.height) / 2));
            }
        }
        const popoutRound = this._round.value;
        this.surface.setRects(blobRects(r, o, {popoutRound}));
        const free = Math.round(popoutRadius(r.popout, popoutRound));
        if (free !== this._glassFree) {
            this._glassFree = free;
            this._glass.get('popout').style = `border-radius: ${PANEL_RADIUS}px ${free}px ${free}px ${PANEL_RADIUS}px;`;
        }
        this._placing = false;
    }

    // ── what is open ──
    isOpen(id) {
        return !!this.state[id];
    }

    /** Opens or closes a drawer from a click or key: it then waits for the pointer before following it. */
    set(id, open, {hover = false} = {}) {
        const st = {...this.state, shortcut: {...this.state.shortcut, [id]: open && !hover}, [id]: open};
        if (id === 'dashboard') {
            st.keys = open && !hover;
            if (!open) st.pinned = false;
        }
        if (open && MODAL.includes(id)) {
            st.dashboard = id === 'launcher' && st.dashboard;
            for (const other of MODAL) if (other !== id) st[other] = false;
            st.popout = null;
        }
        this._apply(st);
    }

    toggle(id) {
        this.set(id, !this.state[id]);
    }

    /** `hold`: the pointer may still be on the bar item; do not open it again until it has left. */
    closePopout({hold = false} = {}) {
        this._held = hold && !this._touch ? this.state.popout?.name : null;
        this._apply({...this.state, popout: null});
    }

    closeAll() {
        if (this.state) this._apply({...newState(), drag: this.state.drag});
    }

    _apply(next) {
        const prev = this.state;
        this.state = next;
        const shown = s => ({...s, utilities: s.utilities || s.sidebar, osd: s.osd && !(s.utilities && !s.sidebar)});
        const a = shown(prev), b = shown(next);
        for (const id of DRAWERS) {
            if (id === 'popout' || !!a[id] === !!b[id]) continue;
            const panel = this.panels[id];
            if (b[id]) {
                this._live.add(id);
                this._holders[id].show();    // text only knows its size once it is on screen
                panel.onOpen?.();
                this._measure(id);
                this._off[id].to(0, SPATIAL);
            } else {
                this._live.delete(id);
                panel.onClose?.();
                this._off[id].to(1, SPATIAL, () => panel.onHidden?.());
            }
        }
        this._applyPopout(prev.popout, next.popout);
        if (!!prev.session !== !!next.session)
            this._scrim.ease({opacity: next.session ? 128 : 0, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        if (prev.dashboard !== next.dashboard) this._ctx.onOpenChanged?.(next.dashboard);
        this._syncRaise();
        this._syncModal();
        if (this._grab) MODAL.forEach(id => next[id] && !prev[id] && this.panels[id].focus?.());
        this._syncWatch();
    }

    /** Docks are added to the screen after us; while a panel is open it goes on top of them. */
    _syncRaise() {
        const need = RAISED.some(id => this.state[id]);
        if (need === !!this._raised) return;
        const ui = Main.layoutManager.uiGroup;
        if (need) {
            this._raised = {below: this.root.get_previous_sibling()};
            if (global.top_window_group.get_parent() === ui) ui.set_child_below_sibling(this.root, global.top_window_group);
            else ui.set_child_above_sibling(this.root, null);
        } else {
            const {below} = this._raised;
            this._raised = null;
            if (below?.get_parent() === ui) ui.set_child_above_sibling(this.root, below);
        }
        ui.set_child_above_sibling(Main.messageTray, this.root);
    }

    _applyPopout(prev, next) {
        if (!next) {
            if (prev) {
                this._live.delete('popout');
                this._off.popout.to(1, SPATIAL, () => {
                    if (!this.state.popout) this.popouts.clear();
                });
            }
            return;
        }
        if (prev?.name === next.name) {
            if (Math.abs(prev.center - next.center) > 1) this._center.to(next.center);
            return;
        }
        const hidden = this._off.popout.value >= 1;
        this._live.add('popout');
        this._holders.popout.show();
        this.popouts.show(next.name);
        this._measure('popout');
        const round = next.name === 'switcher' ? 1 : 0;
        if (hidden) {
            this._center.snap(next.center);
            this._round.snap(round);
        } else {
            this._center.to(next.center);
            this._round.to(round);
        }
        this._off.popout.to(0, SPATIAL);
    }

    flashOsd() {
        const st = {...this.state, osd: true, shortcut: {...this.state.shortcut, osd: true}};
        this._apply(st);
        const hide = () => {
            if (!this.state.osd || !this.state.shortcut.osd) return;    // the pointer took over
            if (this.panels.osd.dragging) this._after('osd', OSD_MS, hide);
            else this._apply({...this.state, osd: false, shortcut: {...this.state.shortcut, osd: false}});
        };
        this._after('osd', OSD_MS, hide);
    }

    openQuickSettings() {
        this.closeAll();
        this._qs?.menu.toggle();
    }

    // ── input ──
    /** Keyboard panels hold a grab; hover panels never do, so windows stay usable beside them. */
    _syncModal() {
        const s = this.state;
        // a finger has no hover to close things with: grab, so that a tap elsewhere does
        const need = MODAL.some(id => s[id]) || (s.dashboard && (s.keys || s.pinned)) || (this._touch && (s.dashboard || s.utilities || s.popout));
        if (need && !this._grab) {
            this.root.reactive = true;
            const grab = Main.pushModal(this.root, {actionMode: Shell.ActionMode.POPUP});
            if (!hasKeyboard(grab)) {
                Main.popModal(grab);
                this.root.reactive = false;
                return;
            }
            this._grab = grab;
        } else if (!need && this._grab) {
            const grab = this._grab;
            this._grab = null;
            this.root.reactive = false;
            Main.popModal(grab);
        }
    }

    _event(ev) {
        if (this._dead) return Clutter.EVENT_PROPAGATE;
        const t = ev.type(), T = Clutter.EventType;
        if (t === T.KEY_PRESS) return this._key(ev);
        const [sx, sy] = ev.get_coords();
        const x = sx - this.monitor.x, y = sy - this.monitor.y;
        // a grab keeps events from the on-screen keyboard unless they are handed over
        if (this._grab && t !== T.ENTER && t !== T.LEAVE && global.stage.get_event_actor(ev) && Main.keyboard.maybeHandleEvent?.(ev)) return Clutter.EVENT_STOP;
        if ([T.TOUCH_BEGIN, T.TOUCH_UPDATE, T.TOUCH_END, T.TOUCH_CANCEL].includes(t)) return this._touched(ev, t, x, y);
        if (t === T.MOTION) this._touch = null;
        // panels moving under a resting mouse, or under the finger
        if (this._touch && (t === T.ENTER || t === T.LEAVE)) return Clutter.EVENT_PROPAGATE;
        if (t === T.MOTION || t === T.ENTER) {
            this._pointer(x, y);
        } else if (t === T.LEAVE) {
            this._after('leave', 40, () => this._poll());
        } else if (t === T.BUTTON_PRESS) {
            if (this._grab && !contains(x, y, this._hit())) {
                this.closeAll();
                return Clutter.EVENT_STOP;
            }
            this._pressed = true;
            this.state = {...this.state, drag: [x, y]};
            this._maybePin(ev);
            if (this.state.sidebar) return this.panels.sidebar.maybeCollapse(ev);
        } else if (t === T.BUTTON_RELEASE) {
            this._pressed = false;
            this.state = {...this.state, drag: null};
        }
        return Clutter.EVENT_PROPAGATE;
    }

    /**
     * Fingers: tap or swipe an edge to open its panel, tap elsewhere to close it. The window title opens on
     * the way down, so one movement can open the wheel, slide to a window and let go.
     */
    _touched(ev, t, x, y) {
        const T = Clutter.EventType, slot = ev.get_event_sequence().get_slot();
        const key = [t, slot, ev.get_time(), x, y].join();    // with a grab, the root and the panel both get to see it
        if (key === this._touchKey) return Clutter.EVENT_PROPAGATE;
        this._touchKey = key;
        const s = this.state, wheel = this.popouts.switcher;
        if (t === T.TOUCH_BEGIN) {
            if (this._touch?.down) return Clutter.EVENT_PROPAGATE;    // one finger at a time
            const outside = this._grab && !contains(x, y, this._hit());
            this._touch = {slot, from: [x, y], down: !outside, moved: false, opened: false};
            if (outside) {
                this.closeAll();
                return Clutter.EVENT_STOP;
            }
            this._pressed = true;
            this.state = {...s, drag: [x, y]};
            this._maybePin(ev);
            const at = this._tapPopout(x, y);
            if (at && at.name !== s.popout?.name) {
                this._touch.opened = true;
                this._apply({...this.state, popout: at});
            }
            if (this.state.sidebar) return this.panels.sidebar.maybeCollapse(ev);
            return Clutter.EVENT_PROPAGATE;
        }
        const f = this._touch;
        if (!f?.down || f.slot !== slot) return Clutter.EVENT_PROPAGATE;
        f.moved ||= Math.hypot(x - f.from[0], y - f.from[1]) > TAP_SLOP;
        if (t === T.TOUCH_UPDATE) {
            if (wheel && f.moved) wheel.touch(...ev.get_coords());
            // only what a drag does: nothing opens or closes for merely being under the finger
            else if (!wheel) {
                const next = interact({...s, visited: {}}, {x, y, pressed: true}, {...this._hit(), hover: false});
                // the volume stays on its timer, also while its slider is dragged
                this._apply({...next, visited: {}, shortcut: {...next.shortcut, osd: s.shortcut.osd}});
            }
            return Clutter.EVENT_PROPAGATE;
        }
        f.down = this._pressed = false;
        this.state = {...s, drag: null};
        if (t === T.TOUCH_CANCEL) return Clutter.EVENT_PROPAGATE;
        if (wheel && !(f.opened && !f.moved)) {
            if (wheel.touch(...ev.get_coords()) || (!f.moved && this._tapPopout(x, y)?.name === 'switcher')) wheel.activate();
            else if (!f.moved && x < BAR_W) this.closePopout();
        } else if (!f.moved && !f.opened) {
            this._tapped(x, y);
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _tapPopout(x, y) {
        if (x < 0 || x >= BAR_W || this.state.launcher || this.state.session || this._qs?.menu.isOpen) return null;
        const at = this.bar.popoutAt(y);
        return at && TAP_POPOUTS.includes(at.name) ? at : null;
    }

    /** A tap on an edge opens what hovering it would. */
    _tapped(x, y) {
        if (x < BAR_W) {
            if (this.state.popout) this.closePopout();
            return;
        }
        const s = this.state, h = interact(s, {x, y, pressed: false}, this._hit());
        if (h.osd && !s.osd) this.flashOsd();
        if ((h.dashboard && !s.dashboard) || (h.utilities && !s.utilities))
            this._apply({...s, dashboard: s.dashboard || h.dashboard, utilities: s.utilities || h.utilities});
    }

    /** Clicking into a text field on a hovered dashboard keeps it open and gives it the keyboard. */
    _maybePin(ev) {
        if (!this.state.dashboard || this.state.pinned) return;
        for (let a = global.stage.get_event_actor(ev); a && a !== this.root; a = a.get_parent()) {
            if (!(a instanceof St.Entry)) continue;
            this._apply({...this.state, pinned: true});
            a.grab_key_focus();
            return;
        }
    }

    _key(ev) {
        const sym = ev.get_key_symbol(), s = this.state;
        if (sym === Clutter.KEY_Escape) {
            this.closeAll();
            return Clutter.EVENT_STOP;
        }
        const id = ['launcher', 'session', 'dashboard'].find(k => s[k]);
        return id && this.panels[id].onKey?.(sym, ev) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    _hit() {
        const {width: W, height: H} = this.monitor;
        return {W, H, ...this._last, hover: this._ctx.settings.get_boolean('hover-open')};
    }

    _pointer(x, y, settled = false) {
        const hit = this._hit();
        const prev = this.state;
        const next = interact(prev, {x, y, pressed: this._pressed}, hit);
        if (!this._pressed) next.popout = this._popoutFor(x, y, prev.popout);
        // brushing past an edge (say, on the way to another monitor) should not throw panels open
        const opening = !this._pressed && ((next.popout && !prev.popout) || ['dashboard', 'osd', 'utilities'].some(id => next[id] && !prev[id]));
        if (opening && !settled) {
            this._timers.dwell || this._after('dwell', DWELL_MS, () => {
                this._poll();
            });
            return;
        }
        this._apply(next);
    }

    _popoutFor(x, y, cur) {
        if (this.state.launcher || this.state.session || this._qs?.menu.isOpen) return null;
        if (x >= 0 && x < BAR_W && y >= 0 && y < this.monitor.height) {
            const at = this.bar.popoutAt(y);
            if (at && at.name === this._held) return null;
            this._held = null;
            return at;
        }
        this._held = null;
        if (!cur) return null;
        if (cur.name === 'tray' && this.bar.tray.menuOpen) return cur;
        const p = this._last.rects.popout;
        return x < p.x + p.w && x >= 0 && y >= p.y - ROUNDING && y <= p.y + p.h + ROUNDING ? cur : null;
    }

    _where() {
        const [px, py] = global.get_pointer();
        return [px - this.monitor.x, py - this.monitor.y];
    }

    /** Windows swallow motion once the pointer is over them, so look for ourselves. */
    _poll() {
        if (this._pressed || this._touch) return;
        const [x, y] = this._where();
        this._pointer(x, y, true);
    }

    _syncWatch() {
        const s = this.state;
        const need = !this._grab && (s.dashboard || s.osd || s.utilities || s.popout);
        if (need && !this._watchId) {
            this._watchId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WATCH_MS, () => {
                this._poll();
                return this._watchId ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
            });
        } else if (!need && this._watchId) {
            GLib.source_remove(this._watchId);
            this._watchId = 0;
        }
    }

    _after(name, ms, fn) {
        if (this._dead) return;    // tearing the actors down still sends leave events
        if (this._timers[name]) GLib.source_remove(this._timers[name]);
        this._timers[name] = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._timers[name] = 0;
            fn();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        this.closeAll();
        this._dead = true;
        if (this._watchId) GLib.source_remove(this._watchId);
        this._watchId = 0;
        for (const id of Object.values(this._timers)) if (id) GLib.source_remove(id);
        this._timers = {};
        for (const [o, id] of this._ids) o.disconnect(id);

        global.display.disconnect(this._overlayId);
        if (this._superTaken) this._restoreSuper();
        Main.wm.allowKeybinding('overlay-key', Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
        for (const [fn, own] of Object.entries(this._osdFns)) {
            if (own) Main.osdWindowManager[fn] = own;
            else delete Main.osdWindowManager[fn];
        }
        const bin = Main.messageTray._bannerBin;
        Main.messageTray.bannerAlignment = this._bannerAlign;
        if (bin) bin.translation_x = bin.translation_y = 0;
        if (this._qs) {
            this._qs.menu.close(INSTANT);
            this._qs.menu.sourceActor = this._qs.source;
            this._qs.menu._boxPointer._userArrowSide = this._qs.side;
        }
        for (const t of [...Object.values(this._off), ...Object.values(this._w), ...Object.values(this._h), this._center, this._round, this._keyboard]) t.destroy();
        this._extra.forEach(a => a.destroy());
        this._placing = true;
        Object.values(this.panels).forEach(p => p.destroy());
        this.bar.destroy();
        this.root.destroy();
        dropPipeline();
        Main.layoutManager.uiGroup.remove_style_class_name('pastel-shell');
        const box = Main.layoutManager.panelBox;
        box.scale_y = 1;
        Main.layoutManager.trackChrome(box, {affectsStruts: true, trackFullscreen: true});    // as layout.js adds it
    }
}
