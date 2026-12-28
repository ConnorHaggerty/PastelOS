// Unit checks for the Caelestia drawer layout, blob surface maths and hover/drag rules.
// Run: gjs -m devtools/test-drawers.js
import {BAR_W, BORDER, ROUNDING, layout, blobRects, interact, contains, newState, popoutY} from '../extensions/pastel-drop@pastel-os/lib/drawers.js';
import {SIZE, HUB, hit, slotAngle, slotPosition, nearestTurn, iconSize} from '../extensions/pastel-drop@pastel-os/lib/wheel.js';
import {surfaceSdf, disjoint, paintRegions, packUniforms, UNIFORMS} from '../extensions/pastel-drop@pastel-os/lib/blob.js';
import {bezier, SPATIAL} from '../extensions/pastel-drop@pastel-os/lib/easing.js';
import {calc} from '../extensions/pastel-drop@pastel-os/lib/calc.js';
import {shapeRadii, SHAPES} from '../extensions/pastel-drop@pastel-os/lib/shapes.js';
import {THEMES} from '../extensions/pastel-drop@pastel-os/lib/tokens.js';
import {m3, ROLES, contrast} from '../extensions/pastel-drop@pastel-os/lib/m3.js';
import {parseForecast} from '../extensions/pastel-drop@pastel-os/lib/weatherParse.js';

let failures = 0;
function check(name, cond) {
    if (!cond) failures++;
    print(`${cond ? 'ok  ' : 'FAIL'} ${name}`);
}

const W = 1600, H = 1000;
const sizes = {dashboard: [900, 420], launcher: [632, 500], session: [102, 400], osd: [52, 200],
    sidebar: [430, 0], utilities: [430, 300], popout: [320, 240], notifs: [430, 0]};
const closed = {dashboard: 1, launcher: 1, session: 1, osd: 1, sidebar: 1, utilities: 1, popout: 1};
const at = (open, extra = {}) => layout({W, H, sizes, offsets: {...closed, ...open}, popoutCenter: 500, notifsH: 0, ...extra});

// ── tokens: border.thickness 10, rounding 25, bar = innerWidth 40 + padding 10 × 2 ──
check('border tokens', BORDER === 10 && ROUNDING === 25 && BAR_W === 60);

// ── layout: every open panel touches the border it flows out of ──
{
    const l = at({dashboard: 0, launcher: 0, session: 0, sidebar: 0, utilities: 0});
    check('dashboard hangs off the top border', l.dashboard.y === BORDER);
    check('dashboard is centred between bar and right border',
        l.dashboard.x + l.dashboard.w / 2 === BAR_W + (W - BAR_W - BORDER) / 2);
    check('launcher sits on the bottom border', l.launcher.y + l.launcher.h === H - BORDER);
    check('sidebar sits on the right border', l.sidebar.x + l.sidebar.w === W - BORDER);
    check('utilities joins the bottom of the sidebar', l.sidebar.y + l.sidebar.h === l.utilities.y &&
        l.utilities.y + l.utilities.h === H - BORDER);
    check('session moves left of the open sidebar', l.session.x + l.session.w === l.sidebar.x);
}
{
    const l = at({session: 0, osd: 0});
    check('session on the right border', l.session.x + l.session.w === W - BORDER);
    check('osd moves left of the open session', l.osd.x + l.osd.w === l.session.x);
}
{
    const l = at({});
    check('closed dashboard is fully off the top', l.dashboard.y + l.dashboard.h <= BORDER - 5);
    check('closed launcher is fully off the bottom', l.launcher.y >= H - BORDER);
    check('closed drawers add nothing to the surface', blobRects(l, {...closed}).length === 0);
}
{
    const off = {...closed, launcher: 0}, l = at({launcher: 0}, {keyboard: 330}), b = blobRects(l, off).find(r => r.id === 'launcher');
    check('launcher stands on the on-screen keyboard', l.launcher.y + l.launcher.h === H - 330 && b.y + b.h === H - BORDER);
    check('and is never pushed off the top', layout({W, H: 700, sizes, offsets: off, keyboard: 330}).launcher.y >= BORDER);
}
check('popout starts at the bar', at({popout: 0}).popout.x === BAR_W);
check('popout is kept inside the border', popoutY(980, 240, H) + 240 <= H - BORDER && popoutY(5, 240, H) >= BORDER);
{
    const l = at({sidebar: 0, utilities: 0}, {notifsH: 120});
    check('sidebar starts below notifications', l.sidebar.y === BORDER + 120);
}

// ── the window wheel ──
for (const n of [1, 2, 5, 14]) {
    const spots = Array.from({length: n}, (_, i) => slotPosition(slotAngle(i, n)));
    check(`wheel of ${n}: every icon is found under itself`, spots.every(([x, y], i) => hit(x, y, n) === i));
    check(`wheel of ${n}: icons stay between hub and rim`, spots.every(([x, y]) => {
        const d = Math.hypot(x - SIZE / 2, y - SIZE / 2), r = iconSize(n) / 2;
        return d - r >= HUB / 2 && d + r <= SIZE / 2;
    }));
    check(`wheel of ${n}: icons do not overlap`, n < 2 || Math.hypot(spots[0][0] - spots[1][0], spots[0][1] - spots[1][1]) > iconSize(n));
}
check('wheel: hub and corners', hit(SIZE / 2, SIZE / 2, 4) === 'hub' && hit(3, 3, 4) === null);
check('wheel: the marker takes the short way round', Math.abs(nearestTurn(slotAngle(0, 8), slotAngle(7, 8)) - slotAngle(0, 8)) < 1);
{
    const l = at({popout: 0}), off = {...closed, popout: 0};
    const corner = [BAR_W + l.popout.w - 6, l.popout.y + 6];
    const s = popoutRound => surfaceSdf(...corner, {W, H, rects: blobRects(l, off, {popoutRound})});
    check('wheel: the panel turns round', s(0) < s(1) && s(1) > 5);
}

// ── surface: one continuous shape ──
const sd = (x, y, l, off) => surfaceSdf(x, y, {W, H, rects: blobRects(l, off)});
{
    const off = {...closed};
    const l = at({});
    check('bar is filled', sd(30, 500, l, off) < 0);
    check('borders are filled', sd(800, 4, l, off) < 0 && sd(1596, 500, l, off) < 0 && sd(800, 996, l, off) < 0);
    check('desktop is not covered', sd(800, 500, l, off) > 0);
    check('inner corner is rounded', sd(BAR_W + 3, BORDER + 3, l, off) < 0 && sd(BAR_W + 12, BORDER + 12, l, off) > 0);
}
{
    const off = {...closed, dashboard: 0};
    const l = at({dashboard: 0});
    const d = l.dashboard;
    check('dashboard is filled', sd(d.x + 200, d.y + 200, l, off) < 0);
    check('no seam where dashboard meets the border', [2, 6, 9, 10, 11, 14, 20].every(y => sd(d.x + 300, y, l, off) < 0));
    // the join flares outwards: just outside the panel's side, right under the border, is filled…
    check('join is concave', sd(d.x - 3, BORDER + 3, l, off) < 0);
    // …while further down the side it is not, and the free corners are rounded
    check('side is straight below the join', sd(d.x - 3, BORDER + 60, l, off) > 0);
    check('free corners are rounded', sd(d.x + 3, d.y + d.h - 3, l, off) > 0);
}
{
    const off = {...closed, sidebar: 0, utilities: 0};
    const l = at({sidebar: 0, utilities: 0});
    check('sidebar and utilities read as one panel', [-4, -1, 0, 1, 4].every(dy =>
        sd(l.utilities.x + 200, l.utilities.y + dy, l, off) < 0 && sd(l.utilities.x + 2, l.utilities.y + dy, l, off) < 0));
}

// ── painted regions cover the surface and never overlap (overlap would double-blend) ──
{
    const off = {...closed, dashboard: 0, popout: 0};
    const l = at({dashboard: 0, popout: 0});
    const regions = paintRegions(W, H, blobRects(l, off));
    const inside = (x, y) => regions.filter(r => x >= r[0] && x < r[2] && y >= r[1] && y < r[3]).length;
    let miss = 0, twice = 0;
    for (let x = 1; x < W; x += 7) {
        for (let y = 1; y < H; y += 7) {
            const n = inside(x, y);
            if (n > 1) twice++;
            if (!n && sd(x, y, l, off) < 1) miss++;
        }
    }
    check('regions cover the whole surface', miss === 0);
    check('regions never overlap', twice === 0);
    check('regions skip the empty desktop', inside(1200, 800) === 0);
    check('disjoint merges overlaps', disjoint([[0, 0, 10, 10], [5, 5, 15, 15]]).reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0) === 175);
    check('uniform block has a fixed size', packUniforms({W, H, rects: blobRects(l, off), color: [0, 0, 0, 1], opacity: 1}).length === UNIFORMS);
}

// ── other monitors get the border alone ──
{
    const plain = {W, H, rects: [], bar: BORDER};
    check('border-only monitor', surfaceSdf(5, 500, plain) < 0 && surfaceSdf(30, 500, plain) > 0);
    check('border-only regions', !paintRegions(W, H, [], BORDER).some(r => r[0] <= 45 && r[2] > 45 && r[1] <= 500 && r[3] > 500));
}

// ── palette ──
for (const name of Object.keys(THEMES)) {
    const m = m3(THEMES[name], 'lemon');
    check(`${name}: every role is a hex colour`, ROLES.every(r => /^#[0-9a-f]{6}$/.test(m[r])));
    check(`${name}: text is readable`, contrast(m.onSurface, m.surface) > 7 && contrast(m.onSurfaceVariant, m.surfaceContainer) > 4 &&
        contrast(m.onPrimary, m.primary) > 4.5 && contrast(m.onPrimaryContainer, m.primaryContainer) > 4 &&
        contrast(m.onSecondaryContainer, m.secondaryContainer) > 4);
}

// ── hover and drag rules (Interactions.qml) ──
{
    const go = (st, ev, open = {}) => {
        const off = {...closed, ...open};
        return interact(st, {pressed: false, ...ev}, {W, H, rects: at(open), offsets: off, hover: true});
    };
    const cx = BAR_W + (W - BAR_W - BORDER) / 2;
    let st = go(newState(), {x: cx, y: 3});
    check('hovering the top edge opens the dashboard', st.dashboard);
    st = go(st, {x: cx, y: 200}, {dashboard: 0});
    check('dashboard stays open under the pointer', st.dashboard);
    st = go(st, {x: 200, y: 700}, {dashboard: 0});
    check('dashboard closes when the pointer leaves', !st.dashboard);
    st = go({...newState(), dashboard: true, shortcut: {dashboard: true}}, {x: 200, y: 700}, {dashboard: 0});
    check('shortcut-opened dashboard ignores the pointer elsewhere', st.dashboard);
    st = go(st, {x: cx, y: 100}, {dashboard: 0});
    check('…until the pointer has been on it', st.dashboard && !st.shortcut.dashboard);
    check('top edge away from the centre does nothing', !go(newState(), {x: 100, y: 3}).dashboard);
    check('hovering the right edge shows the OSD', go(newState(), {x: W - 1, y: H / 2}).osd);
    check('hovering the bottom right corner shows utilities', go(newState(), {x: W - 60, y: H - 3}).utilities);
    check('launcher needs a drag, not a hover', !go(newState(), {x: cx, y: H - 3}).launcher);
    const drag = (from, to, open, s = newState()) => go({...s, drag: from}, {x: to[0], y: to[1], pressed: true}, open);
    check('dragging up from the bottom opens the launcher', drag([cx, H - 3], [cx, H - 70]).launcher);
    check('a short drag does not', !drag([cx, H - 3], [cx, H - 30]).launcher);
    check('dragging in from the right opens the session menu', drag([W - 2, H / 2], [W - 40, H / 2]).session);
    check('dragging in from the top right opens the sidebar', drag([W - 2, 100], [W - 100, 100]).sidebar);
    check('dragging the dashboard up closes it',
        !drag([cx, 200], [cx, 120], {dashboard: 0}, {...newState(), dashboard: true, shortcut: {dashboard: true}}).dashboard);
    const off = interact(newState(), {x: cx, y: 3, pressed: false}, {W, H, rects: at({}), offsets: closed, hover: false});
    check('hover can be switched off', !off.dashboard);
    const pinned = go({...newState(), dashboard: true, pinned: true}, {x: 200, y: 700}, {dashboard: 0});
    check('typing in a panel keeps it open', pinned.dashboard);
    check('contains: bar, border and open panel only', contains(5, 500, {W, H, rects: at({}), offsets: closed}) &&
        !contains(800, 500, {W, H, rects: at({}), offsets: closed}) &&
        contains(cx, 200, {W, H, rects: at({dashboard: 0}), offsets: {...closed, dashboard: 0}}));
}

// ── motion curves ──
{
    const f = bezier(...SPATIAL.curve);
    check('curve endpoints', Math.abs(f(0)) < 1e-6 && Math.abs(f(1) - 1) < 1e-6);
    check('spatial curve overshoots', Math.max(...Array.from({length: 50}, (_, i) => f(i / 50))) > 1);
    check('duration', SPATIAL.duration === 500);
}

// ── launcher calculator: arithmetic only, never code ──
check('calc precedence', calc('1 + 2 * 3') === 7 && calc('(1+2)*3') === 9 && calc('-2^2') === -4 && calc('10 % 4') === 2);
check('calc functions', calc('sqrt(16) + pi') === 4 + Math.PI);
check('calc rejects anything else', calc('print(1)') === null && calc('1 +') === null && calc('') === null && calc('a.b') === null);

// ── shapes ──
check('every shape has the same sample count so they can morph',
    Object.keys(SHAPES).every(k => shapeRadii(k).length === shapeRadii('circle').length && shapeRadii(k).every(r => r > 0.2 && r <= 1.0001)));

// ── weather ──
{
    const w = parseForecast({
        current: {temperature_2m: 3.4, apparent_temperature: -1.2, relative_humidity_2m: 81, weather_code: 61, wind_speed_10m: 12.3, is_day: 1},
        daily: {time: ['2026-12-22', '2026-12-23'], weather_code: [61, 0], temperature_2m_max: [5.1, 6], temperature_2m_min: [-1, 0],
            sunrise: ['2026-12-22T07:16', ''], sunset: ['2026-12-22T16:32', '']},
    });
    check('weather parses', w.icon === 'rainy' && w.temp === 3.4 && w.days.length === 2 && w.days[1].icon === 'clear_day' && w.sunrise === '2026-12-22T07:16');
    check('weather rejects junk', parseForecast({error: true}) === null && parseForecast(null) === null);
}

print(failures ? `${failures} FAILURES` : 'ALL OK');
if (failures) throw new Error('test-drawers failed');
