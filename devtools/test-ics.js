// Unit checks for the ICS parser/expansion in pastel-drop/lib/ics.js — run: gjs devtools/test-ics.js
import {parseICS, expandEvents} from '../extensions/pastel-drop@pastel-os/lib/ics.js';

let failures = 0;
function check(name, cond) {
    if (!cond) {
        failures++;
        print(`FAIL ${name}`);
    } else print(`ok   ${name}`);
}

const ICS = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:single@google',
    'DTSTART:20261215T090000Z',
    'DTEND:20261215T100000Z',
    'SUMMARY:Standup\\, planning',
    'LOCATION:Room 4',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:weekly@google',
    'DTSTART;VALUE=DATE:20261207',
    'DTEND;VALUE=DATE:20261208',
    'SUMMARY:Weekly report',
    'RRULE:FREQ=WEEKLY;COUNT=4',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:daily@google',
    'DTSTART:20261210T180000',
    'DTEND:20261210T183000',
    'SUMMARY:Gym',
    'RRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261220T000000Z',
    'EXDATE:20261214T180000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:tz@google',
    'DTSTART;TZID=America/New_York:20261215T090000',
    'DTEND;TZID=America/New_York:20261215T100000',
    'SUMMARY:Floating NY',
    'END:VEVENT',
    'END:VCALENDAR',
].join('\r\n');

const masters = parseICS(ICS, 'test');
check('parses 4 masters', masters.length === 4);
check('unescapes summary', masters[0].summary === 'Standup, planning');
check('all-day flag from DATE', masters[1].allDay === true);

const winStart = new Date(2026, 11, 1).getTime();
const winEnd = new Date(2027, 0, 15).getTime();
const evs = expandEvents(masters, winStart, winEnd);
const byUid = uid => evs.filter(e => e.uid === uid).sort((a, b) => a.date - b.date);

check('single expands once', byUid('single@google').length === 1);
check('single start is UTC 09:00', byUid('single@google')[0].date.getTime() === Date.UTC(2026, 11, 15, 9));
check('weekly COUNT=4 gives 4', byUid('weekly@google').length === 4);
check('weekly is all-day multi-dec', byUid('weekly@google').every(e => e.allDay));
const daily = byUid('daily@google');
check('daily every 2d until 12-20 (10,12,16,18)', daily.length === 4 && daily.map(e => e.date.getDate()).join() === '10,12,16,18');
check('EXDATE 12-14 excluded', !daily.some(e => e.date.getDate() === 14));
check('TZID NY 09:00 = 14:00 UTC (EST)', byUid('tz@google')[0].date.getTime() === Date.UTC(2026, 11, 15, 14));
check('window excludes outside events', expandEvents(masters, new Date(2026, 11, 16).getTime(), winEnd).every(e => e.date >= new Date(2026, 11, 16).getTime() - 86400e3));

// folded lines + monthly BYDAY (2nd Tuesday)
const ICS2 = 'BEGIN:VEVENT\r\nUID:m@x\r\nDTSTART:20261208T120000\r\nDTEND:20261208T130000\r\nSUMMARY:Long title that\r\n  folds over\r\nRRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=3\r\nEND:VEVENT\r\n';
const m2 = parseICS(ICS2, 't2');
check('folded summary joined', m2[0].summary === 'Long title that folds over');
const ev2 = expandEvents(m2, winStart, new Date(2027, 5, 1).getTime());
check('monthly 2TU x3', ev2.length === 3 && ev2[1].date.getMonth() === 0 && ev2[1].date.getDate() === 12);

if (failures)
    throw new Error(`${failures} ICS check(s) failed`);
print('ICS PASS');
