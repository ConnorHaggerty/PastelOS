import {listDir, readTextOr} from './fs.js';

export const STALE_MS = 10 * 60_000;
const STATUSES = ['queued', 'running', 'done', 'failed'];
const ORDER = {running: 0, queued: 1, failed: 2, done: 3};

export const isJobFile = name => name.endsWith('.json') && !name.startsWith('.');

function toMs(updated) {
    if (typeof updated === 'number' && Number.isFinite(updated))
        return updated > 1e11 ? updated : updated * 1000;
    if (typeof updated === 'string') {
        const ms = Date.parse(updated);
        return Number.isNaN(ms) ? null : ms;
    }
    return null;
}

export function parseJob(text) {
    let raw;
    try {
        raw = JSON.parse(text);
    } catch {
        return null;
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (typeof raw.id !== 'string' || !raw.id) return null;
    if (!STATUSES.includes(raw.status)) return null;
    const updatedMs = toMs(raw.updated);
    if (updatedMs === null) return null;
    const job = {
        id: raw.id,
        title: typeof raw.title === 'string' ? raw.title : raw.id,
        agent: typeof raw.agent === 'string' ? raw.agent : '',
        status: raw.status,
        updatedMs,
    };
    if (typeof raw.progress === 'number' && Number.isFinite(raw.progress))
        job.progress = Math.max(0, Math.min(1, raw.progress));
    return job;
}

export const withStale = (job, nowMs) => ({
    ...job, stale: job.status === 'running' && nowMs - job.updatedMs > STALE_MS,
});

export const sortJobs = jobs => [...jobs].sort((a, b) =>
    ORDER[a.status] - ORDER[b.status] || b.updatedMs - a.updatedMs);

export async function loadJobs(dir, nowMs) {
    let names;
    try {
        names = (await listDir(dir)).filter(isJobFile);
    } catch {
        return [];
    }
    const jobs = [];
    for (const name of names) {
        const text = await readTextOr(`${dir}/${name}`);
        const job = text === null ? null : parseJob(text);
        if (job) jobs.push(withStale(job, nowMs));
    }
    return jobs;
}
