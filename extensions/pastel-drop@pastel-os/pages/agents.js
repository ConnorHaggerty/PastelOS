import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Page, label, vbox, hbox, spacer, bar} from './ui.js';
import {formatUptime, formatKb, shortPath} from '../lib/format.js';
import {staggerIn} from '../lib/motion.js';

const STATUS = {running: 'mint', queued: 'lavender', failed: 'coral', done: 'sky', succeeded: 'sky', blocked: 'peach', paused: 'lemon'};

export class AgentsPage extends Page {
    constructor(ctx) {
        super('agents', 'Agents', 'system-run-symbolic');
        this._ctx = ctx;
        this._svc = ctx.agents;

        const tiles = hbox('', {style: 'spacing: 10px;'});
        const tile = (color, name) => {
            const t = vbox(`pd-tile-${color}`, {x_expand: true});
            t.add_child(label(name, 'pd-label'));
            const v = label('0', 'pd-value');
            t.add_child(v);
            tiles.add_child(t);
            return v;
        };
        this._nSessions = tile('mint', 'LIVE SESSIONS');
        this._nRunning = tile('sky', 'JOBS RUNNING');
        this._nQueued = tile('lavender', 'QUEUED');
        this._nFailed = tile('coral', 'FAILED');
        this.actor.add_child(tiles);

        const cols = hbox('', {style: 'spacing: 14px;', x_expand: true});
        const s = vbox('pd-card', {x_expand: true});
        s.add_child(label('AGENT SESSIONS', 'pd-label'));
        this._sessions = vbox('', {style: 'spacing: 2px;'});
        s.add_child(this._sessions);
        cols.add_child(s);
        const j = vbox('pd-card', {x_expand: true});
        j.add_child(label('JOBS FEED', 'pd-label'));
        this._jobs = vbox('', {style: 'spacing: 6px;'});
        j.add_child(this._jobs);
        cols.add_child(j);
        this.actor.add_child(cols);

        const hint = label(`Any tool can report progress by writing JSON to ${shortPath(ctx.jobsDir, GLib.get_home_dir())}/<id>.json`, 'pd-muted');
        this.actor.add_child(hint);
        this._id = this._svc.connect('changed', st => {
            if (this._visible) this._build(st);
            else this._dirty = true;
        });
        this._build(this._svc.state);
    }

    _build(st, animate = false) {
        const home = GLib.get_home_dir();
        this._sessions.destroy_all_children();
        this._jobs.destroy_all_children();
        const rows = [];
        if (!st.sessions.length) this._sessions.add_child(label('No agent sessions running.', 'pd-muted'));
        for (const s of st.sessions.slice(0, 6)) {
            const row = hbox('pd-row');
            const dot = new St.Widget({style_class: `pd-pill-dot pd-dot-${s.stopped ? 'lemon' : 'mint'}`, y_align: Clutter.ActorAlign.CENTER});
            row.add_child(dot);
            const col = vbox('', {x_expand: true});
            col.add_child(label(shortPath(s.cwd, home).split('/').pop() || '~', 'pd-text', {style: 'font-weight: 700;'}));
            col.add_child(label(`${s.stopped ? 'PAUSED · ' : ''}${shortPath(s.cwd, home)} · up ${formatUptime(s.uptimeSec)}`, 'pd-muted'));
            row.add_child(col);
            const right = vbox('', {x_align: Clutter.ActorAlign.END});
            right.add_child(label(s.cpuPct == null ? '–' : `${s.cpuPct.toFixed(0)}%`, 'pd-text', {x_align: Clutter.ActorAlign.END}));
            right.add_child(label(formatKb(s.rssKb), 'pd-muted', {x_align: Clutter.ActorAlign.END}));
            row.add_child(right);
            this._sessions.add_child(row);
            rows.push(row);
        }
        if (!st.jobs.length) this._jobs.add_child(label('No jobs reported.', 'pd-muted'));
        for (const jb of st.jobs.slice(0, 6)) {
            const col = vbox('', {style: 'spacing: 4px;'});
            const top = hbox('', {style: 'spacing: 8px;'});
            top.add_child(label(jb.title ?? jb.id, 'pd-text', {x_expand: true}));
            const status = jb.stale ? 'stale' : (jb.status ?? 'queued');
            const color = jb.stale ? 'lemon' : (STATUS[status] ?? 'lavender');
            top.add_child(label(status.toUpperCase(), `pd-pill-chip pd-chip-${color}`));
            col.add_child(top);
            if (typeof jb.progress === 'number') {
                const b = bar(color);
                col.add_child(b);
                b.setFraction(jb.progress);
            }
            if (jb.agent) col.add_child(label(jb.agent, 'pd-muted'));
            this._jobs.add_child(col);
            rows.push(col);
        }
        const count = s => st.jobs.filter(j => !j.stale && j.status === s).length;
        this._nSessions.text = String(st.sessions.length);
        this._nRunning.text = String(count('running'));
        this._nQueued.text = String(count('queued'));
        this._nFailed.text = String(count('failed'));
        if (this._first) {
            staggerIn(rows);
            this._first = false;
        }
        this._ctx.relayout?.();
    }

    onShow() {
        super.onShow();
        this._first = true;
        this._svc.start();
    }

    onHide() {
        super.onHide();
        this._svc.stop();
    }

    destroy() {
        this._svc.stop();
        this._svc.disconnect(this._id);
        super.destroy();
    }
}
