const clamp = v => Math.max(0, Math.min(100, v));

export function parseCpuStat(text) {
    const line = text.split('\n').find(l => l.startsWith('cpu '));
    if (!line) return null;
    const f = line.trim().split(/\s+/).slice(1).map(Number);
    if (f.length < 4 || f.some(Number.isNaN)) return null;
    // user nice system idle iowait irq softirq steal (guest columns are already inside user)
    const total = f.slice(0, 8).reduce((a, b) => a + b, 0);
    const idle = f[3] + (f[4] ?? 0);
    return {total, idle};
}

export function cpuPercent(prev, cur) {
    if (!prev || !cur) return null;
    const dt = cur.total - prev.total;
    if (dt <= 0) return null;
    return clamp(100 * (1 - (cur.idle - prev.idle) / dt));
}

export function parseMeminfo(text) {
    const kb = {};
    for (const line of text.split('\n')) {
        const m = line.match(/^(\w+):\s+(\d+)\s*kB/);
        if (m) kb[m[1]] = Number(m[2]);
    }
    if (!kb.MemTotal) return null;
    const availKb = kb.MemAvailable ?? kb.MemFree ?? 0;
    const usedKb = Math.max(0, kb.MemTotal - availKb);
    return {
        totalKb: kb.MemTotal, availKb, usedKb,
        usedPct: clamp(100 * usedKb / kb.MemTotal),
        swapTotalKb: kb.SwapTotal ?? 0,
        swapUsedKb: Math.max(0, (kb.SwapTotal ?? 0) - (kb.SwapFree ?? 0)),
    };
}
