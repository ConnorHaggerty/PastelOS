// Caelestia's small components (components/, components/controls) for St: icons, text, buttons,
// switches, sliders, Material shapes and circular progress. Colours are Material roles, applied
// as pdc-<role> (foreground) and pdb-<role> (background) classes from lib/shellStyles.js.
import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {shapeRadii} from '../lib/shapes.js';
import {hexToRgba} from '../lib/geometry.js';
import {SPATIAL} from '../lib/easing.js';
import {VERTICAL, fragmentEffect} from '../lib/compat.js';
import {Tween} from './tween.js';

const {CENTER, START, FILL} = Clutter.ActorAlign;
const icons = new Map();
let _path = '';

/** Icons and fonts are loaded from the extension folder. */
export function setAssetPath(path) {
    _path = path;
    icons.clear();
}

export function materialIcon(name) {
    if (!icons.has(name)) {
        const file = Gio.File.new_for_path(`${_path}/icons/${name}-symbolic.svg`);
        icons.set(name, file.query_exists(null) ? new Gio.FileIcon({file}) : new Gio.ThemedIcon({name}));
    }
    return icons.get(name);
}

export function icon(name, size = 22, role = 'onSurface', props = {}) {
    const i = new St.Icon({gicon: materialIcon(name), icon_size: size, style_class: `pdc-${role}`, x_align: CENTER, y_align: CENTER, ...props});
    i._name = name;
    let gone = false;
    i.connect('destroy', () => {
        gone = true;
    });
    /** MaterialIcon { animate: true }: swaps with a quick shrink. */
    i.setName = next => {
        if (next === i._name) return;
        i._name = next;
        if (!i.mapped) {
            i.gicon = materialIcon(next);
            return;
        }
        i.set_pivot_point(0.5, 0.5);
        i.remove_all_transitions();
        i.ease({scale_x: 0, scale_y: 0, duration: 100, mode: Clutter.AnimationMode.EASE_IN_QUAD, onStopped: () => {
            if (gone) return;
            i.gicon = materialIcon(i._name);
            i.ease({scale_x: 1, scale_y: 1, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }});
    };
    i.setRole = r => {
        i.style_class = `pdc-${r}`;
    };
    return i;
}

/** font: one of the type classes in shellStyles.js (body-s, body-m, title-s, headline-m, …). */
export function text(str, font = 'body-m', role = 'onSurface', props = {}) {
    const l = new St.Label({text: String(str ?? ''), style_class: `pdt-${font} pdc-${role}`, y_align: CENTER, ...props});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    l.setRole = r => {
        l.style_class = `pdt-${font} pdc-${r}`;
    };
    return l;
}

export const row = (spacing = 12, props = {}) => new St.BoxLayout({style: `spacing: ${spacing}px;`, ...props});
export const col = (spacing = 12, props = {}) => new St.BoxLayout({...VERTICAL, style: `spacing: ${spacing}px;`, ...props});
export const fill = () => new St.Widget({x_expand: true, y_expand: true});

/** A flat container card. */
export function card(role, radius, padding, props = {}) {
    return new St.BoxLayout({...VERTICAL, style_class: `pdb-${role}`, style: `border-radius: ${radius}px; padding: ${padding}px;`, ...props});
}

/** IconButton: round, tonal / filled / text, with the pressed shape morph. */
export function iconButton(name, onClick, {size = 22, pad = 8, kind = 'text', width = -1, height = -1, radius = 999, label = null} = {}) {
    const b = new St.Button({style_class: `pd-ib pd-ib-${kind}`, can_focus: true, reactive: true, track_hover: true, y_align: CENTER, accessible_name: label ?? name.replaceAll('_', ' ')});
    const ic = new St.Icon({gicon: materialIcon(name), icon_size: size, x_align: CENTER, y_align: CENTER});
    b.set_child(ic);
    if (width > 0) b.width = width;
    if (height > 0) b.height = height;
    const shape = () => {
        b.style = `border-radius: ${b.pressed ? 12 : radius}px; padding: ${pad}px;`;
    };
    b.connect('notify::pressed', shape);
    shape();
    b.connect('clicked', () => onClick?.());
    b.setIcon = n => {
        ic.gicon = materialIcon(n);
    };
    return b;
}

/** Text + icon pill button (IconTextButton). */
export function pillButton(name, str, onClick, kind = 'primaryContainer') {
    const b = new St.Button({style_class: `pd-pill pd-pill-${kind}`, can_focus: true, reactive: true, track_hover: true, x_expand: true});
    const r = row(8, {x_align: CENTER, x_expand: true});
    r.add_child(new St.Icon({gicon: materialIcon(name), icon_size: 20}));
    const l = new St.Label({text: str, y_align: CENTER, style_class: 'pdt-body-m'});
    r.add_child(l);
    b.set_child(r);
    b.setText = t => {
        l.text = t;
    };
    b.connect('clicked', () => onClick?.());
    return b;
}

/** StyledSwitch. */
export function toggle(onToggled) {
    const b = new St.Button({style_class: 'pd-switch', toggle_mode: true, can_focus: true, reactive: true, track_hover: true,
        y_align: CENTER, x_align: Clutter.ActorAlign.END, width: 48, height: 28});
    const knob = new St.Widget({style_class: 'pd-switch-knob', x_align: START, y_align: CENTER, x_expand: true, y_expand: true, width: 16, height: 16});
    const box = new St.Widget({layout_manager: new Clutter.BinLayout(), width: 48, height: 28});
    box.add_child(knob);
    b.set_child(box);
    let quiet = false;
    const sync = animate => {
        const on = b.checked, s = on ? 20 : 16;
        const to = {translation_x: on ? 24 : 6, width: s, height: s};
        if (animate && b.mapped) knob.ease({...to, duration: 250, mode: Clutter.AnimationMode.EASE_OUT_BACK});
        else knob.set(to);
    };
    b.connect('notify::checked', () => {
        sync(true);
        if (!quiet) onToggled?.(b.checked);
    });
    b.setChecked = v => {
        quiet = true;
        b.checked = !!v;
        quiet = false;
    };
    sync(false);
    return b;
}

export function switchRow(str, onToggled) {
    const r = row(12, {x_expand: true});
    r.add_child(text(str, 'body-m', 'onSurface', {x_expand: true}));
    const t = toggle(onToggled);
    r.add_child(t);
    r.setChecked = v => t.setChecked(v);
    return r;
}

/**
 * Dragging with the mouse or a finger. onMove(event) runs from the press on, onEnd() at the release.
 * `enabled` is asked before a drag starts.
 */
export function dragArea(actor, {onMove, onEnd = null, enabled = () => true}) {
    const {EVENT_STOP, EVENT_PROPAGATE, EventType: T} = Clutter;
    let grab = null, slot = null;
    const drop = () => {
        grab?.dismiss();
        grab = slot = null;
    };
    const end = () => {
        drop();
        onEnd?.();
        return EVENT_STOP;
    };
    actor.connect('button-press-event', (_a, ev) => {
        if (slot !== null || !enabled()) return EVENT_PROPAGATE;
        grab ??= global.stage.grab(actor);
        onMove(ev);
        return EVENT_STOP;
    });
    actor.connect('motion-event', (_a, ev) => {
        if (!grab) return EVENT_PROPAGATE;
        onMove(ev);
        return EVENT_STOP;
    });
    actor.connect('button-release-event', () => (grab ? end() : EVENT_PROPAGATE));
    // a touch keeps going to the actor it began on, so it needs no grab
    actor.connect('touch-event', (_a, ev) => {
        const t = ev.type(), id = ev.get_event_sequence().get_slot();
        if (t === T.TOUCH_BEGIN) {
            if (grab || slot !== null || !enabled()) return EVENT_PROPAGATE;
            slot = id;
        } else if (id !== slot) {
            return EVENT_PROPAGATE;
        }
        if (t === T.TOUCH_END || t === T.TOUCH_CANCEL) return end();
        onMove(ev);
        return EVENT_STOP;
    });
    actor.connect('destroy', drop);
    return {
        get active() {
            return !!grab || slot !== null;
        },
    };
}

/** Vertical FilledSlider (OSD) or horizontal slider (audio popout): value 0..1. */
export class FillSlider {
    constructor({iconName, vertical = true, length = 150, thickness = 30, role = 'secondary', onMoved}) {
        this._v = vertical;
        this._len = length;
        this._th = thickness;
        this._onMoved = onMoved;
        this.value = 0;
        this.actor = new St.Widget({style_class: 'pdb-surfaceContainerHigh', style: 'border-radius: 999px;', reactive: true, clip_to_allocation: true,
            width: vertical ? thickness : length, height: vertical ? length : thickness, x_align: CENTER, y_align: CENTER});
        this._fill = new St.Widget({style_class: `pdb-${role}`, style: 'border-radius: 999px;'});
        this._knob = new St.Bin({style_class: 'pdb-inverseSurface', style: 'border-radius: 999px;', width: thickness, height: thickness});
        this._icon = icon(iconName, Math.round(thickness * 0.62), 'inverseOnSurface', {x_expand: true, y_expand: true});
        this._num = text('', 'body-s', 'inverseOnSurface', {x_expand: true, y_expand: true, x_align: CENTER});
        this._knob.set_child(this._icon);
        this.actor.add_child(this._fill);
        this.actor.add_child(this._knob);
        this._tween = new Tween(this.actor, 0, () => this._place());
        this._drag = dragArea(this.actor, {onMove: ev => this._fromEvent(ev)});
        this.actor.connect('scroll-event', (_a, ev) => {
            const d = scrollStep(ev);
            if (d) this._set(this.value + d * 0.05, true);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('destroy', () => {
            if (this._numT) GLib.source_remove(this._numT);
            this._numT = 0;
            this._tween.destroy();
        });
        this._place();
    }

    get dragging() {
        return this._drag.active;
    }

    _fromEvent(ev) {
        const [x, y] = ev.get_coords();
        const [ok, lx, ly] = this.actor.transform_stage_point(x, y);
        if (!ok) return;
        const room = this._len - this._th;
        const p = ((this._v ? ly : lx) - this._th / 2) / room;
        this._set(this._v ? 1 - p : p, true);
    }

    _set(v, user) {
        v = Math.min(1, Math.max(0, v));
        this._flash(v);
        this.value = v;
        if (user) {
            this._tween.snap(v);
            this._onMoved?.(v);
        } else {
            this._tween.to(v, SPATIAL);
        }
    }

    /** External change: glide there, showing the number for a moment. */
    setValue(v) {
        if (this.dragging || !Number.isFinite(v) || Math.abs(v - this.value) < 0.004) return;
        if (!this.actor.mapped) {
            this.value = v;
            this._tween.snap(v);
            return;
        }
        this._set(v, false);
    }

    setIcon(name) {
        this._icon.setName(name);
    }

    _flash(v) {
        this._num.text = String(Math.round(v * 100));
        this._knob.set_child(this._num);
        if (this._numT) GLib.source_remove(this._numT);
        this._numT = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
            this._numT = 0;
            this._knob.set_child(this._icon);
            return GLib.SOURCE_REMOVE;
        });
    }

    _place() {
        const v = Math.min(1, Math.max(0, this._tween?.value ?? 0));
        const room = this._len - this._th;
        if (this._v) {
            const y = Math.round((1 - v) * room);
            this._knob.set_position(0, y);
            this._fill.set_position(0, y);
            this._fill.set_size(this._th, this._len - y);
        } else {
            const x = Math.round(v * room);
            this._knob.set_position(x, 0);
            this._fill.set_position(0, 0);
            this._fill.set_size(x + this._th, this._th);
        }
    }
}

/** A live picture of a window without the shadow around it, or null. */
export function windowPreview(win, maxW, maxH) {
    const source = win.get_compositor_private();
    if (!source) return null;
    const frame = win.get_frame_rect(), buf = win.get_buffer_rect();
    const k = Math.min(maxW / frame.width, maxH / frame.height, 1);
    const view = new St.Widget({clip_to_allocation: true, width: Math.round(frame.width * k), height: Math.round(frame.height * k), x_align: CENTER, y_align: CENTER});
    view.add_child(new Clutter.Clone({source, x: Math.round((buf.x - frame.x) * k), y: Math.round((buf.y - frame.y) * k),
        width: Math.round(buf.width * k), height: Math.round(buf.height * k)}));
    return view;
}

/** +1 / -1 for a wheel step, 0 for the smooth half of a discrete event. */
export function scrollStep(ev) {
    switch (ev.get_scroll_direction()) {
    case Clutter.ScrollDirection.UP: return 1;
    case Clutter.ScrollDirection.DOWN: return -1;
    default: return 0;
    }
}

/** MaterialShape: a filled shape that morphs into the next one. */
export class Shape {
    constructor(ctx, {size, shape = 'circle', role = 'primary', scale = 1}) {
        this._ctx = ctx;
        this._from = this._to = shapeRadii(shape);
        this.name = shape;
        this._role = role;
        this._scale = scale;
        this.actor = new St.Widget({layout_manager: new Clutter.BinLayout(), width: size, height: size, x_align: CENTER, y_align: CENTER});
        this._area = new St.DrawingArea({x_expand: true, y_expand: true, x_align: FILL, y_align: FILL});
        this.actor.add_child(this._area);
        this._area.connect('repaint', a => this._paint(a));
        this._morph = new Tween(this.actor, 1, () => this._area.queue_repaint());
        this._size = new Tween(this.actor, scale, () => this._area.queue_repaint());
        const id = ctx.theme.connect('changed', () => this._area.queue_repaint());
        this.actor.connect('destroy', () => {
            ctx.theme.disconnect(id);
            this._morph.destroy();
            this._size.destroy();
        });
    }

    set({shape = this.name, role = this._role, scale = this._scale}) {
        if (role !== this._role) {
            this._role = role;
            this._area.queue_repaint();
        }
        if (scale !== this._scale) {
            this._scale = scale;
            this._size.to(scale);
        }
        if (shape !== this.name) {
            const p = this._morph.value;
            this._from = this._from.map((v, i) => v + (this._to[i] - v) * p);
            this._to = shapeRadii(shape);
            this.name = shape;
            this._morph.snap(0);
            this._morph.to(1);
        }
    }

    _paint(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const R = Math.min(w, h) / 2 * this._size.value, n = this._to.length, p = this._morph.value;
        for (let i = 0; i < n; i++) {
            const a = i / n * 2 * Math.PI, r = R * (this._from[i] + (this._to[i] - this._from[i]) * p);
            cr.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
        }
        cr.closePath();
        cr.setSourceRGBA(...hexToRgba(this._ctx.theme.m3[this._role], 1));
        cr.fill();
        cr.$dispose();
    }
}

/** CircularProgress: active arc, a gap, then the track; optionally wavy like the media ring. */
export class Progress {
    constructor(ctx, {size, stroke = 6, role = 'primary', start = -90, sweep = 360, wavy = false}) {
        Object.assign(this, {_ctx: ctx, _stroke: stroke, _role: role, _start: start, _sweep: sweep, _wavy: wavy, _phase: 0});
        this.actor = new St.Widget({layout_manager: new Clutter.BinLayout(), width: size, height: size, x_align: CENTER, y_align: CENTER});
        this._area = new St.DrawingArea({x_expand: true, y_expand: true, x_align: FILL, y_align: FILL});
        this.actor.add_child(this._area);
        this._area.connect('repaint', a => this._paint(a));
        this._tween = new Tween(this.actor, 0, () => this._area.queue_repaint());
        const id = ctx.theme.connect('changed', () => this._area.queue_repaint());
        this.actor.connect('destroy', () => {
            ctx.theme.disconnect(id);
            this._tween.destroy();
            this.setPlaying(false);
        });
    }

    setValue(v) {
        this._tween.to(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)));
    }

    /** Runs the wave (30 fps is plenty for a slow ripple). */
    setPlaying(on) {
        if (!!this._waveT === !!on) return;
        if (!on) {
            GLib.source_remove(this._waveT);
            this._waveT = 0;
            return;
        }
        this._waveT = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 33, () => {
            this._phase += 0.1;
            if (this.actor.mapped) this._area.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _paint(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const m = this._ctx.theme.m3, s = this._stroke, amp = this._wavy ? s * 0.45 : 0;
        const r = Math.min(w, h) / 2 - s / 2 - amp - 0.5;
        const rad = d => d * Math.PI / 180;
        const a0 = rad(this._start), full = rad(this._sweep);
        const v = Math.min(1, Math.max(0, this._tween.value));
        const cap = (s / 2) / r;                               // round caps stick out by half the stroke
        const gap = v > 0.005 && v < 0.995 ? cap * 2 + 4 / r : 0;
        const a1 = a0 + full * v;
        const end = this._sweep >= 360 ? a0 + full - gap : a0 + full;
        cr.setLineWidth(s);
        cr.setLineCap(Cairo.LineCap.ROUND);
        if (a1 + gap < end) {
            cr.setSourceRGBA(...hexToRgba(m.secondaryContainer, 1));
            cr.arc(w / 2, h / 2, r, a1 + gap, end);
            cr.stroke();
        }
        if (v > 0.005) {
            cr.setSourceRGBA(...hexToRgba(m[this._role], 1));
            if (amp && this._waveT) {
                const steps = Math.max(2, Math.ceil((a1 - a0) * r / 2));
                for (let i = 0; i <= steps; i++) {
                    const a = a0 + (a1 - a0) * i / steps, q = r + amp * Math.sin(a * 16 + this._phase);
                    cr.lineTo(w / 2 + Math.cos(a) * q, h / 2 + Math.sin(a) * q);
                }
            } else {
                cr.arc(w / 2, h / 2, r, a0, a1);
            }
            cr.stroke();
        }
        cr.$dispose();
    }
}

/** Cuts an actor to a wavy cookie, or to the slanted pill Caelestia frames the profile picture with. */
const ShapeMask = fragmentEffect('PastelShapeMask', 'pdMask', `
    vec2 p = cogl_tex_coord_in[0].xy * 2.0 - 1.0;
    float d;
    if (pdMask.x < 0.5) {
        vec2 q = vec2(p.x - p.y, p.x + p.y) * 0.70710678;
        d = length(vec2(max(abs(q.x) - 0.32, 0.0), q.y)) - 0.68;
    } else {
        float a = atan(p.y, p.x) + pdMask.z;
        d = length(p) - (1.0 - pdMask.y * 0.5 + pdMask.y * 0.5 * cos(pdMask.x * a));
    }
    cogl_color_out *= 1.0 - smoothstep(-pdMask.w, 0.0, d);`);

const COOKIES = {cookie9: [9, 0.12], cookie12: [12, 0.09], pill: [0, 0]};

/** A picture in a Material shape (CoverArt.qml): a tonal shape with a glyph until there is one. */
export class Cover {
    constructor({size, shape = 'cookie12', glyph = 'music_note'}) {
        this._size = size;
        this._shape = COOKIES[shape];
        this._rot = 0;
        this.actor = new St.Widget({layout_manager: new Clutter.BinLayout(), width: size, height: size, x_align: CENTER, y_align: CENTER});
        this._pic = new St.Widget({style_class: 'pdb-surfaceContainerHighest', x_expand: true, y_expand: true});
        this._glyph = icon(glyph, Math.round(size * 0.35), 'onSurfaceVariant', {x_expand: true, y_expand: true});
        this._mask = new ShapeMask();
        this._pic.add_effect(this._mask);
        this.actor.add_child(this._pic);
        this.actor.add_child(this._glyph);
        this._turn();
        this.actor.connect('destroy', () => this.setPlaying(false));
    }

    /** `path` is a local image file, or null. */
    setImage(path) {
        if (path === this._path) return;
        this._path = path;
        this._glyph.visible = !path;
        const uri = path ? GLib.filename_to_uri(path, null).replaceAll("'", '%27') : null;
        this._pic.style = uri ? `background-image: url('${uri}'); background-size: cover;` : '';
    }

    _turn() {
        // [lobes, their depth, rotation, softness of the edge]; no lobes makes the pill
        this._mask.setVec4([...this._shape, this._rot, 3 / this._size]);
    }

    /** The edge turns slowly while music plays, as upstream: once every 23.5 s. */
    setPlaying(on) {
        if (!!this._t === !!on) return;
        if (!on) {
            GLib.source_remove(this._t);
            this._t = 0;
            return;
        }
        this._t = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._rot = (this._rot + 2 * Math.PI * 0.05 / 23.5) % (2 * Math.PI);
            if (this.actor.mapped) this._turn();
            return GLib.SOURCE_CONTINUE;
        });
    }
}

/** Stacks children on top of each other. */
export function stack(props = {}, ...children) {
    const w = new St.Widget({layout_manager: new Clutter.BinLayout(), ...props});
    children.forEach(c => w.add_child(c));
    return w;
}
