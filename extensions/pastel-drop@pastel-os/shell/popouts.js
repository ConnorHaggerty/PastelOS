// The panels that flow out of the bar when a bar item is hovered (modules/bar/popouts).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {icon, text, row, col, stack, iconButton, pillButton, switchRow, FillSlider, materialIcon} from './kit.js';
import {wifiIcon} from '../services/status.js';

const {CENTER, START} = Clutter.ActorAlign;
const PAD = 20;

const duration = s => {
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return [h ? `${h} hour${h > 1 ? 's' : ''}` : '', m ? `${m} min${m > 1 ? 's' : ''}` : ''].filter(Boolean).join(', ');
};
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export class Popouts {
    constructor(ctx) {
        this._ctx = ctx;
        this.name = null;
        this.actor = new St.Bin({x_align: START, y_align: START, style: `padding: ${PAD}px;`});
        const s = ctx.status;
        // rebuild the open popout when its data changes; never while it is hidden or being dragged
        this._ids = [['network', 'network'], ['bluetooth', 'bluetooth'], ['battery', 'battery'], ['devices', 'audio'], ['locks', 'lockstatus']]
            .map(([sig, name]) => s.connect(sig, () => {
                if (this.name === name) this._build();
            }));
        this._ids.push(s.connect('audio', () => this._slider?.setValue(s.volume)));
    }

    show(name) {
        if (name === this.name) return;
        this.name = name;
        this._build();
    }

    /** Dropped once the panel has slid away. */
    clear() {
        this.name = null;
        this._empty();
    }

    _empty() {
        this._slider = null;
        const c = this.actor.get_child();
        this.actor.set_child(null);
        if (c && c !== this._ctx.shell.bar.tray.overflow) c.destroy();
    }

    _build() {
        this._empty();
        const make = {
            network: () => this._network(), bluetooth: () => this._bluetooth(), battery: () => this._battery(), audio: () => this._audio(),
            activewindow: () => this._window(), lockstatus: () => this._locks(), tray: () => this._ctx.shell.bar.tray.overflow,
        }[this.name];
        const c = make?.();
        if (c) this.actor.set_child(c);
        this._ctx.shell.resized('popout');
    }

    _settings(panel) {
        return pillButton('settings', 'Open settings', () => {
            this._ctx.shell.closeAll();
            GLib.spawn_command_line_async(`gnome-control-center ${panel}`);
        });
    }

    _device(name, active, iconName, onClick, extra = []) {
        const r = row(10, {x_expand: true});
        r.add_child(icon(iconName, 20, active ? 'primary' : 'onSurfaceVariant'));
        extra.forEach(e => r.add_child(e));
        r.add_child(text(name, active ? 'body-mb' : 'body-m', active ? 'primary' : 'onSurface', {x_expand: true}));
        if (onClick) r.add_child(iconButton(active ? 'link_off' : 'link', onClick, {size: 18, pad: 5, kind: active ? 'filled' : 'text', label: active ? `Disconnect ${name}` : `Connect ${name}`}));
        return r;
    }

    _network() {
        const s = this._ctx.status;
        const c = col(10, {width: 320});
        if (s.hasWifi) {
            c.add_child(text('Wireless', 'body-mb'));
            const on = switchRow('Enabled', v => s.setWifi(v));
            on.setChecked(s.wifiOn);
            c.add_child(on);
            const list = s.networks();
            c.add_child(text(`${plural(list.length, 'network')} available`, 'body-s', 'onSurfaceVariant'));
            for (const n of list)
                c.add_child(this._device(n.ssid, n.active, wifiIcon(n.strength), () => s.toggleNetwork(n), n.secure ? [icon('lock', 14, 'onSurfaceVariant')] : []));
            c.add_child(pillButton('wifi_find', 'Rescan networks', () => s.rescan()));
        }
        const wired = s.wiredDevices();
        if (wired.length) {
            c.add_child(text('Ethernet', 'body-mb'));
            for (const d of wired) {
                const r = this._device(d.name, d.active, 'cable', null);
                r.add_child(text(d.active ? 'Connected' : 'Not connected', 'body-s', 'onSurfaceVariant'));
                c.add_child(r);
            }
        }
        if (!s.hasWifi && !wired.length) c.add_child(text('No network devices found', 'body-m', 'onSurfaceVariant'));
        c.add_child(this._settings('network'));
        return c;
    }

    _bluetooth() {
        const s = this._ctx.status;
        const c = col(10, {width: 300});
        c.add_child(text('Bluetooth', 'body-mb'));
        const on = switchRow('Enabled', v => s.setBluetooth(v));
        on.setChecked(s.bluetoothOn);
        c.add_child(on);
        const disc = switchRow('Discovering', v => s.setDiscovering(v));
        disc.setChecked(s.discovering);
        c.add_child(disc);
        const list = s.bluetoothDevices(), n = list.filter(d => d.connected).length;
        c.add_child(text(`${plural(list.length, 'device')} available${n ? ` (${n} connected)` : ''}`, 'body-s', 'onSurfaceVariant'));
        for (const d of list) c.add_child(this._device(d.name, d.connected, d.icon, () => s.toggleDevice(d)));
        c.add_child(this._settings('bluetooth'));
        return c;
    }

    _battery() {
        const s = this._ctx.status, b = s.battery;
        const c = col(12, {width: 250});
        c.add_child(text(b ? `Remaining: ${Math.round(b.pct)}%` : 'No battery detected', 'body-m'));
        const names = {'power-saver': 'Power saver', balanced: 'Balanced', performance: 'Performance'};
        c.add_child(text(!b ? `Power profile: ${names[s.profile] ?? 'Unknown'}`
            : b.charging ? (b.toFull ? `Time until charged: ${duration(b.toFull)}` : 'Fully charged!')
                : b.toEmpty ? `Time remaining: ${duration(b.toEmpty)}` : 'Calculating remaining battery life…', 'body-m'));
        const icons = {'power-saver': 'energy_savings_leaf', balanced: 'balance', performance: 'rocket_launch'};
        const have = Object.keys(icons).filter(p => s.profiles.includes(p));
        if (have.length) {
            const pill = row(16, {style_class: 'pdb-surfaceContainer', style: 'border-radius: 999px; padding: 4px; spacing: 16px;', x_align: CENTER});
            for (const p of have) {
                const on = p === s.profile;
                pill.add_child(iconButton(icons[p], () => s.setProfile(p), {size: 26, pad: 5, kind: on ? 'filled' : 'text', label: names[p]}));
            }
            c.add_child(pill);
        }
        return c;
    }

    _audio() {
        const s = this._ctx.status;
        const c = col(12, {width: 320});
        for (const [title, kind] of [['Output device', 'sink'], ['Input device', 'source']]) {
            const list = s.devices(kind);
            if (!list.length) continue;
            c.add_child(text(title, 'body-mb'));
            for (const d of list) {
                const b = new St.Button({style_class: 'pd-row-btn', x_expand: true, can_focus: true, reactive: true, track_hover: true, accessible_name: d.name});
                const r = row(10, {x_expand: true, style: 'spacing: 10px; padding: 4px;'});
                r.add_child(icon(d.active ? 'radio_button_checked' : 'radio_button_unchecked', 20, d.active ? 'primary' : 'onSurfaceVariant'));
                r.add_child(text(d.name, 'body-m', 'onSurface', {x_expand: true}));
                b.set_child(r);
                b.connect('clicked', () => d.select());
                c.add_child(b);
            }
        }
        c.add_child(text('Volume', 'body-mb'));
        this._slider = new FillSlider({iconName: s.volumeIcon, vertical: false, length: 320, thickness: 34, role: 'primary', onMoved: v => s.setVolume(v)});
        this._slider.setValue(s.volume);
        c.add_child(this._slider.actor);
        c.add_child(this._settings('sound'));
        return c;
    }

    _locks() {
        const s = this._ctx.status;
        const c = col(8);
        c.add_child(text(`Caps lock: ${s.caps ? 'on' : 'off'}`, 'body-m'));
        c.add_child(text(`Num lock: ${s.num ? 'on' : 'off'}`, 'body-m'));
        return c;
    }

    _window() {
        const win = this._ctx.shell.bar.window.window;
        if (!win) return null;
        const app = Shell.WindowTracker.get_default().get_window_app(win);
        const c = col(12);
        const actor = win.get_compositor_private();
        const frame = win.get_frame_rect(), buf = win.get_buffer_rect();
        const k = Math.min(400 / frame.width, 400 / frame.height, 1);
        const w = Math.max(280, Math.round(frame.width * k));
        const head = row(12, {width: w});
        head.add_child(app?.create_icon_texture(36) ?? new St.Icon({gicon: materialIcon('desktop_windows'), icon_size: 36}));
        const names = col(0, {x_expand: true, y_align: CENTER});
        names.add_child(text(win.title ?? '', 'body-m'));
        names.add_child(text(win.get_wm_class() ?? app?.get_name() ?? '', 'body-s', 'onSurfaceVariant'));
        head.add_child(names);
        head.add_child(iconButton('close', () => {
            this._ctx.shell.closePopout();
            win.delete(global.get_current_time());
        }, {size: 20, pad: 6, label: 'Close window'}));
        c.add_child(head);
        if (actor) {
            // live preview, without the shadow margin around the window's buffer
            const view = new St.Widget({clip_to_allocation: true, width: Math.round(frame.width * k), height: Math.round(frame.height * k), x_align: CENTER});
            view.add_child(new Clutter.Clone({source: actor, x: Math.round((buf.x - frame.x) * k), y: Math.round((buf.y - frame.y) * k),
                width: Math.round(buf.width * k), height: Math.round(buf.height * k)}));
            c.add_child(stack({x_align: CENTER}, view));
        }
        return c;
    }

    destroy() {
        this._ids.forEach(id => this._ctx.status.disconnect(id));
        this._empty();
        this.actor.destroy();
    }
}
