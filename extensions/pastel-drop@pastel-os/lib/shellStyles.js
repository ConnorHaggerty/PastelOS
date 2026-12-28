// CSS for the Caelestia shell: Material colour roles, type scale and component states.
import {m3, ROLES} from './m3.js';

// St drops the whole rule if any name after the first is quoted
export const FONT = "'Google Sans Flex', Cantarell, sans-serif";
// M3 type scale, in px. [size, weight]
const TYPE = {
    'label-s': [11, 500], 'label-l': [14, 500], 'body-s': [12.5, 400], 'body-sb': [12.5, 600], 'body-m': [14, 400], 'body-mb': [14, 600],
    'body-l': [16, 400], 'title-s': [15, 500], 'title-m': [17, 500], 'title-l': [22, 500], 'headline-s': [24, 500],
    'headline-m': [30, 600], 'display': [58, 500], 'clock': [31, 600], 'clock-s': [21, 600], 'bar-clock': [16, 500],
};
const alpha = (hex, a) => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;

export function buildShellStyles(t, glass) {
    const m = m3(t, t.accent);
    // with Blur my Shell the cards let the glass through too (Caelestia's tPalette layers)
    const layer = role => (glass && role.startsWith('surfaceContainer') ? alpha(m[role], 0.55) : m[role]);
    const state = (fg, a) => alpha(m[fg], a);
    return `
/* ── Caelestia shell ─────────────────────────────── */
#pastelShell { font-family: ${FONT}; color: ${m.onSurface}; }
${ROLES.map(r => `.pdc-${r} { color: ${m[r]}; } .pdb-${r} { background-color: ${layer(r)}; }`).join('\n')}
${Object.entries(TYPE).map(([k, [s, w]]) => `.pdt-${k} { font-family: ${FONT}; font-size: ${s}px; font-weight: ${w}; }`).join('\n')}
.pd-scrim-session { background-color: #000000; }

/* state layers */
.pd-ib { transition-duration: 150ms; }
.pd-ib-text { color: ${m.onSurfaceVariant}; }
.pd-ib-text:hover, .pd-ib-text:focus { background-color: ${state('onSurface', 0.08)}; }
.pd-ib-text:active { background-color: ${state('onSurface', 0.12)}; }
.pd-ib-tonal { background-color: ${m.secondaryContainer}; color: ${m.onSecondaryContainer}; }
.pd-ib-tonal:hover, .pd-ib-tonal:focus { background-color: ${alpha(m.secondaryContainer, 0.8)}; }
.pd-ib-filled { background-color: ${m.primary}; color: ${m.onPrimary}; }
.pd-ib-filled:hover, .pd-ib-filled:focus { background-color: ${alpha(m.primary, 0.88)}; }
.pd-ib-toggle { background-color: ${layer('surfaceContainerHighest')}; color: ${m.onSurfaceVariant}; }
.pd-ib-toggle:hover, .pd-ib-toggle:focus { background-color: ${alpha(m.surfaceContainerHighest, 0.75)}; }
.pd-ib-toggle:checked { background-color: ${m.primary}; color: ${m.onPrimary}; }
.pd-ib-session { background-color: ${layer('surfaceContainer')}; color: ${m.onSurface}; }
.pd-ib-session:hover { background-color: ${layer('surfaceContainerHigh')}; }
.pd-ib-session:focus { background-color: ${m.secondaryContainer}; color: ${m.onSecondaryContainer}; }
.pd-ib:insensitive { opacity: 0.45; }
.pd-pill { border-radius: 999px; padding: 7px 14px; }
.pd-pill-primaryContainer { background-color: ${m.primaryContainer}; color: ${m.onPrimaryContainer}; }
.pd-pill-primaryContainer:hover, .pd-pill-primaryContainer:focus { background-color: ${alpha(m.primaryContainer, 0.75)}; }
.pd-switch { border-radius: 999px; background-color: ${m.surfaceContainerHighest}; transition-duration: 200ms; padding: 0; }
.pd-switch:checked { background-color: ${m.primary}; }
.pd-switch-knob { border-radius: 999px; background-color: ${m.outline}; }
.pd-switch:checked .pd-switch-knob { background-color: ${m.onPrimary}; }
.pd-row-btn { border-radius: 16px; transition-duration: 120ms; }
.pd-row-btn:hover, .pd-row-btn:focus { background-color: ${state('onSurface', 0.08)}; }

/* bar */
.pd-bar-pill { border-radius: 999px; background-color: ${layer('surfaceContainer')}; }
.pd-bar-hot { border-radius: 999px; transition-duration: 150ms; }
.pd-bar-hot:hover { background-color: ${state('onSurface', 0.08)}; }
.pd-tray .panel-button { -natural-hpadding: 4px; -minimum-hpadding: 2px; border-radius: 999px; color: ${m.secondary}; background-color: transparent; font-family: ${FONT}; font-weight: 500; }
.pd-tray .panel-button:hover { background-color: ${state('onSurface', 0.08)}; }
.pd-tray .panel-button:active, .pd-tray .panel-button:checked, .pd-tray .panel-button:focus { background-color: ${m.secondaryContainer}; color: ${m.onSecondaryContainer}; }
.pd-tray .system-status-icon, .pd-tray StIcon { icon-size: 18px; padding: 0; margin: 0; }
.pd-unread { background-color: ${m.primary}; border-radius: 999px; }

/* launcher */
.pd-search { border-radius: 999px; padding: 13px 20px; background-color: ${layer('surfaceContainer')}; color: ${m.onSurface}; border: none; box-shadow: none; font-size: 15px;
  font-family: ${FONT}; caret-color: ${m.primary}; selection-background-color: ${alpha(m.primary, 0.35)}; }
.pd-search StLabel.hint-text { color: ${m.outline}; }
.pd-search StIcon { icon-size: 22px; color: ${m.onSurfaceVariant}; }
.pd-highlight { border-radius: 16px; background-color: ${state('onSurface', 0.08)}; }

/* dashboard calendar */
.pd-dcell { border-radius: 999px; font-family: ${FONT}; font-size: 12.5px; }

/* sidebar: the stock message list wearing the notification dock's clothes */
.pd-dock .message-list { padding: 0; margin: 0; border: none; background-color: transparent; }
.pd-dock .message-list-controls { height: 0; margin: 0; padding: 0; opacity: 0; }
.pd-dock .message-view { padding: 0; margin: 0; }
.pd-dock .message { background-color: ${layer('surfaceContainerHigh')}; color: ${m.onSurface}; border-radius: 16px; border: none; box-shadow: none; padding: 12px; margin: 0; }
.pd-dock .message:hover { background-color: ${layer('surfaceContainerHighest')}; }
.pd-dock .message-list-placeholder { color: ${m.outlineVariant}; }
.pd-dock .message-body { color: ${m.onSurfaceVariant}; }

/* popups: the banner lies directly on the surface that grows out of the corner */
.pastel-shell .notification-banner { width: 392px; margin: 0; border: none; box-shadow: none; border-radius: 16px; font-family: ${FONT};
  background-color: ${layer('surfaceContainer')} !important; color: ${m.onSurface}; }
.pastel-shell .notification-banner:hover { background-color: ${layer('surfaceContainerHigh')} !important; }

/* Blur my Shell paints its own tint on its targets; the surface already carries ours */
#pastelShell .pd-glass, #pastelShell .pd-glass.bms-popup-blurred { background: transparent !important; background-color: transparent !important; border: none; box-shadow: none; }
`;
}
