// Page widths and colour helpers: no GJS imports, unit-tested by devtools/test-panel.js.
// Where the panels go is decided in lib/drawers.js.

export const PANEL_WIDTH = 760;

/** Dashboard tab widths, as Caelestia's tabs come out (sizes.dashboard in its tokens). */
const PAGE_WIDTHS = {dashboard: 839, media: 1000, performance: 946, weather: 840};
export function pageWidthFor(id) {
    return PAGE_WIDTHS[id] ?? PANEL_WIDTH;
}

/** Surface alpha when Blur my Shell is NOT blurring the panel. Never see-through. */
export function surfaceAlpha(mode) {
    return mode === 'tint' ? 0.95 : 1;
}

/** '#rrggbb' (or '#rgb') + alpha → [r, g, b, a] floats for Cairo. */
export function hexToRgba(hex, alpha = 1) {
    let n = parseInt(String(hex).slice(1), 16);
    if (String(hex).length === 4) n = ((n >> 8) & 0xf) * 17 << 16 | ((n >> 4) & 0xf) * 17 << 8 | (n & 0xf) * 17;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, alpha];
}
