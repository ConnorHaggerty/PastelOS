import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {Ring} from '../widgets/ring.js';
import {Page, label, vbox, hbox, spacer, button} from './ui.js';
import {pressable} from '../lib/motion.js';

const PRESETS = [[5, '5m'], [15, '15m'], [25, '25m'], [45, '45m'], [60, '1h'], [90, '90m']];

export class TimerPage extends Page {
    constructor(ctx) {
        super('timer', 'Timer', 'alarm-symbolic');
        this._ctx = ctx;
        const t = this._t = ctx.timer;

        const cols = hbox('', {style: 'spacing: 14px;', x_expand: true});
        this.actor.add_child(cols);

        // the dial
        const dialCard = vbox('pd-card', {style: 'padding: 20px;'});
        const dial = new St.Widget({layout_manager: new Clutter.BinLayout(), width: 200, height: 200, x_align: Clutter.ActorAlign.CENTER});
        this._ring = new Ring({size: 200, thickness: 12, color: ctx.theme.accent, theme: ctx.theme});
        dial.add_child(this._ring.actor);
        const center = vbox('', {x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        this._big = label('25:00', 'pd-big', {x_align: Clutter.ActorAlign.CENTER});
        this._state = label('READY', 'pd-label', {x_align: Clutter.ActorAlign.CENTER});
        this._state.clutter_text.ellipsize = 0;
        this._big.clutter_text.ellipsize = 0;
        center.add_child(this._big);
        center.add_child(this._state);
        dial.add_child(center);
        dialCard.add_child(dial);

        const controls = hbox('', {style: 'spacing: 14px;', x_align: Clutter.ActorAlign.CENTER});
        const round = (icon, cb, main = false) => {
            const b = new St.Button({style_class: `pd-round-btn${main ? ' pd-round-main' : ''}`, child: new St.Icon({icon_name: icon}), can_focus: true});
            b.connect('clicked', cb);
            pressable(b, {hover: 1.06, press: 0.88});
            return b;
        };
        controls.add_child(round('view-refresh-symbolic', () => t.reset()));
        this._play = round('media-playback-start-symbolic', () => t.toggle(), true);
        controls.add_child(this._play);
        this._plus = round('list-add-symbolic', () => t.add(60));
        controls.add_child(this._plus);
        dialCard.add_child(controls);
        cols.add_child(dialCard);

        // options
        const side = vbox('', {style: 'spacing: 12px;', x_expand: true});
        const modeCard = vbox('pd-card');
        modeCard.add_child(label('MODE', 'pd-label'));
        const modes = hbox('', {style: 'spacing: 6px;'});
        this._modeBtns = {};
        for (const [id, name] of [['countdown', 'Focus'], ['stopwatch', 'Stopwatch']]) {
            const b = new St.Button({label: name, style_class: 'pd-preset', toggle_mode: true, can_focus: true});
            b.connect('clicked', () => t.setMode(id));
            pressable(b);
            this._modeBtns[id] = b;
            modes.add_child(b);
        }
        modeCard.add_child(modes);
        side.add_child(modeCard);

        this._presetCard = vbox('pd-card');
        this._presetCard.add_child(label('PRESETS', 'pd-label'));
        const grid = new St.Widget({layout_manager: new Clutter.GridLayout({column_homogeneous: true, row_spacing: 6, column_spacing: 6})});
        this._presetBtns = [];
        PRESETS.forEach(([min, txt], i) => {
            const b = new St.Button({label: txt, style_class: 'pd-preset', toggle_mode: true, can_focus: true, x_expand: true});
            b.connect('clicked', () => {
                t.reset();
                t.setDuration(min * 60);
            });
            pressable(b);
            b._min = min;
            this._presetBtns.push(b);
            grid.layout_manager.attach(b, i % 3, Math.floor(i / 3), 1, 1);
        });
        this._presetCard.add_child(grid);
        side.add_child(this._presetCard);

        const tip = vbox('pd-tile-lavender');
        tip.add_child(label('FOCUS TIP', 'pd-label'));
        this._tip = label('Timers keep running when the drawer closes; the clock shows the countdown.', 'pd-sub', {x_expand: true});
        this._tip.clutter_text.line_wrap = true;
        tip.add_child(this._tip);
        side.add_child(tip);
        side.add_child(spacer());
        cols.add_child(side);

        this._ids = [t.connect('changed', () => this._requestSync(true)), t.connect('tick', () => this._requestSync(false))];
        this._sync(false);
    }

    _requestSync(animate) {
        if (this._visible) this._sync(animate);
        else this._dirty = true;
    }

    onShow() {
        super.onShow();
        this._dirty = false;
        this._sync(false);
    }

    onHide() {
        super.onHide();
    }

    _sync(animate) {
        const t = this._t;
        this._big.text = t.display;
        this._state.text = t.running ? (t.mode === 'stopwatch' ? 'RUNNING' : 'FOCUSING') : (t.mode === 'countdown' && t.remaining <= 0 ? 'DONE' : (t.elapsed > 0 || t.remaining < t.duration ? 'PAUSED' : 'READY'));
        this._play.child.icon_name = t.running ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._ring.setValue(t.progress, {animate: true, duration: animate ? 600 : 300});
        for (const [id, b] of Object.entries(this._modeBtns)) b.checked = t.mode === id;
        this._presetCard.visible = t.mode === 'countdown';
        this._plus.visible = t.mode === 'countdown';
        for (const b of this._presetBtns) b.checked = t.duration === b._min * 60;
    }

    destroy() {
        this._ids.forEach(id => this._t.disconnect(id));
        super.destroy();
    }
}
