// Material 3 expressive shapes as radius-per-angle samples, so any shape can morph into any other.
const N = 120;
const UP = -Math.PI / 2;

/** Distance from the centre to the edge of a rounded box along each angle. */
const box = (hw, hh, r, turn = 0) => a => {
    const c = Math.cos(a - turn), s = Math.sin(a - turn);
    let lo = 0, hi = 2;
    for (let i = 0; i < 26; i++) {
        const m = (lo + hi) / 2;
        const qx = Math.abs(c * m) - hw + r, qy = Math.abs(s * m) - hh + r;
        const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
        if (d < 0) lo = m;
        else hi = m;
    }
    return lo;
};
/** Regular polygon with a corner at `turn`, corners cut back by `round` and eased over. */
const poly = (n, round, turn = UP) => a => {
    const step = 2 * Math.PI / n, half = step / 2;
    const local = ((a - turn - half) % step + step) % step - half;
    const flat = Math.cos(half) / Math.cos(local);
    const cap = 1 - (1 - Math.cos(half)) * round;
    const k = 0.05;
    return flat < cap - k ? flat : cap - k * Math.exp(-(flat - cap + k) / k);
};
const wave = (n, depth, turn = UP) => a => 1 - depth / 2 + depth / 2 * Math.cos(n * (a - turn));

export const SHAPES = {
    circle: () => 1,
    square: box(0.82, 0.82, 0.3),
    pill: box(1, 0.68, 0.68, -Math.PI / 4),
    oval: a => 1 / Math.hypot(Math.cos(a + Math.PI / 4), Math.sin(a + Math.PI / 4) / 0.72),
    slanted: a => box(0.8, 0.8, 0.26)(a) * (1 - 0.1 * Math.sin(2 * a)),
    triangle: poly(3, 0.45),
    diamond: poly(4, 0.4),
    pentagon: poly(5, 0.5),
    gem: poly(6, 0.5),
    clamshell: box(1, 0.72, 0.42),
    sunny: wave(8, 0.16),
    verySunny: wave(8, 0.26),
    cookie4: wave(4, 0.24, Math.PI / 4),
    cookie6: wave(6, 0.18),
    cookie7: wave(7, 0.15),
    cookie9: wave(9, 0.12),
    cookie12: wave(12, 0.09),
    clover4: wave(4, 0.42, Math.PI / 4),
    softBurst: wave(10, 0.2),
};
export const FOCUS_SHAPES = ['slanted', 'oval', 'pill', 'triangle', 'diamond', 'pentagon', 'gem', 'verySunny', 'sunny',
    'cookie4', 'cookie6', 'cookie7', 'cookie9', 'cookie12', 'clover4', 'softBurst'];

const cache = new Map();
/** N radii in 0..1, clockwise from the right. */
export function shapeRadii(name) {
    if (!cache.has(name)) {
        const f = SHAPES[name] ?? SHAPES.circle;
        cache.set(name, Array.from({length: N}, (_, i) => Math.min(1, f(i / N * 2 * Math.PI))));
    }
    return cache.get(name);
}
