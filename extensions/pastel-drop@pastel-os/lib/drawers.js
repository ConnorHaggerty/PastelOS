// Pure drawer layout and pointer rules, ported from caelestia-dots/shell (GPL-3.0):
// modules/drawers/{Panels,PanelBlobs,Interactions}.qml. Everything is monitor-relative and has
// no GJS imports, so devtools/test-drawers.js can check it.
//
// `offsets` holds each drawer's offsetScale: 1 = fully tucked behind its screen edge, 0 = open.

export const BORDER = 10;          // border.thickness
export const ROUNDING = 25;        // border.rounding
export const SMOOTHING = 20;       // border.smoothing
export const BAR_INNER = 40;       // sizes.bar.innerWidth
export const BAR_W = BAR_INNER + 10 * 2;
export const PANEL_RADIUS = 28;    // rounding.extraLarge
const HIDE = 5;                    // drawers park this far past the edge
const MIN_THICKNESS = 2;           // border.minThickness

export const DRAWERS = ['dashboard', 'launcher', 'session', 'osd', 'sidebar', 'utilities', 'popout'];
const DRAG = {dashboard: 50, launcher: 50, session: 30, sidebar: 80};

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Top of a bar popout centred on `center`, kept inside the border. */
export function popoutY(center, h, H) {
    return clamp(Math.round(center - h / 2), BORDER, Math.max(BORDER, H - BORDER - h));
}

/** Rects for every drawer at the given offsets. Sizes are [w, h]. The launcher stands on the on-screen keyboard. */
export function layout({W, H, sizes, offsets: o, popoutCenter = H / 2, notifsH = 0, keyboard = 0}) {
    const right = W - BORDER, bottom = H - BORDER;
    const innerW = W - BAR_W - BORDER;
    const [dw, dh] = sizes.dashboard;
    const lift = Math.max(0, keyboard - BORDER);
    const lw = sizes.launcher[0], lh = Math.min(sizes.launcher[1], H - BORDER * 2 - lift);
    const [sw, sh] = sizes.session;
    const [ow, oh] = sizes.osd;
    const [bw] = sizes.sidebar;
    const [uw, uh] = sizes.utilities;
    const [pw, ph] = sizes.popout;
    const [nw] = sizes.notifs;

    const sidebarShown = bw * (1 - o.sidebar);
    const sessionShown = sw * (1 - o.session);
    const utilities = {x: right - uw, y: bottom - uh + (uh + HIDE) * o.utilities, w: uw, h: uh};
    const sideTop = BORDER + notifsH;
    const sideBottom = Math.min(bottom, utilities.y);
    return {
        dashboard: {x: BAR_W + (innerW - dw) / 2, y: BORDER - (dh + HIDE) * o.dashboard, w: dw, h: dh},
        launcher: {x: BAR_W + (innerW - lw) / 2, y: bottom - lift - lh + (lh + lift + HIDE) * o.launcher, w: lw, h: lh, lift},
        sidebar: {x: right - bw + (bw + HIDE) * o.sidebar, y: sideTop, w: bw, h: Math.max(0, sideBottom - sideTop)},
        utilities,
        session: {x: right - sidebarShown - sw + (sw + HIDE) * o.session, y: Math.round((H - sh) / 2), w: sw, h: sh},
        osd: {x: right - sidebarShown - sessionShown - ow + (ow + HIDE) * o.osd, y: Math.round((H - oh) / 2), w: ow, h: oh},
        popout: {x: BAR_W - (pw + HIDE) * o.popout, y: popoutY(popoutCenter, ph, H), w: pw, h: ph},
        notifs: {x: right - nw, y: BORDER, w: nw, h: notifsH},
    };
}

/**
 * Rects that take part in the surface. Each is stretched back to the edge it flows from, so the
 * overshoot of the opening curve can never tear a panel off the border.
 * `popoutRound` 1 turns the popout's free side into a half circle (the window wheel).
 */
export function blobRects(l, o, {popoutRound = 0} = {}) {
    const out = [];
    const add = (id, x, y, w, h, extra = {}) => {
        if (w > 0 && h > 0) out.push({id, x, y, w, h, r: PANEL_RADIUS, ...extra});
    };
    const p = l.popout, d = l.dashboard, la = l.launcher, s = l.session, os = l.osd, sb = l.sidebar, u = l.utilities, n = l.notifs;
    if (o.dashboard < 1) add('dashboard', d.x, Math.min(d.y, BORDER), d.w, d.h + Math.max(0, d.y - BORDER));
    if (o.launcher < 1) add('launcher', la.x, la.y, la.w, la.h + la.lift + Math.max(0, -(la.h + la.lift + HIDE) * o.launcher));
    if (o.session < 1) add('session', s.x, s.y, s.w + Math.max(0, -(s.w + HIDE) * o.session), s.h);
    if (o.osd < 1) add('osd', os.x, os.y, os.w + Math.max(0, -(os.w + HIDE) * o.osd), os.h);
    // sidebar and utilities share a straight seam once the sidebar is out
    const joined = o.sidebar <= 0.08 && o.utilities < 1;
    const seam = clamp(o.sidebar / 0.3, 0, 1);
    if (o.sidebar < 1) {
        add('sidebar', sb.x, sb.y, sb.w + Math.max(0, -(sb.w + HIDE) * o.sidebar), sb.h + (o.utilities < 1 ? 2 : 0),
            {bl: o.utilities < 1 ? PANEL_RADIUS * seam : PANEL_RADIUS, exclude: joined ? 'utilities' : null});
    }
    if (o.utilities < 1) {
        // while the sidebar is sliding, utilities keeps its left edge flush with it
        const x = o.sidebar < 1 && o.sidebar < 0.08 ? Math.min(u.x, sb.x) : u.x;
        add('utilities', x, u.y, u.x + u.w - x, u.h + Math.max(0, -(u.h + HIDE) * o.utilities),
            {tl: o.sidebar < 1 ? PANEL_RADIUS * seam : PANEL_RADIUS, exclude: joined ? 'sidebar' : null});
    }
    if (n.h > 0) add('notifs', n.x, n.y, n.w, n.h);
    // the popout reaches 20% back under the bar (PanelBlobs.popoutBg.extraWidth)
    if (o.popout < 1) add('popout', Math.min(p.x, BAR_W) - p.w * 0.2, p.y, p.w * 1.2 + Math.max(0, p.x - BAR_W), p.h,
        {r: popoutRadius(p, popoutRound), tl: PANEL_RADIUS, bl: PANEL_RADIUS});
    return out;
}

export const popoutRadius = ({w, h}, round) => PANEL_RADIUS + (Math.max(PANEL_RADIUS, Math.min(w, h) / 2) - PANEL_RADIUS) * clamp(round, 0, 1);

export function newState() {
    return {dashboard: false, launcher: false, session: false, osd: false, sidebar: false, utilities: false,
        popout: null, shortcut: {}, pinned: false, drag: null};
}

const withinH = (r, y) => y >= r.y - ROUNDING && y <= r.y + r.h + ROUNDING;
const withinW = (r, x) => x >= r.x - ROUNDING && x <= r.x + r.w + ROUNDING;
const inTop = (r, s, x, y) => y < BORDER + Math.max(0, r.h * (1 - s)) && withinW(r, x);
const inBottom = (r, s, x, y, H, corner = false) =>
    y > H - (BORDER + Math.max(0, r.h * (1 - s))) - (corner ? ROUNDING : 0) && withinW(r, x);
const inRight = (r, x, y, W) => x > Math.min(W - MIN_THICKNESS, r.x) && withinH(r, y);

/** Is the point on the bar, the border, or an open drawer? */
export function contains(x, y, {W, H, rects: r, offsets: o}) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    if (x < BAR_W || x >= W - BORDER || y < BORDER || y >= H - BORDER) return true;
    return DRAWERS.some(k => o[k] < 1 && x >= r[k].x && x < r[k].x + r[k].w && y >= r[k].y && y < r[k].y + r[k].h);
}

/** Next drawer state for a pointer position (Interactions.qml onPositionChanged). */
export function interact(prev, {x, y, pressed}, {W, H, rects: r, offsets: o, hover}) {
    const st = {...prev, shortcut: {...prev.shortcut}};
    const drag = pressed ? prev.drag : null;
    const dx = drag ? x - drag[0] : 0, dy = drag ? y - drag[1] : 0;
    // hover-driven drawer: follows the pointer unless a shortcut opened it and the pointer hasn't visited yet
    const follow = (id, inside) => {
        if (st.shortcut[id]) {
            if (inside) st.shortcut[id] = false;
        } else if (!hover) {
            if (st[id] && !inside && prev.visited?.[id]) st[id] = false;
        } else if (inside) {
            st[id] = true;
        } else if (!(st.pinned && id === 'dashboard')) {
            st[id] = false;
        }
        if (inside && st[id]) st.visited = {...st.visited, [id]: true};
        else if (!st[id] && st.visited?.[id]) st.visited = {...st.visited, [id]: false};
    };

    const sidebarLeft = o.sidebar < 1 ? r.sidebar.x : W;
    follow('osd', x < sidebarLeft && inRight(r.osd, x, y, W) && y >= r.osd.y - ROUNDING);
    follow('utilities', !st.sidebar && inBottom(r.utilities, o.utilities, x, y, H, true));
    follow('dashboard', inTop(r.dashboard, o.dashboard, x, y));

    if (drag) {
        const [sx, sy] = drag;
        const onSession = sx < sidebarLeft && inRight(r.session, sx, sy, W - (BORDER - MIN_THICKNESS)) && withinH(r.session, y);
        if (onSession) {
            if (dx < -DRAG.session) st.session = true;
            else if (dx > DRAG.session) st.session = false;
        } else if (o.sidebar >= 1 && sx >= W - BORDER && dx < -DRAG.sidebar) {
            st.sidebar = true;
        }
        if (o.sidebar < 1 && sx >= r.sidebar.x && dx > DRAG.sidebar) st.sidebar = false;
        if (inBottom(r.launcher, o.launcher, sx, sy, H) && withinW(r.launcher, x)) {
            if (dy < -DRAG.launcher) st.launcher = true;
            else if (dy > DRAG.launcher) st.launcher = false;
        }
        if (inTop(r.dashboard, o.dashboard, sx, sy) && withinW(r.dashboard, x)) {
            if (dy > DRAG.dashboard) {
                st.dashboard = true;
            } else if (dy < -DRAG.dashboard) {
                st.dashboard = false;
                st.shortcut.dashboard = false;
            }
        }
    }
    return st;
}
