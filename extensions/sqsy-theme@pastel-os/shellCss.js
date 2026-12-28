// The sqsy look for stock GNOME Shell, layered over the default stylesheet.
import {PASTEL_NAMES} from './tokens.js';

const rgb = (t, n) => `rgb(${t.rgb[n].join(',')})`;
const rgba = (t, n, a) => `rgba(${t.rgb[n].join(',')},${a})`;
const hexA = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
// Quick toggles cycle through the pastels when rainbow is on.
const ORDER = ['lavender', 'mint', 'sky', 'peach', 'rose', 'lemon', 'coral'];

// Checked quick toggles: one pastel each (rainbow) or the accent. Blur my Shell restyles toggles
// under .bms-popup-background-* with up to (0,4,0) specificity, so a scoped copy with an extra
// .quick-settings class is emitted for each of its modes to keep the pastels on glass too.
// Blur my Shell glass, in the Sqsy hue. Its popup modes keep their strength (transparent/dark/light)
// but the tint becomes the variant's surface colour instead of neutral grey. Its rules are
// !important at (0,2,0); adding .bms-popup-blurred (which it puts on every blurred surface) wins.
const BMS_SURFACES = ['popup-menu-content', 'quick-settings', 'candidate-popup-content', 'osd-window', 'switcher-list',
    'workspace-switcher', 'resize-popup', 'notification-banner', 'modal-dialog'];
function bmsGlass(t) {
    const light = t.name === 'light';
    const modes = {transparent: light ? 0.55 : 0.22, dark: light ? 0.7 : 0.5, light: light ? 0.75 : 0.55};
    return Object.entries(modes).map(([m, a]) =>
        `${BMS_SURFACES.map(c => `.bms-popup-background-${m} .${c}.bms-popup-blurred`).join(', ')} { background: ${hexA(t.s1, a)} !important; border-color: ${light ? hexA(t.border, 0.6) : 'rgba(255,255,255,0.07)'}; }
.bms-popup-background-${m} .quick-toggle-menu.bms-popup-blurred { background: ${hexA(t.s2, Math.min(1, a + 0.15))} !important; }
.bms-popup-background-${m} .quick-settings .quick-toggle { background-color: ${hexA(t.s3, light ? 0.8 : 0.55)} !important; color: ${t.text1}; }
.bms-popup-background-${m} .quick-settings .icon-button, .bms-popup-background-${m} .quick-settings .quick-slider StIcon, .bms-popup-background-${m} .popup-menu-content .popup-menu-item { color: ${t.text1}; }`).join('\n');
}

function toggleRules(t, A, rainbow) {
    const scopes = ['', ...['transparent', 'light', 'dark'].map(m => `.bms-popup-background-${m} .quick-settings `)];
    return scopes.map(scope => (rainbow ? ORDER : [A]).map(c => {
        const p = rainbow ? `.sqsy-c-${c}` : '';
        const imp = scope ? ' !important' : '';
        const own = `${scope}.quick-toggle${p}`;      // a plain toggle tagged itself
        const inner = `${scope}${p} .quick-toggle`;   // the toggle inside a tagged menu toggle
        const btn = `${scope}${p} .quick-toggle-menu-button`;
        return `
${own}:checked, ${inner}:checked, ${own}:checked:focus, ${inner}:checked:focus { background-color: ${rgb(t, c)}${imp}; color: ${t.onAccent}; }
${own}:checked:hover, ${inner}:checked:hover, ${own}:checked:active, ${inner}:checked:active { background-color: ${rgba(t, c, 0.85)}${imp}; color: ${t.onAccent}; }
${own}:checked .quick-toggle-subtitle, ${inner}:checked .quick-toggle-subtitle { color: ${hexA(t.onAccent, 0.72)}; }
${btn}:checked, ${btn}:checked:hover, ${btn}:checked:focus { background-color: ${rgba(t, c, 0.78)}${imp}; color: ${t.onAccent}; }`;
    }).join('')).join('\n');
}

export function buildShellCss(t, {accent, panelOpacity, popupOpacity, rainbow}) {
    const A = accent;
    const light = t.name === 'light';
    const pop = hexA(t.s1, popupOpacity);
    const edge = light ? t.border : hexA(t.s4, 0.55);
    const SERIF = "'Fraunces', 'Source Serif 4', Georgia, serif";
    return `
stage { color: ${t.text1}; }

/* ── top bar: translucent so Blur my Shell shows through ── */
#panel { background-color: ${hexA(t.bg, panelOpacity)}; color: ${t.text1}; }
#panel.solid { background-color: ${hexA(t.bg, Math.max(panelOpacity, 0.85))}; }
#panel .panel-button { color: ${t.text1}; border-radius: 999px; -natural-hpadding: 12px; transition-duration: 200ms; }
#panel .panel-button:hover { background-color: ${t.wash}; box-shadow: none; }
#panel .panel-button:active, #panel .panel-button:overview, #panel .panel-button:focus, #panel .panel-button:checked { background-color: ${rgba(t, A, t.tintHover)}; color: ${t.ink[A]}; box-shadow: none; }
#panel .panel-button.clock-display .clock { color: ${t.text1}; background-color: transparent; }
#panel .workspace-dot { background-color: ${t.text2}; }
#panel .panel-button.activities .workspace-dot:first-child, #panel .workspace-dot.active { background-color: ${rgb(t, A)}; }
#panel .screencast-indicator, #panel .remote-access-indicator { color: ${t.ink.coral}; }
#panel .power-status.panel-status-indicators-box, #panel .system-status-icon { color: ${t.text1}; }

/* ── menus & popovers ── */
.popup-menu-boxpointer, .candidate-popup-boxpointer { -arrow-rise: 6px; -arrow-border-radius: 22px; }
.popup-menu { color: ${t.text1}; }
.popup-menu-content, .candidate-popup-content { background-color: ${pop}; border: 1px solid ${edge}; border-radius: 22px; box-shadow: 0 14px 44px 0 ${t.scrim}; padding: 8px; }
.popup-menu-item { color: ${t.text1}; border-radius: 12px; spacing: 10px; padding: 8px 12px; transition-duration: 150ms; }
.popup-menu-item:hover, .popup-menu-item:focus, .popup-menu-item.selected { background-color: ${t.wash}; color: ${t.text1}; }
.popup-menu-item:active, .popup-menu-item:checked { background-color: ${rgba(t, A, t.tintHover)}; color: ${t.ink[A]}; }
.popup-menu-item:insensitive { color: ${t.text3}; }
.popup-menu-ornament { color: ${t.ink[A]}; }
.popup-separator-menu-item .popup-separator-menu-item-separator { background-color: ${t.border}; height: 1px; }
.popup-sub-menu { background-color: ${hexA(t.s2, 0.8)}; border-radius: 14px; }
.popup-menu .popup-menu-icon { color: ${t.text2}; }

/* ── quick settings ── */
.quick-settings { background-color: ${pop}; border: 1px solid ${edge}; border-radius: 26px; padding: 14px; box-shadow: 0 18px 56px 0 ${t.scrim}; }
.quick-settings-grid { spacing-rows: 10px; spacing-columns: 10px; }
.quick-toggle, .quick-toggle-has-menu .quick-toggle { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; box-shadow: none; transition-duration: 220ms; }
.quick-toggle:hover, .quick-toggle-has-menu .quick-toggle:hover { background-color: ${t.s4}; }
.quick-toggle .quick-toggle-subtitle { color: ${t.text2}; font-weight: 500; }
.quick-toggle-has-menu .quick-toggle-menu-button { background-color: ${hexA(t.s4, 0.8)}; color: ${t.text1}; }
.quick-toggle-has-menu .quick-toggle-menu-button:hover { background-color: ${t.border}; }
/* no seam between a toggle and its arrow: the stock 1px gap shows the popup through as a line */
.quick-toggle-has-menu .quick-toggle-separator { width: 0; background-color: transparent; }
.quick-toggle-has-menu > StBoxLayout, .quick-toggle-has-menu .quick-toggle-box { spacing: 0; }
${toggleRules(t, A, rainbow)}
${bmsGlass(t)}
.quick-toggle-menu { background-color: ${hexA(t.s2, 0.96)}; border-radius: 20px; padding: 10px; color: ${t.text1}; }
.quick-toggle-menu .header .title { color: ${t.text1}; font-weight: 700; }
.quick-toggle-menu .header .subtitle { color: ${t.text2}; }
.quick-toggle-menu .header .icon { background-color: ${rgb(t, A)}; color: ${t.onAccent}; border-radius: 999px; }
.quick-toggle-menu .header .icon:checked { background-color: ${rgb(t, A)}; }
.quick-settings-system-item .icon-button, .quick-settings .icon-button { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; }
.quick-settings-system-item .icon-button:hover, .quick-settings .icon-button:hover { background-color: ${t.s4}; }
.quick-settings-system-item .power-item { background-color: ${rgba(t, 'rose', t.tintHover)}; color: ${t.ink.rose}; }
.quick-settings-system-item .power-item:hover { background-color: ${rgba(t, 'rose', 0.4)}; }
.quick-settings-system-item .power-item-box .power-item-icon { color: ${t.ink.rose}; }
.quick-settings .quick-slider .slider-bin:focus { background-color: ${t.wash}; border-radius: 999px; }
.quick-settings .quick-slider .icon-button { background-color: transparent; }
.slider { color: ${t.text1}; -barlevel-height: 6px; -barlevel-background-color: ${hexA(t.text3, 0.35)}; -barlevel-active-background-color: ${rgb(t, A)}; -barlevel-overdrive-color: ${rgb(t, 'coral')}; -barlevel-border-width: 0; -slider-handle-radius: 9px; -slider-handle-border-width: 0; }
.slider:hover { -barlevel-active-background-color: ${rgba(t, A, 0.85)}; }
.toggle-switch { background-color: ${hexA(t.text3, 0.4)}; }
.toggle-switch:checked { background-color: ${rgb(t, 'mint')}; color: ${t.onAccent}; }
.toggle-switch:checked .handle { background-color: ${t.onAccent}; }
.check-box StBin { border-radius: 6px; }
.check-box:checked StBin { background-color: ${rgb(t, A)}; }
.message-list-section-list .message, .quick-toggle-menu .popup-menu-item { border-radius: 12px; }

/* ── notifications ── */
.notification-banner { background-color: ${pop}; border: 1px solid ${edge}; border-radius: 20px; box-shadow: 0 10px 34px 0 ${t.scrim}; color: ${t.text1}; }
.notification-banner .message-title, .message .message-title { color: ${t.text1}; font-weight: 700; }
.notification-banner .message-body, .message .message-body { color: ${t.text2}; }
.notification-banner .notification-button, .message .notification-button { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; }
.notification-banner .notification-button:hover { background-color: ${rgba(t, A, t.tintHover)}; color: ${t.ink[A]}; }
.message { background-color: ${t.s2}; border-radius: 16px; color: ${t.text1}; }
.message:hover { background-color: ${t.s3}; }
.message .message-source-title, .message .event-time { color: ${t.text3}; }
.message .message-close-button, .message .message-expand-button { color: ${t.text2}; background-color: ${t.s3}; border-radius: 999px; }

/* ── OSD, switchers, dialogs ── */
.osd-window { background-color: ${pop}; border: 1px solid ${edge}; border-radius: 999px; color: ${t.text1}; box-shadow: 0 10px 34px 0 ${t.scrim}; }
.osd-window .level { -barlevel-height: 6px; -barlevel-background-color: ${hexA(t.text3, 0.35)}; -barlevel-active-background-color: ${rgb(t, A)}; -barlevel-overdrive-color: ${rgb(t, 'coral')}; }
.osd-window StIcon { color: ${t.ink[A]}; }
.switcher-popup .switcher-list, .switcher-list, .workspace-switcher-container, .resize-popup { background-color: ${pop}; border: 1px solid ${edge}; border-radius: 26px; color: ${t.text1}; }
.switcher-list .item-box { border-radius: 16px; }
.switcher-list .item-box:outlined { border: 2px solid ${rgba(t, A, 0.6)}; }
.switcher-list .item-box:selected { background-color: ${rgba(t, A, t.tintHover)}; color: ${t.ink[A]}; }
.switcher-arrow { color: ${t.text2}; }
.switcher-arrow:highlighted { color: ${t.ink[A]}; }
.ws-switcher-indicator { background-color: ${hexA(t.text3, 0.5)}; }
.ws-switcher-indicator:active { background-color: ${rgb(t, A)}; }
.modal-dialog { background-color: ${hexA(t.s1, 0.97)}; border: 1px solid ${edge}; border-radius: 28px; color: ${t.text1}; box-shadow: 0 20px 60px 0 ${t.scrim}; }
.modal-dialog .modal-dialog-content-box { padding: 28px; }
.modal-dialog-button-box { background-color: transparent; padding: 0 16px 16px 16px; spacing: 10px; }
.modal-dialog-button-box .modal-dialog-button { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; }
.modal-dialog-button-box .modal-dialog-button:hover { background-color: ${t.s4}; }
.modal-dialog-button-box .modal-dialog-button:default { background-color: ${rgb(t, A)}; color: ${t.onAccent}; }
.modal-dialog-button-box .modal-dialog-button:default:hover { background-color: ${rgba(t, A, 0.85)}; }
.modal-dialog-button-box .modal-dialog-button.destructive-action { background-color: ${rgb(t, 'rose')}; color: ${t.onAccent}; }
.modal-dialog .modal-dialog-title, .headline { font-family: ${SERIF}; color: ${t.text1}; }
.modal-dialog .modal-dialog-description { color: ${t.text2}; }
.end-session-dialog .modal-dialog-linked-button { border-radius: 999px; }
.prompt-dialog-password-entry, .modal-dialog StEntry { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; border: 1px solid transparent; }
.modal-dialog StEntry:focus { border-color: ${rgba(t, A, 0.7)}; }

/* ── overview ── */
#overviewGroup { background-color: ${t.bg}; }
.search-entry { background-color: ${hexA(t.s2, 0.9)}; color: ${t.text1}; border-radius: 999px; border: 1px solid ${edge}; caret-color: ${t.ink[A]}; selection-background-color: ${rgba(t, A, 0.4)}; }
.search-entry:hover { background-color: ${t.s3}; }
.search-entry:focus { background-color: ${t.s2}; border-color: ${rgba(t, A, 0.7)}; }
.search-entry .search-entry-icon { color: ${t.text2}; }
.search-entry StLabel.hint-text { color: ${t.text3}; }
.search-section-content { background-color: ${hexA(t.s1, 0.85)}; border-radius: 22px; }
.list-search-result:hover, .list-search-result:focus, .list-search-result:selected, .search-provider-icon:hover, .search-provider-icon:focus { background-color: ${rgba(t, A, t.tintA)}; border-radius: 14px; }
.list-search-result-title, .search-provider-icon-more { color: ${t.text1}; }
.list-search-result-description { color: ${t.text2}; }
#dash .dash-item-container .overview-tile .overview-icon, #dash .dash-item-container .show-apps .overview-icon, #dash .dash-item-container .grid-search-result .overview-icon { background-color: transparent; color: ${t.text1}; border-radius: 18px; }
#dash .dash-item-container .overview-tile:hover .overview-icon, #dash .dash-item-container .show-apps:hover .overview-icon { background-color: ${t.wash}; }
#dash .dash-item-container .show-apps:checked .overview-icon, #dash .dash-item-container .overview-tile:focus .overview-icon { background-color: ${rgba(t, A, t.tintHover)}; box-shadow: none; }
#dash .dash-background { background-color: ${hexA(t.s1, 0.72)}; border-radius: 26px; }
.dash-separator { background-color: ${t.border}; }
.app-well-app .overview-icon, .grid-search-result .overview-icon, .show-apps .overview-icon { border-radius: 20px; color: ${t.text1}; }
.app-well-app:hover .overview-icon, .app-well-app:focus .overview-icon, .show-apps:hover .overview-icon, .grid-search-result:hover .overview-icon { background-color: ${t.wash}; }
.app-well-app:active .overview-icon, .app-well-app:checked .overview-icon, .show-apps:checked .overview-icon { background-color: ${rgba(t, A, t.tintHover)}; }
.app-well-app-running-dot { background-color: ${rgb(t, A)}; width: 6px; height: 6px; border-radius: 3px; }
.app-folder-dialog { background-color: ${pop}; border-radius: 30px; border: 1px solid ${edge}; }
.app-folder .overview-icon { background-color: ${hexA(t.s2, 0.6)}; }
.page-indicator .page-indicator-icon { background-color: ${t.text2}; }
.page-indicator:checked .page-indicator-icon { background-color: ${rgb(t, A)}; }
.window-caption { background-color: ${pop}; color: ${t.text1}; border-radius: 999px; }
.window-close { background-color: ${rgb(t, 'rose')}; color: ${t.onAccent}; }
.workspace-thumbnail-indicator { border: 3px solid ${rgb(t, A)}; border-radius: 12px; }
.workspace-background { border-radius: 26px; }

/* ── tooltips, entries, buttons, scrollbars ── */
.dash-label, .tooltip { background-color: ${pop}; color: ${t.text1}; border-radius: 999px; border: 1px solid ${edge}; }
StEntry { selection-background-color: ${rgba(t, A, 0.4)}; selected-color: ${t.text1}; caret-color: ${t.ink[A]}; }
.button { background-color: ${t.s3}; color: ${t.text1}; border-radius: 999px; }
.button:hover { background-color: ${t.s4}; }
.button:focus { box-shadow: inset 0 0 0 2px ${rgba(t, A, 0.6)}; }
.icon-button { color: ${t.text1}; }
.icon-button:hover { background-color: ${t.wash}; }
StScrollBar StButton#vhandle, StScrollBar StButton#hhandle { background-color: ${hexA(t.text3, 0.5)}; border-radius: 999px; }
StScrollBar StButton#vhandle:hover, StScrollBar StButton#hhandle:hover { background-color: ${rgb(t, A)}; }

/* ── calendar (stock popup, if Pastel Drop is off) ── */
.calendar-today { background-color: ${rgb(t, A)} !important; color: ${t.onAccent} !important; }
.calendar-day-with-events { color: ${t.ink.peach}; font-weight: 800; }
.datemenu-today-button .date-label { font-family: ${SERIF}; }
.events-button, .world-clocks-button, .weather-button, .message-list-section-list .message { background-color: ${t.s2}; border-radius: 16px; }

/* ── lock & login touches ── */
.unlock-dialog .user-widget-label, .login-dialog .user-widget-label { color: ${t.text1}; }
.login-dialog-prompt-entry, .unlock-dialog StPasswordEntry { background-color: ${hexA(t.s2, 0.85)}; border-radius: 999px; caret-color: ${t.ink[A]}; }
${PASTEL_NAMES.map(n => `.sqsy-ink-${n} { color: ${t.ink[n]}; }`).join('\n')}
`;
}
