// Geometry of the window wheel: a ring of icons around a preview. No GNOME imports, so
// devtools/test-drawers.js can check it. Angles are radians, clockwise, 0 pointing right.
export const SIZE = 380;           // the whole panel
export const MAX_WINDOWS = 14;
export const HUB = 218;            // the disc in the middle
const TAU = 2 * Math.PI, TOP = -Math.PI / 2;
const RING = 148;                  // centre of the wheel to the centre of an icon

/** Icons shrink a little once the ring gets crowded. */
export const iconSize = n => Math.max(34, Math.min(44, Math.floor(TAU * RING / Math.max(1, n) * 0.62)));

/** The most recent window is at the top, older ones follow clockwise. */
export const slotAngle = (i, n) => TOP + i / Math.max(1, n) * TAU;

export const slotPosition = (angle, reach = 1) => [SIZE / 2 + Math.cos(angle) * RING * reach, SIZE / 2 + Math.sin(angle) * RING * reach];

/** `to`, turned by whole circles until it is the short way round from `from`. */
export const nearestTurn = (from, to) => to + Math.round((from - to) / TAU) * TAU;

/** What is under a point of the panel: 'hub', the index of an icon's sector, or null outside the wheel. */
export function hit(x, y, n) {
    const dx = x - SIZE / 2, dy = y - SIZE / 2, d = Math.hypot(dx, dy);
    if (d <= HUB / 2) return 'hub';
    if (d > SIZE / 2 || !n) return null;
    return Math.round(((Math.atan2(dy, dx) - TOP) / TAU + 1) * n) % n;
}
