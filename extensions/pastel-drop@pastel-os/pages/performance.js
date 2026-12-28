// Performance tab, ported from caelestia-dots/shell modules/dashboard/{Performance,performance/*}.qml:
// CPU and GPU hero cards over storage, network and memory.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';
import {Page} from './ui.js';
import {hexToRgba} from '../lib/geometry.js';
import {readTextOr} from '../lib/fs.js';
import {formatRate, formatBytes} from '../services/perf.js';
import {icon, text, row, col, card, stack, fill, Shape, Progress} from '../shell/kit.js';
import {Tween} from '../shell/tween.js';

const {CENTER, END, FILL, START} = Clutter.ActorAlign;
const HERO_H = 176, LOW_H = 220;

/** "AMD Ryzen 7 5800X 8-Core Processor" → "AMD Ryzen 7 5800X" */
const tidy = s => s.replace('®', '').replace(/^Advanced Micro Devices, Inc\.\s*/i, '').replace(/^\[AMD.*?\/ATI\]\s*/i, 'AMD ').replace(/^.*?NVIDIA Corporation/i, 'NVIDIA')
    .replace(/^(AMD|NVIDIA) .*\[(.+)\].*$/i, '$1 $2').replace(/\((R|TM|C)\)/gi, '').replace(/\s+(\d+-Core\s+)?Processor.*$/i, '').replace(/\s+CPU\s*@.*$/i, '').replace(/\s+/g, ' ').trim();

export class PerformancePage extends Page {
    constructor(ctx) {
        super('performance', 'Performance', 'speed');
        this._ctx = ctx;
        const top = row(12);
        this._cpu = this._hero('memory', 'CPU', 'primary');
        this._gpu = this._hero('desktop_windows', 'GPU', 'secondary');
        top.add_child(this._cpu.actor);
        top.add_child(this._gpu.actor);
        const low = row(12);
        low.add_child(this._storage());
        low.add_child(this._network());
        low.add_child(this._memory());
        this.actor.add_child(top);
        this.actor.add_child(low);
        this._names().catch(e => logError(e, 'pastel-drop: hardware names'));
        this._ids = [
            [ctx.sys, ctx.sys.connect('changed', s => this._syncSys(s))],
            [ctx.perf, ctx.perf.connect('changed', s => this._syncPerf(s))],
        ];
    }

    async _names() {
        const info = await readTextOr('/proc/cpuinfo', '');
        if (this._dead) return;
        this._cpu.sub.text = tidy(/^(?:model name|Model)\s*:\s*(.+)$/m.exec(info)?.[1] ?? '') || `${this._ctx.nproc} threads`;
        const gpus = await new Promise(ok => Gio.DBusProxy.new_for_bus(Gio.BusType.SYSTEM, Gio.DBusProxyFlags.NONE, null,
            'net.hadess.SwitcherooControl', '/net/hadess/SwitcherooControl', 'net.hadess.SwitcherooControl', null, (_o, res) => {
                try {
                    ok(Gio.DBusProxy.new_for_bus_finish(res).get_cached_property('GPUs')?.recursiveUnpack() ?? []);
                } catch {
                    ok([]);    // no switcheroo-control: the card just says "Graphics"
                }
            }));
        if (this._dead) return;
        this._gpu.sub.text = tidy((gpus.find(g => g.Default) ?? gpus[0])?.Name ?? 'Graphics');
    }

    /** HeroCard.qml: usage ring + name, temperature bar, and the usage figure on a shape. */
    _hero(name, title, role) {
        const box = stack({style_class: 'pdb-surfaceContainer', style: 'border-radius: 28px;', x_expand: true, height: HERO_H});
        const left = col(0, {x_expand: true, y_expand: true, style: 'padding: 16px 20px 20px 16px; spacing: 0;'});
        const head = row(16);
        const ring = new Progress(this._ctx, {size: 48, stroke: 4, role});
        ring.actor.add_child(icon(name, 24, role, {x_expand: true, y_expand: true}));
        head.add_child(ring.actor);
        const names = col(4, {y_align: CENTER, width: 250});
        names.add_child(text(title, 'title-m', role));
        const sub = text('', 'body-s', 'onSurfaceVariant');
        names.add_child(sub);
        head.add_child(names);
        left.add_child(head);
        left.add_child(fill());
        const heat = row(4);
        const therm = icon('thermometer', 22, role);
        heat.add_child(therm);
        const temp = text('--', 'body-m');
        heat.add_child(temp);
        left.add_child(heat);
        const track = new St.Widget({style_class: 'pdb-secondaryContainer', style: 'border-radius: 999px; margin-top: 4px;', width: 200, height: 12, x_align: START});
        const bar = new St.Widget({style_class: `pdb-${role}`, style: 'border-radius: 999px;', height: 8, width: 1});
        track.add_child(bar);
        const tw = new Tween(track, 0, () => {
            bar.width = Math.max(8, Math.round(200 * Math.min(1, Math.max(0, tw.value))));
        });
        track.connect('destroy', () => tw.destroy());
        left.add_child(track);
        box.add_child(left);

        const right = col(0, {x_expand: true, y_expand: true, x_align: END, y_align: END, style: 'padding: 12px; spacing: 0;'});
        right.add_child(text('Usage', 'body-s', 'onSurfaceVariant', {x_align: CENTER}));
        const shape = new Shape(this._ctx, {size: 100, shape: 'cookie4', role: 'secondaryContainer'});
        const usage = text('...', 'headline-s', role, {x_expand: true, y_expand: true, x_align: CENTER});
        shape.actor.add_child(usage);
        right.add_child(shape.actor);
        box.add_child(right);
        return {actor: box, sub, set: (pct, c) => {
            if (pct == null) {
                usage.text = '...';
            } else {
                ring.setValue(pct / 100);
                usage.text = `${pct.toFixed(1)}%`;
                shape.set({shape: pct >= 80 ? 'softBurst' : pct >= 40 ? 'sunny' : 'cookie4'});
            }
            const hot = c > 90;
            therm.setName(hot ? 'thermometer_alert' : 'thermometer');
            therm.setRole(hot ? 'error' : role);
            temp.text = c == null ? 'No sensor' : this._ctx.weather.fahrenheit ? `${Math.round(c * 9 / 5 + 32)}°F` : `${Math.round(c)}°C`;
            tw.to((c ?? 0) / 100);
        }};
    }

    /** 270° gauge with a figure in the middle. */
    _gauge(size, role, glyph) {
        const ring = new Progress(this._ctx, {size, stroke: 8, role, start: -225, sweep: 270});
        const mid = col(0, {x_expand: true, y_expand: true, x_align: CENTER, y_align: CENTER, style: 'spacing: 0;'});
        if (glyph) mid.add_child(icon(glyph, 22, role));
        const n = text('--', 'title-l', role, {x_align: CENTER});
        mid.add_child(n);
        mid.add_child(text('Used', 'body-s', 'onSurfaceVariant', {x_align: CENTER}));
        ring.actor.add_child(mid);
        return {actor: ring.actor, set: pct => {
            ring.setValue(pct / 100);
            n.text = `${pct.toFixed(1)}%`;
        }};
    }

    _storage() {
        const c = card('surfaceContainer', 48, 24, {x_expand: true, height: LOW_H});
        const r = row(16, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true});
        this._disk = this._gauge(124, 'secondary', 'hard_drive');
        r.add_child(this._disk.actor);
        const t = col(4, {y_align: CENTER, width: 160});
        t.add_child(text('Storage', 'title-m'));
        this._diskText = text('', 'body-l', 'secondary');
        t.add_child(this._diskText);
        r.add_child(t);
        c.add_child(r);
        return c;
    }

    _memory() {
        const c = card('surfaceContainer', 12, 16, {width: 184, height: LOW_H, style: 'border-radius: 12px; padding: 16px; spacing: 4px;'});
        const h = row(8, {x_align: CENTER});
        h.add_child(icon('memory_alt', 24, 'tertiary'));
        h.add_child(text('Memory', 'title-m'));
        c.add_child(h);
        this._ram = this._gauge(116, 'tertiary');
        this._ram.actor.margin_top = 8;
        c.add_child(this._ram.actor);
        this._ramText = text('', 'body-m', 'onSurface', {x_align: CENTER});
        c.add_child(this._ramText);
        return c;
    }

    _network() {
        const c = card('surfaceContainer', 28, 16, {width: 390, height: LOW_H, style: 'border-radius: 28px; padding: 16px 16px 12px 16px; spacing: 2px;'});
        const h = row(8);
        h.add_child(icon('swap_vert', 24, 'primary'));
        h.add_child(text('Network', 'title-m'));
        c.add_child(h);
        this._net = {rx: [], tx: []};
        this._wait = text('Collecting data...', 'body-s', 'outline', {x_expand: true, y_expand: true, x_align: CENTER});
        this._graph = new St.DrawingArea({x_expand: true, y_expand: true, x_align: FILL, y_align: FILL});
        this._graph.connect('repaint', a => this._paintNet(a));
        this._peak = new Tween(this._graph, 1024, () => this._graph.queue_repaint());
        this._graph.connect('destroy', () => this._peak.destroy());
        c.add_child(stack({x_expand: true, y_expand: true, style: 'margin: 10px 0 6px 0;'}, this._graph, this._wait));
        const line = (name, title, role, font) => {
            const r = row(8);
            r.add_child(icon(name, 20, role));
            r.add_child(text(title, 'body-s', 'onSurfaceVariant', {x_expand: true}));
            const v = text('', font, role);
            r.add_child(v);
            c.add_child(r);
            return v;
        };
        this._rx = line('download', 'Download', 'tertiary', 'body-mb');
        this._tx = line('upload', 'Upload', 'secondary', 'body-mb');
        this._total = line('history', 'Total', 'onSurfaceVariant', 'body-s');
        return c;
    }

    _paintNet(a) {
        const [w, h] = a.get_surface_size();
        const cr = a.get_context(), m = this._ctx.theme.m3, cap = 60;
        for (const [data, role, alpha] of [[this._net.tx, 'secondary', 0.15], [this._net.rx, 'tertiary', 0.2]]) {
            const n = data.length;
            if (n < 2) continue;
            const pts = data.map((v, i) => [w - (n - 1 - i) * w / (cap - 1), h - 2 - Math.min(1, v / this._peak.value) * (h - 4)]);
            const trace = () => pts.forEach(([x, y]) => cr.lineTo(x, y));
            cr.moveTo(pts[0][0], h);
            trace();
            cr.lineTo(w, h);
            cr.closePath();
            cr.setSourceRGBA(...hexToRgba(m[role], alpha));
            cr.fill();
            trace();
            cr.setLineWidth(2);
            cr.setLineJoin(1);    // round
            cr.setSourceRGBA(...hexToRgba(m[role], 1));
            cr.stroke();
        }
        cr.$dispose();
    }

    _temp(label) {
        return this._ctx.perf.snapshot.temps?.find(t => t.label === label)?.c ?? null;
    }

    _syncSys(s) {
        if (!this._visible) return;    // a sample that landed after onHide
        this._cpu.set(s.cpu.pct, this._temp('CPU'));
        this._gpu.actor.visible = !!s.gpu;
        if (s.gpu) this._gpu.set(s.gpu.pct, s.gpu.tempC ?? this._temp('GPU'));
        if (s.ram.pct != null) {
            this._ram.set(s.ram.pct);
            this._ramText.text = `${formatBytes(s.ram.usedKb * 1024)} / ${formatBytes(s.ram.totalKb * 1024)}`;
        }
    }

    _syncPerf(p) {
        if (!this._visible) return;
        if (p.disk) {
            this._disk.set(p.disk.pct);
            this._diskText.text = `${formatBytes(p.disk.used)} / ${formatBytes(p.disk.size)}`;
        }
        this._net = {rx: [...p.rxHist], tx: [...p.txHist]};
        this._wait.visible = p.rxHist.length < 2;
        this._peak.to(Math.max(1024, ...p.rxHist, ...p.txHist));
        this._graph.queue_repaint();
        this._rx.text = formatRate(p.rxRate);
        this._tx.text = formatRate(p.txRate);
        this._total.text = `↓${formatBytes(p.rxTotal)} ↑${formatBytes(p.txTotal)}`;
    }

    onShow() {
        super.onShow();
        this._ctx.sys.start();
        this._ctx.perf.start();
    }

    onHide() {
        super.onHide();
        this._ctx.sys.stop();
        this._ctx.perf.stop();
    }

    destroy() {
        this.onHide();
        this._dead = true;
        for (const [o, id] of this._ids) o.disconnect(id);
        super.destroy();
    }
}
