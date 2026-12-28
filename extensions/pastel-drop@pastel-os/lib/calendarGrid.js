const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function monthGrid(year, month, weekStart, today, locale = undefined) {
    const first = new Date(year, month, 1);
    const offset = (first.getDay() - weekStart + 7) % 7;
    const cells = [];
    for (let i = 0; i < 42; i++) {
        const d = new Date(year, month, 1 - offset + i);
        cells.push({
            y: d.getFullYear(), m: d.getMonth(), d: d.getDate(),
            inMonth: d.getMonth() === month && d.getFullYear() === year,
            isToday: sameDay(d, today),
        });
    }
    const weekdays = [];
    for (let i = 0; i < 7; i++) // 2023-01-01 is a Sunday
        weekdays.push(new Date(2023, 0, 1 + ((weekStart + i) % 7)).toLocaleDateString(locale, {weekday: 'narrow'}));
    return {title: first.toLocaleDateString(locale, {month: 'long', year: 'numeric'}), weekdays, cells};
}

export function shiftMonth(year, month, delta) {
    const d = new Date(year, month + delta, 1);
    return {year: d.getFullYear(), month: d.getMonth()};
}
