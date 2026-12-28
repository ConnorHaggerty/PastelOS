import {FONT as SANS} from './shellStyles.js';
import {PASTEL_NAMES} from './tokens.js';

const rgb = (t, n) => `rgb(${t.rgb[n].join(',')})`;
const rgba = (t, n, a) => `rgba(${t.rgb[n].join(',')},${a})`;
const grey = (t, a) => `rgba(${t.grey.join(',')},${a})`;
const hexA = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export function buildCss(t, glass = false) {
    const A = t.accent;
    const light = t.name === 'light';
    return `
/* ── shared bits ──────────────────────────────────── */
/* Caelestia cards: flat surfaceContainer, no border, Tokens.rounding radii, padding.large. */
.pd-card { background-color: ${hexA(t.s2, glass ? 0.55 : 1)}; border-radius: 28px; padding: 16px; spacing: 10px; }
.pd-card-flat { background-color: ${hexA(t.s2, 0.6)}; border-radius: 20px; padding: 12px; spacing: 8px; }
.pd-label { font-size: 10.5px; font-weight: 800; letter-spacing: 1.4px; color: ${t.text3}; }
.pd-title { font-family: ${SANS}; font-size: 17px; font-weight: 600; color: ${t.text1}; }
.pd-hero { font-family: ${SANS}; font-size: 26px; font-weight: 600; color: ${t.text1}; }
.pd-big { font-family: ${SANS}; font-size: 32px; font-weight: 700; color: ${t.text1}; font-feature-settings: "tnum"; }

.pd-text { font-family: ${SANS}; font-size: 13px; color: ${t.text1}; }
.pd-sub { font-size: 12px; color: ${t.text2}; }
.pd-muted { font-size: 11.5px; color: ${t.text3}; }
.pd-empty { font-size: 13px; color: ${t.text3}; padding: 18px 0; text-align: center; }
.pd-value { font-family: ${SANS}; font-size: 20px; font-weight: 600; color: ${t.text1}; font-feature-settings: "tnum"; }
.pd-btn { border-radius: 999px; padding: 7px 14px; font-size: 12.5px; font-weight: 700; color: ${t.onAccent}; background-color: ${rgb(t, A)}; }
.pd-btn:hover { background-color: ${rgba(t, A, 0.85)}; }
.pd-btn:insensitive { opacity: 0.45; }
.pd-btn-ghost { background-color: ${t.s3}; color: ${t.text1}; }
.pd-btn-ghost:hover { background-color: ${t.s4}; }
.pd-icon-btn { border-radius: 999px; padding: 7px; color: ${t.text2}; }
.pd-icon-btn:hover { background-color: ${t.wash}; color: ${t.text1}; }
.pd-icon-btn StIcon { icon-size: 16px; }
.pd-entry { border-radius: 999px; padding: 7px 14px; background-color: ${t.s3}; color: ${t.text1};
  border: 1px solid transparent; caret-color: ${t.ink[A]}; selection-background-color: ${rgba(t, A, 0.4)}; }
.pd-entry:focus { border-color: ${rgba(t, A, 0.7)}; }
.pd-entry StLabel.hint-text { color: ${t.text3}; }
.pd-bar-track { height: 6px; border-radius: 3px; background-color: ${grey(t, 0.22)}; }
.pd-bar-fill { height: 6px; border-radius: 3px; }
.pd-row { spacing: 10px; padding: 7px 8px; border-radius: 12px; }
.pd-row:hover { background-color: ${t.wash}; }
.pd-check { width: 18px; height: 18px; border-radius: 9px; border: 2px solid ${t.text3}; }
.pd-check-on { border-color: ${rgb(t, 'mint')}; background-color: ${rgb(t, 'mint')}; }
.pd-sep { height: 1px; background-color: ${t.border}; }
.pd-scroll StScrollBar { padding: 0 2px; }
.pd-scroll StScrollBar StButton#vhandle { background-color: ${grey(t, 0.35)}; border-radius: 4px; }

/* ── agents ── */
.pd-pill-chip { border-radius: 999px; padding: 0 8px; font-size: 11px; font-weight: 700; font-feature-settings: "tnum"; }
.pd-pill-dot { width: 7px; height: 7px; border-radius: 4px; }

/* ── calendar ─────────────────────────────────────── */
.pd-cal-nav { spacing: 4px; }
.pd-weekday { font-size: 10.5px; font-weight: 800; color: ${t.text3}; text-align: center; min-width: 36px; }
.pd-day { font-size: 12.5px; color: ${t.text1}; text-align: center; min-width: 36px; min-height: 32px; border-radius: 999px; }
.pd-day:hover { background-color: ${t.wash}; }
.pd-day-out { color: ${t.text3}; }
.pd-day-today { background-color: ${rgb(t, A)}; color: ${t.onAccent}; font-weight: 800; }
.pd-day-today:hover { background-color: ${rgba(t, A, 0.85)}; }
.pd-day-sel { border: 1.5px solid ${rgba(t, A, 0.8)}; }
.pd-day-event { border-bottom: 2px solid ${rgb(t, 'peach')}; }
.pd-event { spacing: 10px; padding: 8px 10px; border-radius: 12px; background-color: ${t.s3}; }
.pd-event-bar { width: 4px; border-radius: 2px; }
.pd-clockface { spacing: 2px; }

/* ── timer ────────────────────────────────────────── */
.pd-preset { border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700; background-color: ${t.s3}; color: ${t.text2}; }
.pd-preset:hover { background-color: ${t.s4}; color: ${t.text1}; }
.pd-preset:checked { background-color: ${rgba(t, A, t.tintHover)}; color: ${t.ink[A]}; }
.pd-round-btn { border-radius: 999px; width: 46px; height: 46px; background-color: ${t.s3}; color: ${t.text1}; }
.pd-round-btn:hover { background-color: ${t.s4}; }
.pd-round-main { width: 58px; height: 58px; background-color: ${rgb(t, A)}; color: ${t.onAccent}; }
.pd-round-main:hover { background-color: ${rgba(t, A, 0.85)}; }
.pd-round-btn StIcon { icon-size: 18px; }

/* ── media ────────────────────────────────────────── */
.pd-art { border-radius: 14px; background-color: ${t.s3}; }
.pd-media-title { font-size: 14px; font-weight: 700; color: ${t.text1}; }
${PASTEL_NAMES.map(n => `
.pd-chip-${n} { background-color: ${rgba(t, n, t.tintA)}; border: 1px solid ${rgba(t, n, t.tintLine)}; color: ${t.ink[n]}; }
.pd-dot-${n} { background-color: ${rgb(t, n)}; box-shadow: 0 0 8px ${rgba(t, n, 0.45)}; }
.pd-fill-${n} { background-color: ${rgb(t, n)}; }
.pd-tile-${n} { background-color: ${rgba(t, n, t.tintA)}; border: 1px solid ${rgba(t, n, t.tintLine)}; border-radius: 16px; padding: 12px; spacing: 4px; }
.pd-tile-${n} .pd-value { color: ${t.ink[n]}; }
.pd-ink-${n} { color: ${t.ink[n]}; }`).join('')}

/* ── fluid quick settings: same rounding as the drawers ── */
.quick-settings.pd-fluid { border-radius: 26px; }
`;
}
