import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Emitter} from '../lib/emitter.js';

const FILE = () => GLib.build_filenamev([GLib.get_user_data_dir(), 'pastel-os', 'reminders.json']);

/**
 * "call mum in 20m", "standup at 9:30", "pay rent tomorrow 10am", "stretch in 1h".
 * Returns {text, due} with due in ms (or null).
 */
export function parseReminder(input, now = new Date()) {
    let text = input.trim();
    let due = null;
    let m = text.match(/\s+in\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|s|sec|secs|seconds?)$/i);
    if (m) {
        const n = parseFloat(m[1]);
        const u = m[2][0].toLowerCase();
        due = now.getTime() + n * (u === 'h' ? 3600e3 : u === 's' ? 1e3 : 60e3);
        text = text.slice(0, m.index);
    } else {
        m = text.match(/\s+(?:(today|tomorrow|tonight)\s*)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
        const hasClock = m && (m[3] || m[4] || /\bat\s+\d/i.test(m[0]) || m[1]);
        if (m && hasClock) {
            let h = parseInt(m[2]);
            const min = m[3] ? parseInt(m[3]) : 0;
            const ap = m[4]?.toLowerCase();
            if (ap === 'pm' && h < 12) h += 12;
            if (ap === 'am' && h === 12) h = 0;
            if (m[1]?.toLowerCase() === 'tonight' && h < 12) h += 12;
            if (h < 24 && min < 60) {
                const d = new Date(now);
                d.setHours(h, min, 0, 0);
                if (m[1]?.toLowerCase() === 'tomorrow') d.setDate(d.getDate() + 1);
                else if (d <= now) d.setDate(d.getDate() + 1);
                due = d.getTime();
                text = text.slice(0, m.index);
            }
        }
    }
    return {text: text.trim() || input.trim(), due};
}

export function formatDue(due, now = Date.now()) {
    if (!due) return '';
    const diff = due - now;
    if (diff < 0) return 'overdue';
    if (diff < 3600e3) return `in ${Math.max(1, Math.round(diff / 60e3))} min`;
    const d = new Date(due);
    const t = d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
    const today = new Date(now);
    if (d.toDateString() === today.toDateString()) return `today ${t}`;
    today.setDate(today.getDate() + 1);
    if (d.toDateString() === today.toDateString()) return `tomorrow ${t}`;
    return `${d.toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})} ${t}`;
}

export class RemindersService extends Emitter {
    constructor() {
        super();
        this.items = [];
        this._t = 0;
        this._load();
        this._check();
        this._syncTimer();
    }

    /** Looks at the clock only while a reminder still has to go off. */
    _syncTimer() {
        const want = this.pending.some(i => i.due && !i.fired);
        if (want && !this._t) {
            this._t = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
                this._check();
                return this._t ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
            });
        } else if (!want && this._t) {
            GLib.source_remove(this._t);
            this._t = 0;
        }
    }

    _load() {
        try {
            const [ok, bytes] = GLib.file_get_contents(FILE());
            if (ok) this.items = JSON.parse(new TextDecoder().decode(bytes)).filter(i => i && typeof i.text === 'string');
        } catch {
            this.items = [];
        }
    }

    _save() {
        const path = FILE();
        GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
        GLib.file_set_contents(path, JSON.stringify(this.items, null, 1));
        this._syncTimer();
        this.emit('changed');
    }

    get pending() {
        return this.items.filter(i => !i.done);
    }

    get nextDue() {
        return this.pending.filter(i => i.due).sort((a, b) => a.due - b.due)[0] ?? null;
    }

    add(input) {
        const {text, due} = parseReminder(input);
        if (!text) return null;
        const item = {id: `${Date.now()}-${Math.floor(Math.random() * 1e4)}`, text, due, done: false, fired: false, created: Date.now()};
        this.items.unshift(item);
        this._save();
        return item;
    }

    toggle(id) {
        const i = this.items.find(x => x.id === id);
        if (!i) return;
        i.done = !i.done;
        this._save();
    }

    remove(id) {
        this.items = this.items.filter(x => x.id !== id);
        this._save();
    }

    clearDone() {
        this.items = this.items.filter(x => !x.done);
        this._save();
    }

    _check() {
        const now = Date.now();
        let dirty = false;
        for (const i of this.items) {
            if (!i.done && i.due && !i.fired && i.due <= now) {
                i.fired = true;
                dirty = true;
                Main.notify('Reminder', i.text);
                try {
                    global.display.get_sound_player().play_from_theme('message-new-instant', 'Reminder', null);
                } catch {}
            }
        }
        if (dirty) this._save();
        else this.emit('tick');
    }

    destroy() {
        if (this._t) GLib.source_remove(this._t);
        this._t = 0;
    }
}
