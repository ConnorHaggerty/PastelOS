// The Material 3 colour roles Caelestia styles everything with, derived from a Pastel theme + accent.
const parse = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => `#${c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a, b, t) => {
    const [x, y] = [parse(a), parse(b)];
    return hex(x.map((v, i) => v + (y[i] - v) * t));
};
const lum = h => {
    const [r, g, b] = parse(h).map(v => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
};

// M3 rotates the hue ~60° for tertiary; the nearest pastel stands in for it.
const TERTIARY = {rose: 'peach', lavender: 'rose', mint: 'sky', peach: 'lemon', sky: 'lavender', lemon: 'mint', coral: 'peach'};

export const ROLES = ['surface', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest',
    'onSurface', 'onSurfaceVariant', 'outline', 'outlineVariant', 'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer',
    'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer', 'tertiary', 'onTertiary', 'tertiaryContainer',
    'onTertiaryContainer', 'error', 'onError', 'inverseSurface', 'inverseOnSurface'];

/** Pulls `c` toward `to` until it reads against `bg`. */
function readable(c, bg, to, min) {
    let out = c;
    for (let i = 1; i <= 20 && contrast(out, bg) < min; i++) out = mix(c, to, i / 20);
    return out;
}

export function m3(t, accent) {
    const light = lum(t.bg) > 0.4;
    const deep = light ? '#000000' : '#ffffff';
    // on light themes the accents are inks: dark enough to carry white text
    const ink = c => (light ? readable(c, '#ffffff', '#000000', 4.6) : c);
    const primary = ink(t.ink[accent]);
    const tertiary = ink(t.ink[TERTIARY[accent]]);
    const secondary = ink(mix(primary, t.text2, 0.45));
    const container = c => mix(t.s2, c, light ? 0.3 : 0.24);
    const on = c => (contrast('#141416', c) >= contrast('#ffffff', c) ? '#141416' : '#ffffff');
    const roles = {
        surface: t.bg, surfaceContainerLow: t.s1, surfaceContainer: t.s2, surfaceContainerHigh: t.s3, surfaceContainerHighest: t.s4,
        onSurface: t.text1, onSurfaceVariant: t.text2, outline: t.text3, outlineVariant: mix(t.s4, t.text3, 0.2),
        primary, secondary, tertiary, error: t.ink.coral, inverseSurface: t.text1, inverseOnSurface: t.bg,
        onPrimary: on(primary), onSecondary: on(secondary), onTertiary: on(tertiary), onError: on(t.ink.coral),
        primaryContainer: container(primary), secondaryContainer: container(secondary), tertiaryContainer: container(tertiary),
    };
    roles.onSurfaceVariant = readable(roles.onSurfaceVariant, roles.surfaceContainer, deep, 4.6);
    for (const k of ['primary', 'secondary', 'tertiary']) {
        const K = k[0].toUpperCase() + k.slice(1);
        roles[`on${K}Container`] = readable(mix(roles[k], deep, 0.25), roles[`${k}Container`], deep, 5);
    }
    return roles;
}
