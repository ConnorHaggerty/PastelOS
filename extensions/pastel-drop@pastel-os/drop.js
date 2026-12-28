// The dashboard drawer (modules/dashboard/{Content,Tabs}.qml): uniform tabs with a sliding
// indicator over a page view. The shell animates its size and position; this only owns what is in it.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {animationsEnabled} from './lib/motion.js';
import {pageWidthFor} from './lib/geometry.js';
import {SPATIAL} from './lib/easing.js';
import {icon, text, col, scrollStep} from './shell/kit.js';
import {Tween} from './shell/tween.js';

const PAD = 16, TOP = 11;    // padding.large less the border, plus the tab indicator spacing

export class Drop {
    // specs: [{id, title, icon, make(ctx)}] in display order. Pages are built on first visit.
    constructor(ctx, specs) {
        this._ctx = ctx;
        this._specs = [];
        this._pages = new Map();
        this._tabs = new Map();
        this._current = null;
        this.actor = new St.Widget({name: 'pastelDashboard'});
        this._header = new St.Widget({x: PAD, y: TOP, reactive: true});
        this._ind = new St.Widget({style_class: 'pdb-primary', style: 'border-radius: 3px 3px 0 0;', height: 3});
        this._sep = new St.Widget({style_class: 'pdb-outlineVariant', height: 1});
        this._header.add_child(this._ind);
        this._header.add_child(this._sep);
        this._view = new St.Widget({clip_to_allocation: true, x: PAD});
        this.actor.add_child(this._header);
        this.actor.add_child(this._view);
        const mark = () => {
            this._ind.x = Math.round(this._ix.value);
            this._ind.width = Math.max(1, Math.round(this._iw.value));
        };
        this._ix = new Tween(this.actor, 0, mark);
        this._iw = new Tween(this.actor, 1, mark);
        this._slide = new Tween(this.actor, 0, () => this._shift());
        this._header.connect('scroll-event', (_a, ev) => {
            const d = scrollStep(ev);
            if (d) this.step(-d, false);
            return Clutter.EVENT_STOP;
        });
        this.setSpecs(specs);
    }

    get pages() {
        return this._specs;
    }

    get isOpen() {
        return this._ctx.shell.isOpen('dashboard');
    }

    get currentId() {
        return this._current?.id ?? null;
    }

    getPage(id) {
        return this._pages.get(id) ?? null;
    }

    open(id = null) {
        if (id) this.show(id);
        if (!this.isOpen) this._ctx.shell.set('dashboard', true);
    }

    close() {
        this._ctx.shell.set('dashboard', false);
    }

    toggle() {
        this.isOpen ? this.close() : this.open();
    }

    // ── tabs ──
    /** Tabs changed (order or visibility): only those tabs and pages are touched. */
    setSpecs(specs) {
        const keep = new Set(specs.map(s => s.id));
        for (const [id, p] of [...this._pages]) {
            if (keep.has(id)) continue;
            if (p === this._current) {
                if (this._live) p.onHide();
                this._current = null;
            }
            p.destroy();
            this._pages.delete(id);
        }
        for (const [id, t] of [...this._tabs]) {
            if (keep.has(id)) continue;
            t.b.destroy();
            this._tabs.delete(id);
        }
        this._specs = specs;
        for (const s of specs) if (!this._tabs.has(s.id)) this._tabs.set(s.id, this._makeTab(s));
        if (!this._current) this.show(keep.has(this._ctx.settings.get_string('default-tab')) ? this._ctx.settings.get_string('default-tab') : specs[0].id);
        else this._layout();
    }

    _makeTab(spec) {
        const c = col(0, {x_align: Clutter.ActorAlign.CENTER, style: 'spacing: 0;'});
        const i = icon(spec.icon, 22, 'onSurfaceVariant');
        const l = text(spec.title, 'body-m', 'onSurfaceVariant', {x_align: Clutter.ActorAlign.CENTER});
        c.add_child(i);
        c.add_child(l);
        const b = new St.Button({style_class: 'pd-row-btn', style: 'border-radius: 12px; padding: 4px 0;', child: c, can_focus: true, reactive: true, track_hover: true, accessible_name: spec.title});
        b.connect('clicked', () => this.show(spec.id));
        this._header.add_child(b);
        return {b, c, i, l};
    }

    _layout(animate = false) {
        if (!this.actor.get_stage()) return;    // nothing has a size before that; the shell asks again
        const w = this._pageW ?? 760, n = this._specs.length, tw = w / n;
        let th = 0;
        for (const [k, s] of this._specs.entries()) {
            const {b, c, i, l} = this._tabs.get(s.id);
            const on = s.id === this._current?.id;
            i.setRole(on ? 'primary' : 'onSurfaceVariant');
            l.setRole(on ? 'primary' : 'onSurfaceVariant');
            const [, bh] = b.get_preferred_height(-1);
            th = Math.max(th, bh);
            b.set_position(Math.round(k * tw), 0);
            b.width = Math.round((k + 1) * tw) - Math.round(k * tw);
            if (!on) continue;
            const iw = Math.min(tw, c.get_preferred_width(-1)[1]);
            const x = k * tw + (tw - iw) / 2;
            if (animate) {
                this._ix.to(x);
                this._iw.to(iw);
            } else {
                this._ix.snap(x);
                this._iw.snap(iw);
            }
        }
        this._ind.y = th + 2;
        this._sep.set_position(0, th + 5);
        this._sep.width = w;
        this._header.set_size(w, th + 6);
        this._view.y = TOP + th + 6 + PAD;
        this._fit();
    }

    /** Page height drives the drawer's height. */
    _fit() {
        const p = this._current;
        if (!p || !this.actor.get_stage()) return;
        const w = this._pageW;
        const [, h] = p.actor.get_preferred_height(w);
        this._view.set_size(w, Math.ceil(h));
        this.actor.set_size(w + PAD * 2, this._view.y + Math.ceil(h) + PAD);
        this._ctx.shell?.resized('dashboard');
    }

    relayout() {
        this._layout();
    }

    // ── pages ──
    show(id) {
        const spec = this._specs.find(s => s.id === id);
        if (!spec || this._current?.id === id) return;
        let next = this._pages.get(id);
        if (!next) {
            next = spec.make(this._ctx);
            this._pages.set(id, next);
        }
        const prev = this._current;
        const order = this._specs.map(s => s.id);
        const dir = prev && order.indexOf(id) < order.indexOf(prev.id) ? -1 : 1;
        this._current = next;
        this._endSlide();
        this._pageW = pageWidthFor(id);
        next.actor.width = this._pageW;
        if (next.actor.get_parent() !== this._view) this._view.add_child(next.actor);
        if (this._live) {
            prev?.onHide();
            next.onShow();
        }
        if (prev && this._live && animationsEnabled()) {
            this._sliding = {prev, next, dir, span: Math.max(prev.actor.width, this._pageW) + PAD};
            this._slide.snap(0);
            this._shift();
            const quick = this._ctx.settings.get_boolean('snappy-page-switch');
            this._slide.to(1, quick ? {...SPATIAL, duration: 350} : SPATIAL, () => this._endSlide());
        } else {
            if (prev) this._view.remove_child(prev.actor);
            next.actor.x = 0;
        }
        this._layout(!!prev && !!this._live);
    }

    _shift() {
        const s = this._sliding;
        if (!s) return;
        const v = this._slide.value;
        s.prev.actor.x = Math.round(-s.dir * s.span * v);
        s.next.actor.x = Math.round(s.dir * s.span * (1 - v));
    }

    _endSlide() {
        const s = this._sliding;
        if (!s) return;
        this._sliding = null;
        if (s.prev !== this._current && s.prev.actor.get_parent() === this._view) this._view.remove_child(s.prev.actor);
        if (s.next !== this._current && s.next.actor.get_parent() === this._view) this._view.remove_child(s.next.actor);
        this._current.actor.x = 0;
    }

    step(d, wrap = true) {
        const ids = this._specs.map(s => s.id), i = ids.indexOf(this._current?.id) + d;
        const to = wrap ? (i + ids.length) % ids.length : Math.min(ids.length - 1, Math.max(0, i));
        this.show(ids[to]);
    }

    // ── drawer hooks ──
    onOpen() {
        this._live = true;
        this._current?.onShow();
        this._layout();
    }

    onClose() {
        this._live = false;
        this._current?.onHide();
    }

    onKey(sym, ev) {
        const mods = ev.get_state();
        if (mods & Clutter.ModifierType.CONTROL_MASK) {
            const back = [Clutter.KEY_ISO_Left_Tab, Clutter.KEY_Page_Up].includes(sym) || (sym === Clutter.KEY_Tab && mods & Clutter.ModifierType.SHIFT_MASK);
            if (back || [Clutter.KEY_Tab, Clutter.KEY_Page_Down].includes(sym)) {
                this.step(back ? -1 : 1);
                return true;
            }
        }
        const n = sym - Clutter.KEY_1;
        if (mods & Clutter.ModifierType.MOD1_MASK && n >= 0 && n < this._specs.length) {
            this.show(this._specs[n].id);
            return true;
        }
        return false;
    }

    destroy() {
        this._endSlide();
        [this._ix, this._iw, this._slide].forEach(t => t.destroy());
        for (const p of this._pages.values()) p.destroy();
        this._pages.clear();
        this.actor.destroy();
    }
}
