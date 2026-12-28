// The Caelestia surface: bar, border and panels as ONE shape with circular concave joins.
// Ported from caelestia-dots/shell plugin/src/Caelestia/Blobs (blob.frag + blobshape.cpp), GPL-3.0.
// The GLSL draws it; surfaceSdf() is the same maths in JS so the shape can be unit-tested.
import {BAR_W, BORDER, ROUNDING, SMOOTHING} from './drawers.js';

export const MAX_RECTS = 8;
const HEAD = 16, STRIDE = 9;
export const UNIFORMS = HEAD + MAX_RECTS * STRIDE;
const OUT = 50;    // the frame extends past the screen so its outer edge never shows

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const smoothstep = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
const sdBox = (px, py, cx, cy, hw, hh) => {
    const dx = Math.abs(px - cx) - hw, dy = Math.abs(py - cy) - hh;
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0);
};
const smin = (a, b, k) => Math.max(k, Math.min(a, b)) - Math.hypot(Math.max(k - a, 0), Math.max(k - b, 0));

/** A corner is squared only within ±smoothing of the edge it joins (blobshape.cpp cornerFillFactor). */
const cornerFill = sd => Math.max(smoothstep(0, SMOOTHING, sd), smoothstep(0, -SMOOTHING, sd));

/** Centre/half-size form with effective per-corner radii (tr, br, bl, tl). */
export function resolve({W, H, rects, bar = BAR_W}) {
    const inner = {l: bar, t: BORDER, r: W - BORDER, b: H - BORDER};
    const list = rects.slice(0, MAX_RECTS).map(r => ({...r, cx: r.x + r.w / 2, cy: r.y + r.h / 2, hw: r.w / 2, hh: r.h / 2}));
    const icx = (inner.l + inner.r) / 2, icy = (inner.t + inner.b) / 2, ihw = (inner.r - inner.l) / 2, ihh = (inner.b - inner.t) / 2;
    list.forEach((r, i) => {
        const base = Math.min(r.r, r.hw, r.hh);
        const want = [r.tr ?? base, r.br ?? base, r.bl ?? base, r.tl ?? base].map(v => Math.min(v, base));
        const xs = [r.x + r.w, r.x + r.w, r.x, r.x], ys = [r.y, r.y + r.h, r.y + r.h, r.y];
        r.radii = want.map((v, k) => {
            let f = cornerFill(sdBox(xs[k], ys[k], icx, icy, ihw, ihh));
            list.forEach((o, j) => {
                if (j !== i && o.id !== r.exclude) f = Math.min(f, cornerFill(sdBox(xs[k], ys[k], o.cx, o.cy, o.hw, o.hh)));
            });
            return Math.max(v * f, 2);
        });
        r.partner = r.exclude ? list.findIndex(o => o.id === r.exclude) : -1;
    });
    return {inner, list};
}

/** Signed distance to the surface at (x, y): negative inside. Mirrors FRAGMENT below. */
export function surfaceSdf(x, y, {W, H, rects, bar = BAR_W}) {
    const k = SMOOTHING;
    const {inner, list} = resolve({W, H, rects, bar});
    const ds = list.map(r => {
        if (Math.abs(x - r.cx) > r.hw + k * 1.5 || Math.abs(y - r.cy) > r.hh + k * 1.5) return 1e10;
        const px = x - r.cx, py = y - r.cy;
        const rad = px > 0 ? (py > 0 ? r.radii[1] : r.radii[0]) : (py > 0 ? r.radii[2] : r.radii[3]);
        const qx = Math.abs(px) - r.hw + rad, qy = Math.abs(py) - r.hh + rad;
        let d = Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - rad;
        const yProx = 1 - Math.min(smoothstep(0, k, r.cy + r.hh - inner.t), smoothstep(0, k, inner.b - (r.cy - r.hh)));
        const xProx = 1 - Math.min(smoothstep(0, k, r.cx + r.hw - inner.l), smoothstep(0, k, inner.r - (r.cx - r.hw)));
        const ex = Math.abs(px) - r.hw, ey = Math.abs(py) - r.hh;
        const cl = Math.hypot(Math.max(ex, 0), Math.max(ey, 0));
        const faceY = smoothstep(-4, 4, ey - ex), t = smoothstep(0, 2, cl);
        const wx = (1 - faceY) * (1 - t) + Math.max(ex, 0) / Math.max(cl, 0.001) * t;
        const wy = faceY * (1 - t) + Math.max(ey, 0) / Math.max(cl, 0.001) * t;
        return d * (1 + (xProx * wx + yProx * wy) * 3);
    });
    let m = Math.min(1e10, ...ds);
    for (let i = 0; i < ds.length; i++) {
        for (let j = i + 1; j < ds.length; j++) {
            if (list[i].partner === j || list[j].partner === i || Math.max(ds[i], ds[j]) >= k) continue;
            m = Math.min(m, smin(ds[i], ds[j], k));
        }
    }
    const dOuter = sdBox(x, y, W / 2, H / 2, W / 2 + OUT, H / 2 + OUT);
    const ihw = (inner.r - inner.l) / 2, ihh = (inner.b - inner.t) / 2;
    const qx = Math.abs(x - (inner.l + inner.r) / 2) - ihw + ROUNDING, qy = Math.abs(y - (inner.t + inner.b) / 2) - ihh + ROUNDING;
    const dInner = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - ROUNDING;
    return smin(m, Math.max(dOuter, -dInner), k);
}

/** Splits possibly-overlapping [x1, y1, x2, y2] boxes into boxes that never overlap. */
export function disjoint(boxes) {
    const ys = [...new Set(boxes.flatMap(b => [b[1], b[3]]))].sort((a, b) => a - b);
    const out = [];
    let open = [];
    for (let i = 0; i + 1 < ys.length; i++) {
        const [y1, y2] = [ys[i], ys[i + 1]];
        const spans = [];
        for (const [a, b] of boxes.filter(q => q[1] <= y1 && q[3] >= y2).map(q => [q[0], q[2]]).sort((p, q) => p[0] - q[0])) {
            const last = spans[spans.length - 1];
            if (last && a <= last[1]) last[1] = Math.max(last[1], b);
            else spans.push([a, b]);
        }
        open = spans.map(([a, b]) => {
            const above = open.find(q => q[0] === a && q[2] === b && q[3] === y1);
            if (above) {
                above[3] = y2;
                return above;
            }
            const box = [a, y1, b, y2];
            out.push(box);
            return box;
        });
    }
    return out;
}

/** Screen boxes the surface can touch: only these are painted. */
export function paintRegions(W, H, rects, bar = BAR_W) {
    const c = ROUNDING + 2, m = SMOOTHING + 2;
    const boxes = [
        [0, 0, bar + 1, H], [W - BORDER - 1, 0, W, H], [0, 0, W, BORDER + 1], [0, H - BORDER - 1, W, H],
        [bar, BORDER, bar + c, BORDER + c], [W - BORDER - c, BORDER, W - BORDER, BORDER + c],
        [bar, H - BORDER - c, bar + c, H - BORDER], [W - BORDER - c, H - BORDER - c, W - BORDER, H - BORDER],
        ...rects.map(r => [r.x - m, r.y - m, r.x + r.w + m, r.y + r.h + m]),
    ].map(b => [clamp(Math.floor(b[0]), 0, W), clamp(Math.floor(b[1]), 0, H), clamp(Math.ceil(b[2]), 0, W), clamp(Math.ceil(b[3]), 0, H)])
        .filter(b => b[2] > b[0] && b[3] > b[1]);
    return disjoint(boxes);
}

/** Everything the shader needs, as one float array. */
export function packUniforms({W, H, rects, color, opacity = 1, bar = BAR_W}) {
    const {inner, list} = resolve({W, H, rects, bar});
    const u = new Array(UNIFORMS).fill(0);
    [W, H, SMOOTHING, list.length, ...color, inner.l, inner.t, inner.r, inner.b, ROUNDING, opacity, OUT].forEach((v, i) => {
        u[i] = v;
    });
    list.forEach((r, i) => {
        [r.cx, r.cy, r.hw, r.hh, ...r.radii, r.partner].forEach((v, k) => {
            u[HEAD + i * STRIDE + k] = v;
        });
    });
    return u;
}

export const DECLARATIONS = `
uniform float pdU[${UNIFORMS}];
float pdBox(vec2 p, vec2 c, vec2 h) {
    vec2 d = abs(p - c) - h;
    return length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0);
}
float pdSmin(float a, float b, float k) {
    return max(k, min(a, b)) - length(max(vec2(k) - vec2(a, b), vec2(0.0)));
}
float pdSurface(vec2 p) {
    float k = pdU[2];
    int n = int(pdU[3] + 0.5);
    vec4 inner = vec4(pdU[8], pdU[9], pdU[10], pdU[11]);
    float ds[${MAX_RECTS}];
    float m = 1e10;
    for (int i = 0; i < ${MAX_RECTS}; i++) {
        ds[i] = 1e10;
        if (i >= n) continue;
        int o = ${HEAD} + i * ${STRIDE};
        vec2 c = vec2(pdU[o], pdU[o + 1]);
        vec2 h = vec2(pdU[o + 2], pdU[o + 3]);
        vec2 q = p - c;
        if (abs(q.x) > h.x + k * 1.5 || abs(q.y) > h.y + k * 1.5) continue;
        float r = q.x > 0.0 ? (q.y > 0.0 ? pdU[o + 5] : pdU[o + 4]) : (q.y > 0.0 ? pdU[o + 6] : pdU[o + 7]);
        vec2 e = abs(q) - h;
        vec2 g = e + vec2(r);
        float d = min(max(g.x, g.y), 0.0) + length(max(g, vec2(0.0))) - r;
        // narrow the blend on the side facing a nearby border
        float yProx = 1.0 - min(smoothstep(0.0, k, c.y + h.y - inner.y), smoothstep(0.0, k, inner.w - (c.y - h.y)));
        float xProx = 1.0 - min(smoothstep(0.0, k, c.x + h.x - inner.x), smoothstep(0.0, k, inner.z - (c.x - h.x)));
        vec2 ep = max(e, vec2(0.0));
        float cl = length(ep);
        float faceY = smoothstep(-4.0, 4.0, e.y - e.x);
        float t = smoothstep(0.0, 2.0, cl);
        vec2 w = mix(vec2(1.0 - faceY, faceY), ep / max(cl, 0.001), t);
        d *= 1.0 + (xProx * w.x + yProx * w.y) * 3.0;
        ds[i] = d;
        m = min(m, d);
    }
    for (int i = 0; i < ${MAX_RECTS}; i++) {
        if (i >= n || ds[i] >= k) continue;
        int pi = int(floor(pdU[${HEAD} + i * ${STRIDE} + 8] + 0.5));
        for (int j = i + 1; j < ${MAX_RECTS}; j++) {
            if (j >= n || ds[j] >= k || j == pi) continue;
            m = min(m, pdSmin(ds[i], ds[j], k));
        }
    }
    vec2 size = vec2(pdU[0], pdU[1]);
    float dOuter = pdBox(p, size * 0.5, size * 0.5 + vec2(pdU[14]));
    float ir = pdU[12];
    float dInner = pdBox(p, (inner.xy + inner.zw) * 0.5, (inner.zw - inner.xy) * 0.5 - vec2(ir)) - ir;
    return pdSmin(m, max(dOuter, -dInner), k);
}
`;

export const FRAGMENT = `
    float pdD = pdSurface(cogl_tex_coord0_in.xy * vec2(pdU[0], pdU[1]));
    float pdW = max(fwidth(pdD), 0.0001);
    float pdA = (1.0 - smoothstep(-pdW, pdW, pdD)) * pdU[7] * pdU[13];
    cogl_color_out = vec4(vec3(pdU[4], pdU[5], pdU[6]) * pdA, pdA);
`;
