// Minimal iCalendar (RFC 5545) reader: parses VEVENTs into plain "master" objects
// and expands recurrences (DAILY/WEEKLY/MONTHLY/YEARLY with INTERVAL, COUNT, UNTIL,
// BYDAY, BYMONTHDAY, EXDATE) inside a window. Pure JS, no GI imports, so it can be
// unit-tested with `gjs -m devtools/test-ics.js` and masters can be JSON-cached.

const DAY_MS = 86400e3;
const WD = {SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6};
const MAX_OCCURRENCES = 500;

function unfold(text) {
    const lines = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const out = [];
    for (const line of lines) {
        if ((line.startsWith(' ') || line.startsWith('\t')) && out.length)
            out[out.length - 1] += line.slice(1);
        else if (line.trim())
            out.push(line);
    }
    return out;
}

function unescapeText(v) {
    return v.replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

// "DTSTART;TZID=America/New_York;VALUE=DATE-TIME:value" -> {name, params, value}
function splitProp(line) {
    const colon = line.indexOf(':');
    if (colon < 0) return null;
    const head = line.slice(0, colon).split(';');
    const params = {};
    for (const p of head.slice(1)) {
        const eq = p.indexOf('=');
        if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
    }
    return {name: head[0].toUpperCase(), params, value: line.slice(colon + 1)};
}

function parseRRule(v) {
    const r = {};
    for (const part of v.split(';')) {
        const eq = part.indexOf('=');
        if (eq > 0) r[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
    }
    return r;
}

// Wall-clock components + how to turn them into an instant. Recurrences step in
// wall-clock terms so a 09:00 weekly meeting stays 09:00 across DST changes.
function parseWhen({params, value}) {
    const isDate = params.VALUE === 'DATE' || /^\d{8}$/.test(value);
    const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/);
    if (!m) return null;
    const wall = {y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0)};
    const mode = isDate ? 'date' : (m[7] ? 'utc' : (params.TZID ? 'tz' : 'local'));
    return {wall, mode, tz: params.TZID ?? null, allDay: isDate};
}

function tzOffsetMs(tz, utcMs) {
    const parts = new Intl.DateTimeFormat('en-US', {timeZone: tz, hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'})
        .formatToParts(new Date(utcMs));
    const p = {};
    for (const part of parts) p[part.type] = part.value;
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(utcMs / 1000) * 1000;
}

function wallToMs(when, wall = when.wall) {
    const {y, mo, d, h, mi, s} = wall;
    if (when.mode === 'utc') return Date.UTC(y, mo - 1, d, h, mi, s);
    if (when.mode === 'local' || when.mode === 'date')
        return new Date(y, mo - 1, d, h, mi, s).getTime();
    if (when.mode === 'tz') {
        try {
            const guess = Date.UTC(y, mo - 1, d, h, mi, s);
            return guess - tzOffsetMs(when.tz, guess - tzOffsetMs(when.tz, guess));
        } catch {
            return new Date(y, mo - 1, d, h, mi, s).getTime();
        }
    }
    return NaN;
}

/** Parse an ICS feed into master events (JSON-serialisable). */
export function parseICS(text, source = '') {
    const masters = [];
    let cur = null;
    for (const line of unfold(text)) {
        if (line === 'BEGIN:VEVENT') {
            cur = {uid: '', summary: '', description: '', location: '', locationName: '', start: null, end: null,
                durationMs: 0, allDay: false, rrule: null, exdates: [], source};
            continue;
        }
        if (line === 'END:VEVENT') {
            if (cur?.start) {
                const startMs = wallToMs(cur.start);
                cur.startMs = startMs;
                if (cur.end) cur.durationMs = Math.max(wallToMs(cur.end) - startMs, 0);
                else if (!cur.durationMs) cur.durationMs = cur.allDay ? DAY_MS : 0;
                masters.push(cur);
            }
            cur = null;
            continue;
        }
        if (!cur) continue;
        const prop = splitProp(line);
        if (!prop) continue;
        const {name, value} = prop;
        if (name === 'UID') cur.uid = value.trim();
        else if (name === 'SUMMARY') cur.summary = unescapeText(value);
        else if (name === 'DESCRIPTION') cur.description = unescapeText(value);
        else if (name === 'LOCATION') cur.locationName = unescapeText(value);
        else if (name === 'DTSTART') {
            cur.start = parseWhen(prop);
            cur.allDay = cur.start?.allDay ?? false;
        } else if (name === 'DTEND') cur.end = parseWhen(prop);
        else if (name === 'DURATION') cur.durationMs = parseDuration(value);
        else if (name === 'RRULE') cur.rrule = parseRRule(value);
        else if (name === 'EXDATE') {
            for (const v of value.split(',').map(s => s.trim()).filter(Boolean)) {
                const w = parseWhen({...prop, value: v});
                if (w) cur.exdates.push(wallToMs(w));
            }
        }
    }
    return masters;
}

function parseDuration(v) {
    const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (((+(m[2] || 0)) * 7 + (+(m[3] || 0))) * DAY_MS + ((+(m[4] || 0)) * 3600 + (+(m[5] || 0)) * 60 + (+(m[6] || 0))) * 1000);
}

// --- recurrence expansion -------------------------------------------------

const dim = (y, mo) => new Date(y, mo, 0).getDate();          // mo is 1-based
const weekdayOf = (y, mo, d) => new Date(y, mo - 1, d).getDay();
function shiftDate(y, mo, d, days) {
    const t = new Date(y, mo - 1, d + days);
    return {y: t.getFullYear(), mo: t.getMonth() + 1, d: t.getDate()};
}
function shiftMonth(y, mo, months) {
    const t = new Date(y, mo - 1 + months, 1);
    return {y: t.getFullYear(), mo: t.getMonth() + 1};
}

function parseByDay(v) {
    const out = [];
    const re = /([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)/g;
    let m;
    while ((m = re.exec(v))) out.push({ord: m[1] ? +m[1] : null, wd: WD[m[2]]});
    return out;
}

// Days of one month matched by BYDAY/BYMONTHDAY (or the start day when neither given).
function monthDays(y, mo, rule, startDay) {
    const days = new Set();
    const last = dim(y, mo);
    if (rule?.BYMONTHDAY) {
        for (const part of rule.BYMONTHDAY.split(',').map(Number).filter(Number.isFinite)) {
            const d = part > 0 ? part : last + part + 1;
            if (d >= 1 && d <= last) days.add(d);
        }
    }
    if (rule?.BYDAY) {
        for (const {ord, wd} of parseByDay(rule.BYDAY)) {
            if (ord === null) {
                for (let d = 1; d <= last; d++) if (weekdayOf(y, mo, d) === wd) days.add(d);
            } else if (ord > 0) {
                const d = 1 + ((wd - weekdayOf(y, mo, 1) + 7) % 7) + (ord - 1) * 7;
                if (d <= last) days.add(d);
            } else {
                const d = last - ((weekdayOf(y, mo, last) - wd + 7) % 7) + (ord + 1) * 7;
                if (d >= 1) days.add(d);
            }
        }
    }
    if (!days.size && startDay <= last) days.add(startDay);
    return [...days].sort((a, b) => a - b);
}

// Yields wall-clock starts (with DTSTART's time of day) for a master, oldest first.
function* occurrences(master) {
    const {wall} = master.start;
    const rule = master.rrule;
    if (!rule?.FREQ) {
        yield wall;
        return;
    }
    const interval = Math.max(1, parseInt(rule.INTERVAL ?? '1', 10) || 1);
    const at = (y, mo, d) => ({y, mo, d, h: wall.h, mi: wall.mi, s: wall.s});
    const notBeforeStart = w => {
        const ms = wallToMs(master.start, w);
        return ms >= master.startMs;
    };
    if (rule.FREQ === 'DAILY') {
        for (let n = 0; n < 4000; n += interval) {
            const d = shiftDate(wall.y, wall.mo, wall.d, n);
            yield at(d.y, d.mo, d.d);
        }
    } else if (rule.FREQ === 'WEEKLY') {
        const wkst = WD[rule.WKST?.slice(0, 2) ?? 'MO'] ?? 1;
        const byday = rule.BYDAY ? parseByDay(rule.BYDAY).map(x => x.wd) : [weekdayOf(wall.y, wall.mo, wall.d)];
        const startOff = (weekdayOf(wall.y, wall.mo, wall.d) - wkst + 7) % 7;
        const week0 = shiftDate(wall.y, wall.mo, wall.d, -startOff);
        const offsets = [...new Set(byday.map(wd => (wd - wkst + 7) % 7))].sort((a, b) => a - b);
        for (let w = 0; w < 600; w += interval) {
            for (const off of offsets) {
                const d = shiftDate(week0.y, week0.mo, week0.d, w * 7 + off);
                const occ = at(d.y, d.mo, d.d);
                if (notBeforeStart(occ)) yield occ;
            }
        }
    } else if (rule.FREQ === 'MONTHLY') {
        for (let n = 0; ; n += interval) {
            const {y, mo} = shiftMonth(wall.y, wall.mo, n);
            for (const d of monthDays(y, mo, rule, wall.d)) {
                const occ = at(y, mo, d);
                if (notBeforeStart(occ)) yield occ;
            }
            if (y > wall.y + 20) return;
        }
    } else if (rule.FREQ === 'YEARLY') {
        const months = rule.BYMONTH ? rule.BYMONTH.split(',').map(Number).filter(x => x >= 1 && x <= 12) : [wall.mo];
        for (let y = wall.y; y <= wall.y + 20; y += interval)
            for (const mo of months)
                for (const d of monthDays(y, mo, rule, wall.d)) {
                    const occ = at(y, mo, d);
                    if (notBeforeStart(occ)) yield occ;
                }
    }
}

function untilMs(master) {
    const u = master.rrule?.UNTIL;
    if (!u) return Infinity;
    const w = parseWhen({params: u.length === 8 ? {VALUE: 'DATE'} : {}, value: u});
    if (!w) return Infinity;
    const ms = wallToMs({mode: master.start.mode, tz: master.start.tz, wall: w.wall}, w.wall);
    return w.allDay ? ms + DAY_MS - 1 : ms;
}

/** Expand masters into concrete events overlapping [winStartMs, winEndMs). */
export function expandEvents(masters, winStartMs, winEndMs) {
    const out = [];
    for (const master of masters ?? []) {
        if (!master.start || !Number.isFinite(master.startMs)) continue;
        const ex = new Set(master.exdates ?? []);
        const until = untilMs(master);
        const count = master.rrule?.COUNT ? parseInt(master.rrule.COUNT, 10) : Infinity;
        let seen = 0;
        for (const wall of occurrences(master)) {
            const ms = wallToMs(master.start, wall);
            if (!Number.isFinite(ms)) break;
            if (ms > until || seen >= count || seen >= MAX_OCCURRENCES) break;
            seen++;
            const end = ms + (master.durationMs || 0);
            if (end <= winStartMs) continue;
            if (ms >= winEndMs) break;
            if (ex.has(ms)) continue;
            out.push({
                uid: master.uid, summary: master.summary || 'Untitled', description: master.description || '',
                location: master.locationName || master.location || '',
                date: new Date(ms), end: new Date(end), allDay: !!master.allDay, source: master.source || '',
            });
        }
    }
    out.sort((a, b) => a.date - b.date);
    return out;
}
