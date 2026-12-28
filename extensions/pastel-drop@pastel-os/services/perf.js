import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Emitter} from '../lib/emitter.js';
import {readTextOr, listDir} from '../lib/fs.js';

/** Temps, network rate, load, uptime and disk: the extras beyond sysStats. */
export class PerfExtras extends Emitter {
    constructor({intervalMs = 2000, historyLen = 60} = {}) {
        super();
        this._interval = intervalMs;
        this._max = historyLen;
        this._timer = 0;
        this._busy = false;
        this._prevNet = null;
        this._sensors = null;
        this.netRx = [];
        this.netTx = [];
        this.snapshot = {};
    }

    start() {
        if (this._timer) return;
        this._tick();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._interval, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
    }

    async _tick() {
        if (this._busy) return;
        this._busy = true;
        try {
            await this._sample();
            this.emit('changed', this.snapshot);
        } catch (e) {
            logError(e, 'perf extras');
        } finally {
            this._busy = false;
        }
    }

    async _findSensors() {
        const out = [];
        let names = [];
        try {
            names = await listDir('/sys/class/hwmon');
        } catch {}
        for (const h of names) {
            const base = `/sys/class/hwmon/${h}`;
            const name = (await readTextOr(`${base}/name`, ''))?.trim();
            const want = {k10temp: 'CPU', coretemp: 'CPU', zenpower: 'CPU', amdgpu: 'GPU', nouveau: 'GPU', nvme: 'NVMe'}[name];
            if (!want) continue;
            if (out.some(s => s.label === want)) continue;
            out.push({label: want, path: `${base}/temp1_input`});
        }
        return out;
    }

    async _sample() {
        if (!this._sensors) this._sensors = await this._findSensors();
        const temps = [];
        for (const s of this._sensors) {
            const v = parseInt(await readTextOr(s.path, ''));
            if (Number.isFinite(v)) temps.push({label: s.label, c: v / 1000});
        }

        const now = GLib.get_monotonic_time() / 1e6;
        const dev = await readTextOr('/proc/net/dev', '');
        let rx = 0, tx = 0;
        for (const line of dev.split('\n').slice(2)) {
            const [ifc, rest] = line.split(':');
            if (!rest || /^\s*(lo|veth|docker|br-|virbr)/.test(ifc)) continue;
            const f = rest.trim().split(/\s+/).map(Number);
            rx += f[0];
            tx += f[8];
        }
        let rxRate = 0, txRate = 0;
        if (this._prevNet) {
            const dt = now - this._prevNet.t;
            rxRate = Math.max(0, (rx - this._prevNet.rx) / dt);
            txRate = Math.max(0, (tx - this._prevNet.tx) / dt);
        }
        this._prevNet = {rx, tx, t: now};
        const push = (a, v) => {
            a.push(v);
            while (a.length > this._max) a.shift();
        };
        push(this.netRx, rxRate);
        push(this.netTx, txRate);

        const load = (await readTextOr('/proc/loadavg', '0 0 0')).split(' ').slice(0, 3).map(Number);
        const uptime = parseFloat(await readTextOr('/proc/uptime', '0'));

        let disk = null;
        try {
            const info = Gio.File.new_for_path('/').query_filesystem_info('filesystem::size,filesystem::free', null);
            const size = info.get_attribute_uint64('filesystem::size');
            const free = info.get_attribute_uint64('filesystem::free');
            disk = {size, used: size - free, pct: size ? 100 * (size - free) / size : 0};
        } catch {}

        this.snapshot = {temps, rxRate, txRate, rxHist: this.netRx, txHist: this.netTx, rxTotal: rx, txTotal: tx, load, uptime, disk};
    }
}

export function formatRate(bps) {
    if (bps < 1024) return `${Math.round(bps)} B/s`;
    if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
    return `${(bps / 1024 / 1024).toFixed(1)} MB/s`;
}

export function formatBytes(b) {
    if (b < 1024 ** 2) return `${Math.round(b / 1024)} KB`;
    if (b < 1024 ** 3) return `${Math.round(b / 1024 ** 2)} MB`;
    return `${(b / 1024 ** 3).toFixed(1)} GB`;
}
