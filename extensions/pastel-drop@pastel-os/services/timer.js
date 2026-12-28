import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Emitter} from '../lib/emitter.js';

/** Countdown (focus) or stopwatch. Keeps running while the sheet is closed; the pill shows it. */
export class TimerService extends Emitter {
    constructor() {
        super();
        this.mode = 'countdown';
        this.duration = 25 * 60;
        this.remaining = this.duration;
        this.elapsed = 0;
        this.running = false;
        this._t = 0;
        this._last = 0;
    }

    get progress() {
        if (this.mode === 'stopwatch') return (this.elapsed % 60) / 60;
        return this.duration > 0 ? 1 - this.remaining / this.duration : 0;
    }

    get display() {
        const s = Math.max(0, Math.round(this.mode === 'countdown' ? this.remaining : this.elapsed));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        const pad = v => String(v).padStart(2, '0');
        return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
    }

    setMode(mode) {
        this.reset();
        this.mode = mode;
        this.emit('changed');
    }

    setDuration(sec) {
        this.duration = Math.max(1, sec);
        if (!this.running) this.remaining = this.duration;
        this.emit('changed');
    }

    add(sec) {
        this.duration += sec;
        this.remaining += sec;
        this.emit('changed');
    }

    toggle() {
        this.running ? this.pause() : this.start();
    }

    start() {
        if (this.running) return;
        if (this.mode === 'countdown' && this.remaining <= 0) this.remaining = this.duration;
        this.running = true;
        this._last = GLib.get_monotonic_time();
        this._t = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => this._tick());
        this.emit('changed');
    }

    pause() {
        if (!this.running) return;
        this._tick();
        this.running = false;
        if (this._t) GLib.source_remove(this._t);
        this._t = 0;
        this.emit('changed');
    }

    reset() {
        this.pause();
        this.remaining = this.duration;
        this.elapsed = 0;
        this.emit('changed');
    }

    _tick() {
        const now = GLib.get_monotonic_time();
        const dt = (now - this._last) / 1e6;
        this._last = now;
        if (this.mode === 'stopwatch') {
            this.elapsed += dt;
        } else {
            this.remaining -= dt;
            if (this.remaining <= 0) {
                this.remaining = 0;
                this.running = false;
                this._t = 0;
                this.emit('changed');
                this._finished();
                return GLib.SOURCE_REMOVE;
            }
        }
        this.emit('tick');
        return GLib.SOURCE_CONTINUE;
    }

    _finished() {
        const mins = Math.round(this.duration / 60);
        Main.notify('Timer finished', `${mins} minute${mins === 1 ? '' : 's'} are up.`);
        try {
            global.display.get_sound_player().play_from_theme('complete', 'Timer finished', null);
        } catch {}
        this.emit('finished');
    }

    destroy() {
        if (this._t) GLib.source_remove(this._t);
        this._t = 0;
    }
}
