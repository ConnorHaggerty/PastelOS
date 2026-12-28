// Agent safeguard watchdog. Runs in the shell while enabled in ~/.config/pastel-os/agents.json,
// so limits apply even when no UI is open. Each (pid, rule) trips once; actions are
// notify, pause (SIGSTOP — resume from Pastel Settings → Agents) or stop (SIGTERM).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {scanClaude, cpuPctFromTicks} from '../lib/procscan.js';
import {CONFIG_PATH, EVENTS_PATH, loadConfig, evaluate} from '../lib/agentConfig.js';
import {shortPath} from '../lib/format.js';

const INTERVAL_MS = 5000;

export class AgentGuard {
    constructor({uid}) {
        this._uid = uid;
        this._timer = 0;
        this._busy = false;
        this._prev = new Map();      // pid -> ticks
        this._hot = new Map();       // pid -> seconds above cpu limit
        this._tripped = new Set();   // `${pid}:${rule}`
        this._prevAt = 0;
        this._cfg = loadConfig();
        try {
            this._monitor = Gio.File.new_for_path(CONFIG_PATH).monitor_file(Gio.FileMonitorFlags.NONE, null);
            this._monitor.connect('changed', () => this._reload());
        } catch (e) {
            logError(e, 'agent guard monitor');
        }
        this._sync();
    }

    _reload() {
        this._cfg = loadConfig();
        this._tripped.clear();  // new limits: re-check everything once
        this._sync();
    }

    _sync() {
        const want = this._cfg.guard.enabled;
        if (want && !this._timer) {
            this._prev.clear();
            this._hot.clear();
            this._timer = GLib.timeout_add(GLib.PRIORITY_LOW, INTERVAL_MS, () => {
                this._tick();
                return GLib.SOURCE_CONTINUE;
            });
            this._tick();
        } else if (!want && this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }
    }

    async _tick() {
        if (this._busy) return;
        this._busy = true;
        try {
            await this._sample();
        } catch (e) {
            logError(e, 'agent guard');
        } finally {
            this._busy = false;
        }
    }

    async _sample() {
        const {guard, processNames} = this._cfg;
        const now = Date.now();
        const found = await scanClaude({uid: this._uid, names: processNames});
        const dt = this._prevAt ? (now - this._prevAt) / 1000 : 0;
        const ticks = new Map();
        const hot = new Map();
        const sessions = found.map(f => {
            ticks.set(f.pid, f.ticks);
            const cpuPct = this._prev.has(f.pid) ? cpuPctFromTicks(this._prev.get(f.pid), f.ticks, dt, 100) : null;
            const h = cpuPct !== null && guard.maxCpuPct > 0 && cpuPct > guard.maxCpuPct ? (this._hot.get(f.pid) ?? 0) + dt : 0;
            hot.set(f.pid, h);
            return {...f, cpuPct, hotSec: h};
        }).sort((a, b) => b.uptimeSec - a.uptimeSec);
        this._prev = ticks;
        this._hot = hot;
        this._prevAt = now;
        // forget trips for processes that are gone
        for (const key of [...this._tripped])
            if (!ticks.has(Number(key.split(':')[0]))) this._tripped.delete(key);

        const byPid = new Map(sessions.map(s => [s.pid, s]));
        for (const v of evaluate(sessions, guard)) {
            const key = `${v.pid}:${v.rule}`;
            if (this._tripped.has(key)) continue;
            this._tripped.add(key);
            this._act(byPid.get(v.pid), v, guard.action);
        }
    }

    _act(s, v, action) {
        const where = shortPath(s.cwd, GLib.get_home_dir()) || `pid ${s.pid}`;
        if (action === 'pause') this._signal(s.pid, 'STOP');
        else if (action === 'stop') this._signal(s.pid, 'TERM');
        const verb = {notify: 'needs a look', pause: 'was paused', stop: 'was stopped'}[action];
        Main.notify(`Agent safeguard: ${s.name} ${verb}`,
            `${where} — ${v.detail}.${action === 'pause' ? ' Resume it in Pastel Settings → Agents.' : ''}`);
        this._log({t: new Date().toISOString(), pid: s.pid, name: s.name, cwd: s.cwd, rule: v.rule, detail: v.detail, action});
    }

    _signal(pid, sig) {
        try {
            Gio.Subprocess.new(['kill', `-${sig}`, String(pid)], Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            logError(e, 'agent guard signal');
        }
    }

    _log(ev) {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(EVENTS_PATH), 0o755);
            const f = Gio.File.new_for_path(EVENTS_PATH);
            const s = f.append_to(Gio.FileCreateFlags.NONE, null);
            s.write_all(new TextEncoder().encode(`${JSON.stringify(ev)}\n`), null);
            s.close(null);
        } catch (e) {
            logError(e, 'agent guard log');
        }
    }

    destroy() {
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        this._monitor?.cancel();
        this._monitor = null;
    }
}
