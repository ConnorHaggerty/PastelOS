// Shared agent config written by Pastel Settings → Agents / Agent Safeguards.
// ~/.config/pastel-os/agents.json — every field optional; 0 means "no limit".
import GLib from 'gi://GLib';

export const CONFIG_PATH = GLib.build_filenamev([GLib.get_user_config_dir(), 'pastel-os', 'agents.json']);
export const EVENTS_PATH = GLib.build_filenamev([GLib.get_user_data_dir(), 'pastel-os', 'agent-guard.jsonl']);

export const DEFAULTS = Object.freeze({
    processNames: ['claude'],
    guard: {
        enabled: false,
        action: 'notify',       // notify | pause | stop
        maxMemoryMb: 4096,
        maxRuntimeMin: 0,
        maxCpuPct: 0,
        cpuSustainSec: 120,
        maxSessions: 0,
    },
});

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);

export function normalize(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const g = r.guard && typeof r.guard === 'object' ? r.guard : {};
    const D = DEFAULTS.guard;
    const names = Array.isArray(r.processNames)
        ? r.processNames.filter(n => typeof n === 'string' && n.trim()).map(n => n.trim().slice(0, 15))
        : [];
    return {
        processNames: names.length ? names : [...DEFAULTS.processNames],
        guard: {
            enabled: g.enabled === true,
            action: ['notify', 'pause', 'stop'].includes(g.action) ? g.action : D.action,
            maxMemoryMb: num(g.maxMemoryMb, D.maxMemoryMb),
            maxRuntimeMin: num(g.maxRuntimeMin, D.maxRuntimeMin),
            maxCpuPct: num(g.maxCpuPct, D.maxCpuPct),
            cpuSustainSec: Math.max(10, num(g.cpuSustainSec, D.cpuSustainSec)),
            maxSessions: num(g.maxSessions, D.maxSessions),
        },
    };
}

export function loadConfig(path = CONFIG_PATH) {
    try {
        const [, bytes] = GLib.file_get_contents(path);
        return normalize(JSON.parse(new TextDecoder().decode(bytes)));
    } catch {
        return normalize(null);
    }
}

/**
 * Pure rule check. sessions: [{pid, rssKb, uptimeSec, cpuPct, hotSec, stopped}] sorted oldest first.
 * Returns [{pid, rule, detail}] for every limit currently exceeded.
 */
export function evaluate(sessions, guard) {
    const out = [];
    for (const s of sessions) {
        if (s.stopped) continue;
        if (guard.maxMemoryMb > 0 && s.rssKb / 1024 > guard.maxMemoryMb)
            out.push({pid: s.pid, rule: 'memory', detail: `using ${Math.round(s.rssKb / 1024)} MB (limit ${guard.maxMemoryMb} MB)`});
        if (guard.maxRuntimeMin > 0 && s.uptimeSec / 60 > guard.maxRuntimeMin)
            out.push({pid: s.pid, rule: 'runtime', detail: `running ${Math.round(s.uptimeSec / 60)} min (limit ${guard.maxRuntimeMin} min)`});
        if (guard.maxCpuPct > 0 && s.hotSec >= guard.cpuSustainSec)
            out.push({pid: s.pid, rule: 'cpu', detail: `above ${guard.maxCpuPct}% CPU for ${Math.round(s.hotSec)} s`});
    }
    const live = sessions.filter(s => !s.stopped);
    if (guard.maxSessions > 0 && live.length > guard.maxSessions) {
        // the newest sessions are over the limit; the older ones keep running
        for (const s of live.slice(guard.maxSessions))
            out.push({pid: s.pid, rule: 'sessions', detail: `${live.length} agents running (limit ${guard.maxSessions})`});
    }
    return out;
}
