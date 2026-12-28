// Caelestia's motion tokens (plugin/src/Caelestia/Config/tokens.hpp): expressive cubic beziers.

/** y(t) for a CSS-style cubic bezier (0,0) (x1,y1) (x2,y2) (1,1). y may leave 0..1. */
export function bezier(x1, y1, x2, y2) {
    const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    return t => {
        if (t <= 0) return 0;
        if (t >= 1) return 1;
        let lo = 0, hi = 1;
        for (let i = 0; i < 24; i++) {
            const mid = (lo + hi) / 2;
            if (at(x1, x2, mid) < t) lo = mid;
            else hi = mid;
        }
        return at(y1, y2, (lo + hi) / 2);
    };
}

export const SPATIAL = {curve: [0.38, 1.21, 0.22, 1], duration: 500};       // expressiveDefaultSpatial
export const FAST_SPATIAL = {curve: [0.42, 1.67, 0.21, 0.9], duration: 350};
export const SLOW_SPATIAL = {curve: [0.39, 1.29, 0.35, 0.98], duration: 650};
export const EFFECTS = {curve: [0.34, 0.8, 0.34, 1], duration: 200};        // expressiveDefaultEffects
export const STANDARD = {curve: [0.2, 0, 0, 1], duration: 400};
