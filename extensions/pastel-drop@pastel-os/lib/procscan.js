import GLib from 'gi://GLib';
import {readText} from './fs.js';

const PAGE_KB = 4;
const decoder = new TextDecoder();

/** Pids whose command name is in `names`. Reading /proc never waits on a disk, and doing it directly
 * is over ten times cheaper than one async round trip per process. */
function findPids(root, names) {
    const out = [];
    const dir = GLib.Dir.open(root, 0);
    for (let n = dir.read_name(); n; n = dir.read_name()) {
        if (!/^\d+$/.test(n)) continue;
        try {
            const comm = decoder.decode(GLib.file_get_contents(`${root}/${n}/comm`)[1]).trim();
            if (names.includes(comm)) out.push([n, comm]);
        } catch {}    // the process exited meanwhile
    }
    dir.close();
    return out;
}

export function parseStat(text) {
    // The command name may contain spaces and parentheses; fields start after the LAST ')'.
    const end = text.lastIndexOf(')');
    if (end < 0) return null;
    const f = text.slice(end + 1).trim().split(/\s+/);
    if (f.length < 22) return null;
    // After ')': f[0]=state(3) ... f[11]=utime(14) f[12]=stime(15) f[19]=starttime(22) f[21]=rss(24)
    const [utime, stime, starttime, rssPages] = [f[11], f[12], f[19], f[21]].map(Number);
    if ([utime, stime, starttime, rssPages].some(Number.isNaN)) return null;
    return {state: f[0], utime, stime, starttime, rssPages};
}

async function scanOne(root, pid, comm, uid, clkTck, uptime) {
    const status = await readText(`${root}/${pid}/status`);
    const m = status.match(/^Uid:\s+(\d+)/m);
    if (!m || Number(m[1]) !== uid) return null;
    const st = parseStat(await readText(`${root}/${pid}/stat`));
    if (!st) return null;
    let cwd = '';
    try {
        cwd = GLib.file_read_link(`${root}/${pid}/cwd`);
    } catch {
        cwd = '';
    }
    return {
        pid: Number(pid), cwd, name: comm, stopped: st.state === 'T' || st.state === 't',
        uptimeSec: Math.max(0, Math.round(uptime - st.starttime / clkTck)),
        rssKb: st.rssPages * PAGE_KB,
        ticks: st.utime + st.stime,
    };
}

export async function scanClaude({procRoot = '/proc', uid, clkTck = 100, names = ['claude']}) {
    let pids;
    let uptime;
    try {
        pids = findPids(procRoot, names);
        uptime = Number.parseFloat((await readText(`${procRoot}/uptime`)).split(' ')[0]);
    } catch {
        return [];
    }
    if (!Number.isFinite(uptime)) return [];
    const rows = [];
    for (const [pid, comm] of pids) {
        try {
            const row = await scanOne(procRoot, pid, comm, uid, clkTck, uptime);
            if (row) rows.push(row);
        } catch {
            // the process exited between listing and reading: skip it
        }
    }
    return rows.sort((a, b) => a.pid - b.pid);
}

export function cpuPctFromTicks(prevTicks, ticks, dtSec, clkTck) {
    if (prevTicks === null || prevTicks === undefined || dtSec <= 0 || ticks < prevTicks) return null;
    return Math.max(0, 100 * ((ticks - prevTicks) / clkTck) / dtSec);
}
