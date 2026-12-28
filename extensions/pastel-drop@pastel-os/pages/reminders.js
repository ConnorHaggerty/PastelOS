import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {formatDue} from '../services/reminders.js';
import {Page, label, vbox, hbox, spacer, button, iconButton} from './ui.js';
import {staggerIn, springTo, SNAP} from '../lib/motion.js';

export class RemindersPage extends Page {
    constructor(ctx) {
        super('reminders', 'Reminders', 'checkbox-checked-symbolic');
        this._ctx = ctx;
        this._svc = ctx.reminders;

        const add = hbox('', {style: 'spacing: 8px;'});
        this._entry = new St.Entry({style_class: 'pd-entry', hint_text: 'Remind me to…  try "stretch in 20m" or "standup at 9:30"', x_expand: true, can_focus: true});
        this._entry.clutter_text.connect('activate', () => this._add());
        add.add_child(this._entry);
        add.add_child(button('Add', () => this._add(), {icon: 'list-add-symbolic'}));
        this.actor.add_child(add);

        const quick = hbox('', {style: 'spacing: 6px;'});
        quick.add_child(label('QUICK', 'pd-label', {style: 'margin-right: 4px;'}));
        for (const [txt, suffix] of [['+10 min', ' in 10m'], ['+30 min', ' in 30m'], ['+1 hour', ' in 1h'], ['Tonight 8pm', ' tonight 8pm'], ['Tomorrow 9am', ' tomorrow 9am']]) {
            quick.add_child(button(txt, () => {
                const t = this._entry.text.trim();
                if (!t) {
                    this._shake();
                    return;
                }
                this._entry.text = t + suffix;
                this._add();
            }, {style: 'pd-preset'}));
        }
        this.actor.add_child(quick);

        const cols = hbox('', {style: 'spacing: 14px;', x_expand: true});
        const listCard = vbox('pd-card', {x_expand: true});
        const head = hbox();
        this._count = label('', 'pd-label');
        head.add_child(this._count);
        head.add_child(spacer());
        head.add_child(button('Clear done', () => this._svc.clearDone(), {style: 'pd-preset'}));
        listCard.add_child(head);
        this._scroll = new St.ScrollView({style_class: 'pd-scroll', hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC, overlay_scrollbars: true});
        this._list = vbox('', {style: 'spacing: 2px;'});
        this._scroll.set_child(this._list);
        listCard.add_child(this._scroll);
        cols.add_child(listCard);

        const next = vbox('pd-tile-peach', {width: 200});
        next.add_child(label('UP NEXT', 'pd-label'));
        this._nextText = label('', 'pd-value', {x_expand: true});
        this._nextText.clutter_text.line_wrap = true;
        this._nextWhen = label('', 'pd-sub');
        next.add_child(this._nextText);
        next.add_child(this._nextWhen);
        cols.add_child(next);
        this.actor.add_child(cols);

        this._id = this._svc.connect('changed', () => this._requestBuild(true));
        this._tickId = this._svc.connect('tick', () => this._requestBuild(false));
        this._build(false);
    }

    _shake() {
        springTo(this._entry, {translation_x: 0}, {config: {stiffness: 900, damping: 12}});
        this._entry.translation_x = 14;
        springTo(this._entry, {translation_x: 0}, {config: {stiffness: 900, damping: 12}});
        this._entry.grab_key_focus();
    }

    _add() {
        if (!this._entry.text.trim()) {
            this._shake();
            return;
        }
        this._fresh = this._svc.add(this._entry.text)?.id;
        this._entry.text = '';
    }

    _build(animate) {
        const items = [...this._svc.items].sort((a, b) => (a.done - b.done) || ((a.due ?? 9e15) - (b.due ?? 9e15)));
        this._list.destroy_all_children();
        const pending = this._svc.pending.length;
        this._count.text = pending ? `${pending} OPEN` : 'ALL CLEAR';
        const rows = [];
        if (!items.length) {
            const e = label('No reminders yet. Type one above and press Enter.', 'pd-empty', {x_expand: true, x_align: Clutter.ActorAlign.CENTER});
            this._list.add_child(e);
        }
        for (const it of items.slice(0, 40)) {
            const row = new St.BoxLayout({style_class: 'pd-row', reactive: true, track_hover: true, x_expand: true});
            const check = new St.Button({style_class: `pd-check${it.done ? ' pd-check-on' : ''}`, y_align: Clutter.ActorAlign.CENTER, can_focus: true});
            if (it.done) check.set_child(new St.Icon({icon_name: 'object-select-symbolic', icon_size: 12, style: 'color: #1c1c21;'}));
            check.connect('clicked', () => this._svc.toggle(it.id));
            row.add_child(check);
            const col = vbox('', {x_expand: true});
            col.add_child(label(it.text, 'pd-text', {style: it.done ? 'text-decoration: line-through; opacity: 0.5;' : ''}));
            if (it.due) {
                const overdue = !it.done && it.due < Date.now();
                col.add_child(label(formatDue(it.due), overdue ? 'pd-muted pd-ink-coral' : 'pd-muted'));
            }
            row.add_child(col);
            const del = iconButton('window-close-symbolic', () => this._svc.remove(it.id));
            del.opacity = 0;
            row.connect('notify::hover', () => del.ease({opacity: row.hover ? 255 : 0, duration: 140}));
            row.add_child(del);
            this._list.add_child(row);
            if (it.id === this._fresh) rows.push(row);
        }
        if (animate && rows.length) staggerIn(rows, {distance: -8});
        this._fresh = null;
        const n = this._svc.nextDue;
        this._nextText.text = n ? n.text : 'Nothing timed';
        this._nextWhen.text = n ? formatDue(n.due) : 'Add "in 20m" or "at 3pm" to a reminder.';
        this._fit();
    }

    /** Caps the list at a comfortable height; beyond that it scrolls. */
    _fit() {
        if (!this._list.get_stage()) return;    // sized on the first onShow
        const [, nat] = this._list.get_preferred_height(500);
        this._scroll.height = Math.min(Math.max(nat, 40), 300);
        this._ctx.relayout?.();
    }

    _requestBuild(animate) {
        if (this._visible) this._build(animate);
        else this._dirty = true;
    }

    onShow() {
        super.onShow();
        if (this._dirty) {
            this._dirty = false;
            this._build(false);
        } else {
            this._fit();
        }
        this._entry.grab_key_focus();
    }

    onHide() {
        super.onHide();
    }

    destroy() {
        this._svc.disconnect(this._id);
        this._svc.disconnect(this._tickId);
        super.destroy();
    }
}
