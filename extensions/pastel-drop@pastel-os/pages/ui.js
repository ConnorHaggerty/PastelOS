import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {pressable} from '../lib/motion.js';

export function label(text, style_class = 'pd-text', props = {}) {
    const l = new St.Label({text: String(text ?? ''), style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
    // letter-spaced caps are measured short by St; never ellipsize them
    if (style_class.includes('pd-label')) l.clutter_text.ellipsize = 0;
    return l;
}
export const vbox = (style_class = '', props = {}) => new St.BoxLayout({vertical: true, style_class, ...props});
export const hbox = (style_class = '', props = {}) => new St.BoxLayout({vertical: false, style_class, ...props});
export const spacer = () => new St.Widget({x_expand: true});

export function button(text, onClick, {style = 'pd-btn', icon = null, press = true} = {}) {
    const b = new St.Button({style_class: style, can_focus: true, reactive: true, track_hover: true});
    if (icon && text) {
        const box = hbox('', {style: 'spacing: 6px;'});
        box.add_child(new St.Icon({icon_name: icon, icon_size: 14}));
        box.add_child(new St.Label({text, y_align: Clutter.ActorAlign.CENTER}));
        b.set_child(box);
    } else if (icon) {
        b.set_child(new St.Icon({icon_name: icon}));
    } else {
        b.label = text;
    }
    b.connect('clicked', () => onClick?.());
    if (press) pressable(b);
    return b;
}

export const iconButton = (icon, onClick, style = 'pd-icon-btn') => button(null, onClick, {style, icon});

export function bar(color = 'mint') {
    const track = new St.Widget({style_class: 'pd-bar-track', x_expand: true, layout_manager: new Clutter.BinLayout()});
    const fill = new St.Widget({style_class: `pd-bar-fill pd-fill-${color}`, x_align: Clutter.ActorAlign.START, width: 0});
    track.add_child(fill);
    let frac = 0;
    const sync = () => {
        const w = track.get_stage() ? track.width : 0;
        if (w > 0) fill.ease({width: Math.max(0, Math.round(w * frac)), duration: 500, mode: Clutter.AnimationMode.EASE_OUT_EXPO});
    };
    track.connect('notify::width', sync);
    track.setFraction = f => {
        frac = Math.max(0, Math.min(1, Number.isFinite(f) ? f : 0));
        sync();
    };
    return track;
}

export function clearChildren(box) {
    box.destroy_all_children();
}

/** Base class: a page is a vertical box at a fixed width; its natural height drives the sheet.
 * Pages are created lazily on first visit and cached. `_visible` tracks whether the page is
 * on screen so service ticks can defer rebuilds (dirty flag) instead of repainting hidden work. */
export class Page {
    constructor(id, title, icon) {
        this.id = id;
        this.title = title;
        this.icon = icon;
        this.actor = vbox('pd-page', {x_expand: true, style: 'spacing: 12px;'});
        this._visible = false;
        this._dirty = false;
    }

    onShow() {
        this._visible = true;
    }

    onHide() {
        this._visible = false;
    }

    destroy() {
        this.actor.destroy();
    }
}
