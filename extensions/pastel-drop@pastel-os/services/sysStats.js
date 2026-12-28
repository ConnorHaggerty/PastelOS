import GLib from 'gi://GLib';
import {Emitter} from '../lib/emitter.js';
import {readTextOr} from '../lib/fs.js';
import {parseCpuStat, cpuPercent, parseMeminfo} from '../lib/sysparse.js';
import {findGpuDevice, readGpu} from '../lib/gpu.js';

const push = (arr, v, max) => {
    arr.push(v ?? 0);
    while (arr.length > max) arr.shift();
};

export class SysStats extends Emitter {
    constructor({procRoot = '/proc', drmRoot = '/sys/class/drm', intervalMs = 1000, historyLen = 60} = {}) {
        super();
        this._proc = procRoot;
        this._drm = drmRoot;
        this._interval = intervalMs;
        this._max = historyLen;
        this._timer = 0;
        this._busy = false;
        this._prevCpu = null;
        this._gpuDev = undefined;
        this._hist = {cpu: [], ram: [], gpu: []};
        this.snapshot = {
            cpu: {pct: null, history: this._hist.cpu},
            ram: {pct: null, usedKb: 0, totalKb: 0, history: this._hist.ram},
            gpu: null,
        };
    }

    start() {
        if (this._timer) return;
        this._prevCpu = null;
        this._gpuDev = undefined;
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
            await this.sample();
        } catch (e) {
            logError(e, 'sysStats');
        } finally {
            this._busy = false;
        }
    }

    async sample() {
        const [stat, mem] = await Promise.all([
            readTextOr(`${this._proc}/stat`), readTextOr(`${this._proc}/meminfo`),
        ]);
        const cur = stat ? parseCpuStat(stat) : null;
        const cpuPct = cpuPercent(this._prevCpu, cur);
        if (cur) this._prevCpu = cur;
        const m = mem ? parseMeminfo(mem) : null;

        if (this._gpuDev === undefined) this._gpuDev = await findGpuDevice(this._drm);
        const g = this._gpuDev ? await readGpu(this._gpuDev) : null;

        push(this._hist.cpu, cpuPct, this._max);
        push(this._hist.ram, m?.usedPct, this._max);
        this.snapshot.cpu = {pct: cpuPct, history: this._hist.cpu};
        this.snapshot.ram = {
            pct: m?.usedPct ?? null, usedKb: m?.usedKb ?? 0, totalKb: m?.totalKb ?? 0, history: this._hist.ram,
        };
        if (g) {
            push(this._hist.gpu, g.busyPct, this._max);
            this.snapshot.gpu = {
                pct: g.busyPct, vramUsedB: g.vramUsedB, vramTotalB: g.vramTotalB,
                vramPct: g.vramTotalB > 0 ? 100 * g.vramUsedB / g.vramTotalB : 0,
                tempC: g.tempC, history: this._hist.gpu,
            };
        } else {
            this.snapshot.gpu = null;
        }
        this.emit('changed', this.snapshot);
    }
}
