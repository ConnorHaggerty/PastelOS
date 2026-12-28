// Motion for Pastel Drop. Every size/position change rides a damped spring so it can be
// retargeted mid-flight without a jolt; small UI feedback uses the doc's expo/back easings.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

const {AnimationMode: M} = Clutter;
export const EXPO = M.EASE_OUT_EXPO;
export const BACK = M.EASE_OUT_BACK;
export const CUBIC = M.EASE_OUT_CUBIC;

export const animationsEnabled = () => St.Settings.get().enable_animations;
export const dur = ms => (animationsEnabled() ? ms : 0);

/** Spring presets. FLUID ≈ 4% overshoot, settles ~0.5 s; SNAP has none; SOFT drifts in. */
export const FLUID = {stiffness: 210, damping: 22};
export const SNAP = {stiffness: 380, damping: 40};
export const SOFT = {stiffness: 120, damping: 19};

const STEP = 1 / 240;
const MAX_DT = 0.1;

export class Spring {
    constructor(value, config = FLUID) {
        this.value = value;
        this.target = value;
        this.velocity = 0;
        this.config = config;
    }

    get settled() {
        const eps = Math.max(0.2, Math.abs(this.target) * 0.0005);
        return Math.abs(this.value - this.target) < eps && Math.abs(this.velocity) < eps * 8;
    }

    step(dt) {
        let rest = Math.min(Math.max(dt, 0), MAX_DT);
        const {stiffness: k, damping: c} = this.config;
        while (rest > 0) {
            const h = Math.min(rest, STEP);
            const a = -k * (this.value - this.target) - c * this.velocity;
            this.velocity += a * h;
            this.value += this.velocity * h;
            rest -= h;
        }
        if (this.settled) {
            this.value = this.target;
            this.velocity = 0;
            return true;
        }
        return false;
    }
}

const CLAMP = {opacity: [0, 255], scale_x: [0, 4], scale_y: [0, 4], width: [1, 1e5], height: [1, 1e5]};

/**
 * Moves actor properties to `targets` on springs. Calling again while running retargets
 * the same springs, keeping their velocity. onFrame runs after every applied frame.
 */
export function springTo(actor, targets, {config = FLUID, onFrame = null, onDone = null} = {}) {
    let st = actor._pdSpring;
    if (!st) {
        st = actor._pdSpring = {springs: new Map(), timeline: null, last: 0, onDone: null, onFrame: null};
        actor.connect('destroy', () => {
            st.timeline?.stop();
            st.timeline = null;
        });
    }
    for (const [prop, target] of Object.entries(targets)) {
        let s = st.springs.get(prop);
        if (!s) {
            s = new Spring(actor[prop], config);
            st.springs.set(prop, s);
        }
        s.target = target;
        s.config = config;
    }
    // A previous run's completion is superseded, never fired.
    st.onDone = onDone;
    st.onFrame = onFrame;

    const apply = () => {
        for (const [prop, s] of st.springs) {
            const [lo, hi] = CLAMP[prop] ?? [-1e9, 1e9];
            actor[prop] = Math.min(hi, Math.max(lo, s.value));
        }
        st.onFrame?.();
    };
    const finish = () => {
        st.timeline?.stop();
        st.timeline = null;
        apply();
        st.springs.clear();
        const done = st.onDone;
        st.onDone = null;
        done?.();
    };

    if (!animationsEnabled() || !actor.get_stage()) {
        for (const s of st.springs.values()) s.value = s.target;
        finish();
        return;
    }
    if (st.timeline) return;
    st.last = GLib.get_monotonic_time();
    st.timeline = new Clutter.Timeline({actor, duration: 1000, repeat_count: -1});
    st.timeline.connect('new-frame', () => {
        const now = GLib.get_monotonic_time();
        const dt = (now - st.last) / 1e6;
        st.last = now;
        let all = true;
        for (const s of st.springs.values()) all = s.step(dt) && all;
        if (all) finish();
        else apply();
    });
    st.timeline.start();
}

export function stopSpring(actor) {
    const st = actor._pdSpring;
    if (!st) return;
    st.timeline?.stop();
    st.timeline = null;
    st.springs.clear();
    st.onDone = null;
}

/** Hover lifts, press squashes within 100 ms, release springs back past rest. */
export function pressable(actor, {hover = 1.04, press = 0.92} = {}) {
    actor.set_pivot_point(0.5, 0.5);
    const rest = () => (actor.hover ? hover : 1);
    actor.connect('notify::hover', () => {
        if (!actor.pressed) springTo(actor, {scale_x: rest(), scale_y: rest()}, {config: FLUID});
    });
    actor.connect('notify::pressed', () => {
        if (actor.pressed) springTo(actor, {scale_x: press, scale_y: press}, {config: SNAP});
        else springTo(actor, {scale_x: rest(), scale_y: rest()}, {config: {stiffness: 300, damping: 14}});
    });
}

/** Opacity + rise, staggered. */
export function staggerIn(actors, {step = 32, distance = 10, duration = 420, delay = 0} = {}) {
    actors.forEach((a, i) => {
        a.remove_all_transitions();
        if (!animationsEnabled()) {
            a.opacity = 255;
            a.translation_y = 0;
            return;
        }
        a.opacity = 0;
        a.translation_y = distance;
        a.ease({opacity: 255, translation_y: 0, duration, delay: delay + i * step, mode: EXPO});
    });
}

// Drives a 0..1 value with the shell's own transitions (used by ring/sparkline).
export function driveValue(driver, {duration, mode = EXPO, delay = 0}, onValue) {
    driver.remove_all_transitions();
    driver.translation_x = 0;
    const id = driver.connect('notify::translation-x', () => onValue(driver.translation_x / 1000));
    driver.ease({translation_x: 1000, duration, delay, mode, onComplete: () => driver.disconnect(id)});
}
