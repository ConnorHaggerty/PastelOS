import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {monthGrid, shiftMonth} from '../lib/calendarGrid.js';
import {Page, label, vbox, hbox, spacer, iconButton} from './ui.js';
import {staggerIn} from '../lib/motion.js';

const EVENT_COLORS = ['peach', 'sky', 'rose', 'mint', 'lavender', 'lemon'];

export class CalendarPage extends Page {
    constructor(ctx) {
        super('calendar', 'Calendar', 'x-office-calendar-symbolic');
        this._ctx = ctx;
        const now = new Date();
        this._y = now.getFullYear();
        this._m = now.getMonth();
        this._sel = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        const cols = hbox('', {style: 'spacing: 14px;', x_expand: true});
        this.actor.add_child(cols);

        // left: big clock + day agenda
        const left = vbox('pd-card', {x_expand: true});
        this._time = label('', 'pd-big');
        this._date = label('', 'pd-sub');
        left.add_child(this._time);
        left.add_child(this._date);
        left.add_child(new St.Widget({style_class: 'pd-sep', style: 'margin: 6px 0;'}));
        this._agendaTitle = label('TODAY', 'pd-label');
        left.add_child(this._agendaTitle);
        this._agenda = vbox('', {style: 'spacing: 6px;'});
        left.add_child(this._agenda);
        cols.add_child(left);

        // right: month grid
        const right = vbox('pd-card');
        const nav = hbox('pd-cal-nav');
        this._title = label('', 'pd-title');
        nav.add_child(this._title);
        nav.add_child(spacer());
        nav.add_child(iconButton('go-previous-symbolic', () => this._shift(-1)));
        nav.add_child(iconButton('go-home-symbolic', () => this._today()));
        nav.add_child(iconButton('go-next-symbolic', () => this._shift(1)));
        right.add_child(nav);
        this._grid = new St.Widget({layout_manager: new Clutter.GridLayout({column_homogeneous: true, row_spacing: 2, column_spacing: 2})});
        right.add_child(this._grid);
        cols.add_child(right);

        this._events = ctx.stockDateMenu?._eventSource ?? null;
        const onExternalChanged = () => {
            if (this._visible) {
                this._buildGrid(false);
                this._buildAgenda();
            } else {
                this._dirty = true;
            }
        };
        if (this._events)
            this._evId = this._events.connect('changed', onExternalChanged);
        // ICS/Google sync feeds in alongside the stock (GOA/Evolution) source
        this._sync = ctx.calendarSync ?? null;
        if (this._sync)
            this._syncId = this._sync.connect('changed', onExternalChanged);
        this._buildGrid(false);
        this._buildAgenda();
        this._tickClock();
    }

    _tickClock() {
        const now = GLib.DateTime.new_now_local();
        const fmt = this._ctx.clockFormat() === '12h' ? '%l:%M' : '%H:%M';
        this._time.text = now.format(fmt).trim();
        this._date.text = now.format('%A, %B %-d');
    }

    _shift(d) {
        ({year: this._y, month: this._m} = shiftMonth(this._y, this._m, d));
        this._requestRange();
        this._buildGrid(true, d);
    }

    _today() {
        const n = new Date();
        this._y = n.getFullYear();
        this._m = n.getMonth();
        this._sel = new Date(n.getFullYear(), n.getMonth(), n.getDate());
        this._requestRange();
        this._buildGrid(true, 0);
        this._buildAgenda();
    }

    _requestRange() {
        if (!this._events) return;
        try {
            this._events.requestRange(new Date(this._y, this._m - 1, 20), new Date(this._y, this._m + 1, 14));
        } catch {}
    }

    _eventsFor(day) {
        const end = new Date(day);
        end.setDate(end.getDate() + 1);
        let stock = [];
        if (this._events) {
            try {
                stock = this._events.getEvents(day, end) ?? [];
            } catch {
                stock = [];
            }
        }
        const synced = this._sync?.getEvents(day, end) ?? [];
        if (!synced.length) return stock;
        if (!stock.length) return synced;
        // A Google calendar can arrive via both GOA (stock) and an ICS URL: keep one copy.
        const seen = new Set(stock.map(e => `${e.summary}@${new Date(e.date).getTime()}`));
        return [...stock, ...synced.filter(e => !seen.has(`${e.summary}@${e.date.getTime()}`))]
            .sort((a, b) => new Date(a.date) - new Date(b.date));
    }

    _buildGrid(animate, dir = 0) {
        const lm = this._grid.layout_manager;
        this._grid.destroy_all_children();
        const weekStart = 0;
        const g = monthGrid(this._y, this._m, weekStart, new Date());
        this._title.text = g.title;
        g.weekdays.forEach((w, i) => lm.attach(label(w, 'pd-weekday', {x_align: Clutter.ActorAlign.CENTER}), i, 0, 1, 1));
        const cells = [];
        g.cells.forEach((c, i) => {
            const date = new Date(c.y, c.m, c.d);
            let cls = 'pd-day';
            if (!c.inMonth) cls += ' pd-day-out';
            if (c.isToday) cls += ' pd-day-today';
            else if (date.getTime() === this._sel.getTime()) cls += ' pd-day-sel';
            if (this._eventsFor(date).length) cls += ' pd-day-event';
            const b = new St.Button({label: String(c.d), style_class: cls, can_focus: true});
            b.connect('clicked', () => {
                this._sel = date;
                if (!c.inMonth) this._shift(c.m < this._m || (c.m === 11 && this._m === 0) ? -1 : 1);
                else this._buildGrid(false);
                this._buildAgenda();
            });
            lm.attach(b, i % 7, 1 + Math.floor(i / 7), 1, 1);
            cells.push(b);
        });
        if (animate) {
            this._grid.translation_x = dir * 24;
            this._grid.opacity = 0;
            this._grid.ease({translation_x: 0, opacity: 255, duration: 380, mode: Clutter.AnimationMode.EASE_OUT_EXPO});
        }
    }

    _buildAgenda() {
        this._agenda.destroy_all_children();
        const today = new Date();
        const isToday = this._sel.toDateString() === today.toDateString();
        this._agendaTitle.text = isToday ? 'TODAY' : this._sel.toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}).toUpperCase();
        const evs = this._eventsFor(this._sel);
        const rows = [];
        if (!this._events && !this._sync) {
            rows.push(label('Calendar events come from GNOME Online Accounts / Evolution.', 'pd-muted', {x_expand: true}));
        } else if (!evs.length) {
            rows.push(label('Nothing scheduled. Enjoy the quiet.', 'pd-muted'));
        }
        evs.slice(0, 5).forEach((e, i) => {
            const row = hbox('pd-event');
            row.add_child(new St.Widget({style_class: `pd-event-bar pd-fill-${EVENT_COLORS[i % EVENT_COLORS.length]}`, y_expand: true}));
            const col = vbox('', {x_expand: true});
            col.add_child(label(e.summary || 'Untitled', 'pd-text'));
            const allDay = e.allDay ?? (e.date && e.end && (e.end - e.date) >= 86400e3);
            const t = (allDay ? 'All day' : `${e.date.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})} – ${e.end.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}`)
                + (e.location ? ` · ${e.location}` : '');
            col.add_child(label(t, 'pd-muted'));
            row.add_child(col);
            rows.push(row);
        });
        // pending reminders for that day ride along with events
        const dayRem = this._ctx.reminders.pending.filter(r => r.due && new Date(r.due).toDateString() === this._sel.toDateString());
        for (const r of dayRem.slice(0, 3)) {
            const row = hbox('pd-event');
            row.add_child(new St.Widget({style_class: 'pd-event-bar pd-fill-lavender', y_expand: true}));
            const col = vbox('', {x_expand: true});
            col.add_child(label(r.text, 'pd-text'));
            col.add_child(label(`Reminder · ${new Date(r.due).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}`, 'pd-muted'));
            row.add_child(col);
            rows.push(row);
        }
        rows.forEach(r => this._agenda.add_child(r));
        staggerIn(rows, {step: 28, distance: 6});
        this._ctx.relayout?.();
    }

    onShow() {
        super.onShow();
        if (this._dirty) {
            this._dirty = false;
            this._buildGrid(false);
            this._buildAgenda();
        }
        this._tickClock();
        this._clockT = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
            this._tickClock();
            return GLib.SOURCE_CONTINUE;
        });
        this._requestRange();
    }

    onHide() {
        super.onHide();
        if (this._clockT) GLib.source_remove(this._clockT);
        this._clockT = 0;
    }

    destroy() {
        this.onHide();
        if (this._evId) this._events.disconnect(this._evId);
        if (this._syncId) this._sync?.disconnect(this._syncId);
        super.destroy();
    }
}
