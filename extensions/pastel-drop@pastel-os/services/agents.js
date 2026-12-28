import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Emitter} from '../lib/emitter.js';
import {loadJobs, sortJobs} from '../lib/jobs.js';
import {scanClaude, cpuPctFromTicks} from '../lib/procscan.js';
import {loadConfig} from '../lib/agentConfig.js';

export class Agents extends Emitter {
    constructor({procRoot = '/proc', jobsDir, uid, clkTck = 100, intervalMs = 2000, now = Date.now}) {
        super();
        this._proc = procRoot;
        this._jobsDir = jobsDir;
        this._uid = uid;
        this._clk = clkTck;
        this._interval = intervalMs;
        this._now = now;
        this._timer = 0;
        this._debounce = 0;
        this._monitor = null;
        this._busy = false;
        this._prev = new Map();
        this._prevAt = 0;
        this.state = {sessions: [], jobs: []};
    }

    start() {
        if (this._timer) return;
        this._prev.clear();
        GLib.mkdir_with_parents(this._jobsDir, 0o755);
        try {
            this._monitor = Gio.File.new_for_path(this._jobsDir).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._monitor.connect('changed', () => this._scheduleSample());
        } catch (e) {
            logError(e, 'agents monitor');
        }
        this._tick();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._interval, () => {
            this._tick();
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._timer) GLib.source_remove(this._timer);
        if (this._debounce) GLib.source_remove(this._debounce);
        this._timer = this._debounce = 0;
        this._monitor?.cancel();
        this._monitor = null;
    }

    _scheduleSample() {
        if (this._debounce) return;
        this._debounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
            this._debounce = 0;
            this._tick();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _tick() {
        if (this._busy) return;
        this._busy = true;
        try {
            await this.sample();
        } catch (e) {
            logError(e, 'agents');
        } finally {
            this._busy = false;
        }
    }

    async sample() {
        const now = this._now();
        const [found, jobs] = await Promise.all([
            scanClaude({procRoot: this._proc, uid: this._uid, clkTck: this._clk, names: loadConfig().processNames}),
            loadJobs(this._jobsDir, now),
        ]);
        const dt = (now - this._prevAt) / 1000;
        const next = new Map();
        const sessions = found.map(f => {
            next.set(f.pid, f.ticks);
            return {
                pid: f.pid, cwd: f.cwd, name: f.name, stopped: f.stopped, uptimeSec: f.uptimeSec, rssKb: f.rssKb,
                cpuPct: this._prev.has(f.pid) ? cpuPctFromTicks(this._prev.get(f.pid), f.ticks, dt, this._clk) : null,
            };
        });
        this._prev = next;
        this._prevAt = now;
        this.state = {sessions, jobs: sortJobs(jobs)};
        this.emit('changed', this.state);
    }
}
