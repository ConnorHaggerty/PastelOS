// A number that moves along one of Caelestia's bezier curves. Retargeting starts from wherever it is.
import Clutter from 'gi://Clutter';
import {bezier, SPATIAL} from '../lib/easing.js';
import {animationsEnabled} from '../lib/motion.js';

const curves = new Map();
const curveFor = c => {
    const key = c.join();
    if (!curves.has(key)) curves.set(key, bezier(...c));
    return curves.get(key);
};

export class Tween {
    /** `actor` supplies the frame clock and must be on the stage while animating. */
    constructor(actor, value, onChange) {
        this._actor = actor;
        this._onChange = onChange;
        this.value = value;
        this.target = value;
        this._timeline = null;
    }

    get running() {
        return !!this._timeline;
    }

    snap(value) {
        this._stop();
        this.target = value;
        if (this.value === value) return;
        this.value = value;
        this._onChange?.();
    }

    to(target, preset = SPATIAL, onDone = null) {
        if (target === this.target && (this._timeline || this.value === target)) return;
        this.target = target;
        this._stop();
        if (!animationsEnabled() || !this._actor.mapped) {
            this.value = target;
            this._onChange?.();
            onDone?.();
            return;
        }
        const from = this.value, f = curveFor(preset.curve);
        const tl = this._timeline = new Clutter.Timeline({actor: this._actor, duration: preset.duration});
        tl.connect('new-frame', () => {
            this.value = from + (target - from) * f(tl.get_progress());
            this._onChange?.();
        });
        tl.connect('completed', () => {
            if (this._timeline !== tl) return;
            this._timeline = null;
            this.value = target;
            this._onChange?.();
            onDone?.();
        });
        tl.start();
    }

    _stop() {
        const tl = this._timeline;
        this._timeline = null;
        tl?.stop();
    }

    destroy() {
        this._stop();
        this._onChange = null;
    }
}
