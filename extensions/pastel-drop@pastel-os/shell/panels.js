// The smaller drawers: session menu, OSD, notification sidebar and utilities
// (modules/{session,osd,sidebar,utilities}). Each has an actor; the shell measures and places it.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {icon, text, row, col, card, stack, iconButton, toggle, FillSlider} from './kit.js';
import {IdleInhibitor} from '../services/status.js';

const {CENTER, FILL} = Clutter.ActorAlign;
const PAD = 16, EDGE = 6;    // padding.large, less the border's thickness on the side that meets it

export class Session {
    constructor(ctx) {
        this._ctx = ctx;
        const sys = SystemActions.getDefault();
        this.actor = col(16, {style: `spacing: 16px; padding: ${PAD}px ${EDGE}px ${PAD}px ${PAD}px;`});
        const run = fn => () => {
            ctx.shell.closeAll();
            fn();
        };
        // GNOME's own dialogs confirm log out, power off and restart
        this.buttons = [
            ['logout', 'Log out', () => sys.activateLogout()],
            ['power_settings_new', 'Shut down', () => sys.activatePowerOff()],
            ['bedtime', 'Suspend', () => sys.activateSuspend()],
            ['cached', 'Restart', () => sys.activateRestart()],
        ].map(([name, label, fn]) => {
            const b = iconButton(name, run(fn), {size: 36, pad: 22, kind: 'session', width: 80, height: 80, radius: 20, label});
            const shape = () => {
                b.style = `border-radius: ${b.pressed ? 12 : b.has_key_focus() ? 28 : 20}px; padding: 22px;`;
            };
            b.connect('key-focus-in', shape);
            b.connect('key-focus-out', shape);
            b.connect('notify::pressed', shape);
            this.actor.add_child(b);
            return b;
        });
    }

    onOpen() {
        this.buttons[0].grab_key_focus();
    }

    onKey(sym) {
        const step = {[Clutter.KEY_Down]: 1, [Clutter.KEY_Tab]: 1, [Clutter.KEY_Up]: -1, [Clutter.KEY_ISO_Left_Tab]: -1}[sym];
        if (!step) return false;
        const i = this.buttons.findIndex(b => b.has_key_focus());
        this.buttons[(i + step + this.buttons.length) % this.buttons.length].grab_key_focus();
        return true;
    }

    destroy() {
        this.actor.destroy();
    }
}

export class Osd {
    constructor(ctx) {
        const s = this._s = ctx.status;
        this.actor = col(12, {style: `spacing: 12px; padding: ${PAD}px ${EDGE}px ${PAD}px ${PAD}px;`});
        this._vol = new FillSlider({iconName: s.volumeIcon, onMoved: v => s.setVolume(v)});
        this._bright = new FillSlider({iconName: 'brightness_7', onMoved: v => s.setBrightness(v)});
        this.actor.add_child(this._vol.actor);
        this.actor.add_child(this._bright.actor);
        const vol = () => {
            this._vol.setValue(s.muted ? 0 : s.volume);
            this._vol.setIcon(s.volumeIcon);
        };
        const bright = () => {
            const b = s.brightness;
            if (this._bright.actor.visible !== (b !== null)) {
                this._bright.actor.visible = b !== null;
                ctx.shell?.resized('osd');
            }
            if (b === null) return;
            this._bright.setValue(b);
            this._bright.setIcon(`brightness_${Math.round(b * 6) + 1}`);
        };
        this._ids = [s.connect('audio', vol), s.connect('brightness', bright)];
        vol();
        bright();
    }

    get dragging() {
        return this._vol.dragging || this._bright.dragging;
    }

    destroy() {
        this._ids.forEach(id => this._s.disconnect(id));
        this.actor.destroy();
    }
}

/** Notification dock. The stock message list is borrowed, so grouping, actions and replies all work. */
export class Sidebar {
    constructor(ctx) {
        this._ctx = ctx;
        this.actor = new St.Bin({x_align: FILL, y_align: FILL, style: `padding: ${EDGE}px ${EDGE}px 0 ${PAD}px;`});
        const box = col(12, {x_expand: true, y_expand: true, style_class: 'pdb-surfaceContainerLow pd-dock', style: 'border-radius: 16px; padding: 12px; spacing: 12px;'});
        this._title = text('Notifications', 'label-l', 'outline', {style: 'padding: 4px 4px 0 4px;'});
        box.add_child(this._title);
        this._slot = new St.Bin({x_expand: true, y_expand: true, x_align: FILL, y_align: FILL});
        this._empty = col(12, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true});
        this._empty.add_child(icon('notifications', 72, 'outlineVariant'));
        this._empty.add_child(text('All up to date!', 'headline-s', 'outlineVariant', {x_align: CENTER}));
        this._clear = iconButton('clear_all', () => this._list?._clearButton?.emit('clicked', 0) ?? this._dismissAll(),
            {size: 28, pad: 14, kind: 'filled', radius: 16, label: 'Clear all notifications'});
        this._clear.set({x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.END});
        box.add_child(stack({x_expand: true, y_expand: true}, this._slot, this._empty, this._clear));
        this.actor.set_child(box);

        // the only place that touches dateMenu._messageList; without it the dock just stays empty
        const list = ctx.stockDateMenu?._messageList;
        const parent = list?.get_parent?.();
        if (list && parent) {
            this._home = {parent, index: parent.get_children().indexOf(list), x: list.x_expand, y: list.y_expand};
            parent.remove_child(list);
            list.x_expand = list.y_expand = true;
            this._slot.set_child(list);
            this._list = list;
        }
        this._ids = ['source-added', 'source-removed', 'queue-changed'].map(sig => Main.messageTray.connect(sig, () => this._count()));
        this._count();
    }

    get count() {
        return Main.messageTray.getSources().reduce((n, s) => n + s.notifications.length, 0);
    }

    _count() {
        const n = this.count;
        this._title.text = n ? `${n} notification${n > 1 ? 's' : ''}` : 'Notifications';
        this._empty.visible = !n;
        this._slot.visible = !!n;
        this._clear.visible = !!n;
    }

    _dismissAll() {
        for (const s of Main.messageTray.getSources()) for (const n of [...s.notifications]) n.destroy();
    }

    onOpen() {
        this._count();
        // counts drift while a banner is still queued: keep it honest while visible
        this._t ??= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._count();
            return GLib.SOURCE_CONTINUE;
        });
    }

    onClose() {
        if (this._t) GLib.source_remove(this._t);
        this._t = null;
    }

    maybeCollapse(ev) {
        return this._list?.maybeCollapseMessageGroupForEvent?.(ev) ?? Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        this.onClose();
        this._ids.forEach(id => Main.messageTray.disconnect(id));
        if (this._list) {
            this._slot.set_child(null);
            this._list.x_expand = this._home.x;
            this._list.y_expand = this._home.y;
            this._home.parent.insert_child_at_index(this._list, Math.max(0, this._home.index));
        }
        this.actor.destroy();
    }
}

export class Utilities {
    constructor(ctx) {
        this._ctx = ctx;
        const s = ctx.status;
        this.actor = col(12, {width: 430, style: `spacing: 12px; padding: ${PAD}px ${EDGE}px ${EDGE}px ${PAD}px;`});

        // keep awake
        this.idle = new IdleInhibitor();
        const awake = row(12, {style_class: 'pdb-surfaceContainer', style: 'border-radius: 16px; padding: 16px; spacing: 12px;'});
        const cup = new St.Bin({style: 'border-radius: 999px;', width: 44, height: 44, y_align: CENTER});
        const cupIcon = icon('coffee', 26, 'onSecondaryContainer', {x_expand: true, y_expand: true});
        cup.set_child(cupIcon);
        awake.add_child(cup);
        const names = col(0, {x_expand: true, y_align: CENTER});
        names.add_child(text('Keep awake', 'body-m'));
        const sub = text('', 'body-s', 'onSurfaceVariant');
        names.add_child(sub);
        awake.add_child(names);
        const sw = toggle(v => this.idle.set(v));
        awake.add_child(sw);
        this.actor.add_child(awake);
        const syncIdle = () => {
            const on = this.idle.active;
            cup.style_class = on ? 'pdb-secondary' : 'pdb-secondaryContainer';
            cupIcon.setRole(on ? 'onSecondary' : 'onSecondaryContainer');
            sub.text = on ? `Preventing sleep since ${this.idle.since.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}` : 'Normal power management';
            sw.setChecked(on);
        };
        this.idle.connect('changed', syncIdle);
        syncIdle();

        // screen recorder: GNOME's own capture UI, opened in recording mode
        const rec = row(12, {style_class: 'pdb-surfaceContainer', style: 'border-radius: 16px; padding: 16px; spacing: 12px;'});
        const cam = new St.Bin({style_class: 'pdb-secondaryContainer', style: 'border-radius: 999px;', width: 44, height: 44, y_align: CENTER});
        cam.set_child(icon('screen_record', 26, 'onSecondaryContainer', {x_expand: true, y_expand: true}));
        rec.add_child(cam);
        const rn = col(0, {x_expand: true, y_align: CENTER});
        rn.add_child(text('Screen recorder', 'body-m'));
        rn.add_child(text('Pick an area, window or screen', 'body-s', 'onSurfaceVariant'));
        rec.add_child(rn);
        rec.add_child(iconButton('chevron_right', () => {
            ctx.shell.closeAll();
            Main.screenshotUI.open(1).catch(e => logError(e, 'pastel-drop: recorder'));    // UIMode.SCREENCAST
        }, {kind: 'tonal', label: 'Record the screen'}));
        this.actor.add_child(rec);

        // quick toggles
        const box = card('surfaceContainer', 16, 16, {style: 'border-radius: 16px; padding: 16px; spacing: 12px;'});
        box.add_child(text('Quick toggles', 'body-m'));
        const line = row(8, {x_expand: true});
        const notif = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        const color = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.color'});
        this._settings = [notif, color];
        const defs = [
            ['wifi', 'Wi-Fi', () => s.wifiOn, () => s.setWifi(!s.wifiOn), () => s.hasWifi],
            ['bluetooth', 'Bluetooth', () => s.bluetoothOn, () => s.setBluetooth(!s.bluetoothOn), () => s.hasBluetooth],
            ['mic', 'Microphone', () => !s.micMuted, () => s.toggleMic(), () => s.hasMic],
            ['settings', 'Settings', null, () => {
                ctx.shell.closeAll();
                ctx.launchSettings();
            }],
            ['nightlight', 'Night light', () => color.get_boolean('night-light-enabled'),
                () => color.set_boolean('night-light-enabled', !color.get_boolean('night-light-enabled'))],
            ['notifications_off', 'Do not disturb', () => !notif.get_boolean('show-banners'),
                () => notif.set_boolean('show-banners', !notif.get_boolean('show-banners'))],
        ];
        this._toggles = defs.map(([name, label, on, act, has]) => {
            const b = iconButton(name, () => {
                act();
                this._sync();
            }, {kind: 'toggle', size: 22, pad: 10, label});
            b.x_expand = true;
            b.x_align = FILL;
            line.add_child(b);
            return {b, on, has};
        });
        box.add_child(line);
        this.actor.add_child(box);
        this._ids = ['network', 'bluetooth', 'mic'].map(e => s.connect(e, () => this._sync()));
        this._gids = [notif.connect('changed::show-banners', () => this._sync()), color.connect('changed::night-light-enabled', () => this._sync())];
        this._sync();
    }

    _sync() {
        for (const {b, on, has} of this._toggles) {
            b.visible = has?.() ?? true;
            if (on?.()) b.add_style_pseudo_class('checked');
            else b.remove_style_pseudo_class('checked');
        }
    }

    onOpen() {
        this._sync();
    }

    destroy() {
        this._ids.forEach(id => this._ctx.status.disconnect(id));
        this._settings.forEach((g, i) => g.disconnect(this._gids[i]));
        this.idle.destroy();
        this.actor.destroy();
    }
}
