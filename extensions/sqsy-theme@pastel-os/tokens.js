// Tokens lifted from design-language.html (:root, light, ink, river).
const PASTELS = {
    rose: [242, 160, 184],
    lavender: [186, 168, 232],
    mint: [126, 221, 181],
    peach: [240, 184, 136],
    sky: [130, 196, 238],
    lemon: [226, 212, 120],
    coral: [240, 144, 128],
};

const hex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`;

const DARK = {
    name: 'dark',
    bg: '#1c1c21', s1: '#232329', s2: '#2a2a31', s3: '#32323a', s4: '#3a3a43',
    border: '#3a3a43',
    text1: '#eae8e4', text2: '#a09ca6', text3: '#6e6b76',
    rgb: PASTELS,
    ink: Object.fromEntries(Object.entries(PASTELS).map(([k, v]) => [k, hex(v)])),
    grey: [110, 107, 118],
    tintA: 0.15, tintLine: 0.34, tintHover: 0.24,
    onAccent: '#1c1c21',
    glass: 'rgba(28,28,33,0.78)', glassEdge: 'rgba(255,255,255,0.04)',
    wash: 'rgba(255,255,255,0.06)', scrim: 'rgba(0,0,0,0.6)',
};

export const THEMES = {
    dark: DARK,
    light: {
        ...DARK, name: 'light',
        bg: '#ede8bb', s1: '#f7f3d6', s2: '#e4dfae', s3: '#d9d3a0', s4: '#ccc592',
        border: '#d3cd99',
        text1: '#23211a', text2: '#575340', text3: '#7c775a',
        grey: [124, 119, 90],
        tintA: 0.30, tintLine: 0.60, tintHover: 0.42,
        glass: 'rgba(237,232,187,0.8)', glassEdge: 'rgba(60,52,20,0.08)',
        wash: 'rgba(60,52,20,0.07)', scrim: 'rgba(58,50,18,0.32)',
        ink: {
            ...DARK.ink,
            rose: '#c0587a', lavender: '#7a62c4', mint: '#23845f', peach: '#b8733a',
            sky: '#3a86bd', lemon: '#8f7d14', coral: '#c2564a',
        },
    },
    river: {
        ...DARK, name: 'river',
        bg: '#141c2b', s1: '#1b2537', s2: '#222d41', s3: '#2b374d', s4: '#354259',
        border: '#2f3b52',
        text1: '#e8ecf3', text2: '#9ba6b9', text3: '#6c788d',
        grey: [108, 120, 141],
        glass: 'rgba(20,28,43,0.8)', glassEdge: 'rgba(255,255,255,0.05)',
        wash: 'rgba(255,255,255,0.06)', scrim: 'rgba(5,10,20,0.66)',
    },
    ink: {
        ...DARK, name: 'ink',
        bg: '#100f0f', s1: '#191817', s2: '#211f1e', s3: '#2a2827', s4: '#353231',
        border: '#2e2c2a',
        text1: '#ece8e2', text2: '#a29d97', text3: '#6f6a65',
        grey: [111, 106, 101],
        tintA: 0.13, tintLine: 0.30, tintHover: 0.21,
        glass: 'rgba(16,15,15,0.8)', glassEdge: 'rgba(255,255,255,0.05)',
        wash: 'rgba(255,255,255,0.05)', scrim: 'rgba(0,0,0,0.74)',
    },
};

export const THEME_ORDER = ['dark', 'light', 'river', 'ink'];
export const PASTEL_NAMES = Object.keys(PASTELS);
