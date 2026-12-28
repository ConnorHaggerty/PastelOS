// System state behind the bar's status icons, popouts, OSD and quick toggles: audio, network,
// Bluetooth, battery, power profile, screen brightness and lock keys. Every backend is optional:
// if one is missing its part simply reports unavailable.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';
import {backend} from '../lib/compat.js';
import {Emitter} from '../lib/emitter.js';

const decoder = new TextDecoder();
// NM.Device has a disconnect() of its own that hides GObject's
const unhook = (obj, id) => GObject.Object.prototype.disconnect.call(obj, id);
const session = Gio.DBus.session, system = Gio.DBus.system;

const attempt = (what, fn) => {
    try {
        return fn();
    } catch (e) {
        log(`[pastel-drop] ${what} unavailable: ${e.message}`);
        return null;
    }
};

/** Watches an object's properties without blocking on it. */
class Props {
    constructor(bus, name, path, iface, onChange) {
        this._v = {};
        this._bus = bus;
        this._args = [name, path, iface];
        this._cancel = new Gio.Cancellable();
        this._sub = bus.signal_subscribe(name, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', path, iface,
            Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _sig, params) => {
                const [, changed] = params.recursiveUnpack();
                Object.assign(this._v, changed);
                onChange();
            });
        bus.call(name, path, 'org.freedesktop.DBus.Properties', 'GetAll', new GLib.Variant('(s)', [iface]), null,
            Gio.DBusCallFlags.NONE, 3000, this._cancel, (c, res) => {
                try {
                    [this._v] = c.call_finish(res).recursiveUnpack();
                    onChange();
                } catch {}  // service not running: stays unavailable
            });
    }

    get(key) {
        return this._v[key];
    }

    set(key, variant) {
        const [name, path, iface] = this._args;
        this._bus.call(name, path, 'org.freedesktop.DBus.Properties', 'Set', new GLib.Variant('(ssv)', [iface, key, variant]), null,
            Gio.DBusCallFlags.NONE, 3000, this._cancel, (c, res) => {
                try {
                    c.call_finish(res);
                } catch (e) {
                    log(`[pastel-drop] set ${key}: ${e.message}`);
                }
            });
    }

    destroy() {
        this._cancel.cancel();
        this._bus.signal_unsubscribe(this._sub);
    }
}

export class SystemStatus extends Emitter {
    constructor() {
        super();
        this._ids = [];
        this._dead = false;
        this._audio();
        this._power();
        this._locks();
        this._network().catch(e => log(`[pastel-drop] network unavailable: ${e.message}`));
        this._bluetooth().catch(e => log(`[pastel-drop] bluetooth unavailable: ${e.message}`));
    }

    _on(obj, sig, fn) {
        this._ids.push([obj, obj.connect(sig, fn)]);
    }

    // ── audio ──
    _audio() {
        this.mixer = attempt('audio', () => Volume.getMixerControl());
        if (!this.mixer) return;
        const follow = kind => {
            const s = this.mixer[`get_default_${kind}`]();
            if (this[`_${kind}`] === s) return;
            for (const id of this[`_${kind}Ids`] ?? []) this[`_${kind}`].disconnect(id);
            this[`_${kind}`] = s;
            this[`_${kind}Ids`] = s ? ['notify::volume', 'notify::is-muted'].map(sig => s.connect(sig, () => this.emit(kind === 'sink' ? 'audio' : 'mic'))) : [];
            this.emit(kind === 'sink' ? 'audio' : 'mic');
        };
        for (const sig of ['state-changed', 'default-sink-changed', 'default-source-changed']) {
            this._on(this.mixer, sig, () => {
                follow('sink');
                follow('source');
            });
        }
        follow('sink');
        follow('source');
    }

    get volume() {
        return this._sink ? this._sink.volume / this.mixer.get_vol_max_norm() : 0;
    }

    get muted() {
        return !this._sink || this._sink.is_muted || this._sink.volume === 0;
    }

    get micMuted() {
        return !this._source || this._source.is_muted;
    }

    get hasMic() {
        return !!this._source;
    }

    setVolume(v) {
        if (!this._sink) return;
        this._sink.volume = Math.round(Math.min(1, Math.max(0, v)) * this.mixer.get_vol_max_norm());
        if (this._sink.is_muted && v > 0) this._sink.change_is_muted(false);
        this._sink.push_volume();
    }

    toggleMic() {
        this._source?.change_is_muted(!this._source.is_muted);
    }

    get volumeIcon() {
        const v = this.volume;
        return this.muted ? 'volume_off' : v >= 0.5 ? 'volume_up' : v > 0 ? 'volume_down' : 'volume_mute';
    }

    // ── battery, power profile, brightness ──
    _power() {
        this._bat = new Props(system, 'org.freedesktop.UPower', '/org/freedesktop/UPower/devices/DisplayDevice',
            'org.freedesktop.UPower.Device', () => this.emit('battery'));
        this._prof = new Props(system, 'net.hadess.PowerProfiles', '/net/hadess/PowerProfiles', 'net.hadess.PowerProfiles', () => this.emit('battery'));
        // from 49 the shell dims the screens itself; before that gnome-settings-daemon did
        if (Main.brightnessManager) {
            this._on(Main.brightnessManager, 'changed', () => this._watchScale());
            this._watchScale();
            return;
        }
        this._bright = new Props(session, 'org.gnome.SettingsDaemon.Power', '/org/gnome/SettingsDaemon/Power',
            'org.gnome.SettingsDaemon.Power.Screen', () => this.emit('brightness'));
    }

    /** The scale for all screens comes and goes with the screens that can be dimmed. */
    _watchScale() {
        const scale = Main.brightnessManager.globalScale;
        if (scale !== this._scale) {
            if (this._scale) unhook(this._scale, this._scaleId);
            this._scale = scale;
            this._scaleId = scale?.connect('notify::value', () => this.emit('brightness'));
        }
        this.emit('brightness');
    }

    get battery() {
        if (!this._bat.get('IsPresent') || this._bat.get('Type') !== 2) return null;
        const state = this._bat.get('State');
        return {pct: this._bat.get('Percentage') ?? 0, charging: state === 1 || state === 4,
            toEmpty: this._bat.get('TimeToEmpty') ?? 0, toFull: this._bat.get('TimeToFull') ?? 0};
    }

    get batteryIcon() {
        const b = this.battery;
        if (!b) return {'power-saver': 'energy_savings_leaf', performance: 'rocket_launch'}[this.profile] ?? 'balance';
        if (b.charging) return 'battery_charging_full';
        return b.pct >= 95 ? 'battery_full' : b.pct < 8 ? 'battery_alert' : `battery_${Math.min(6, Math.max(1, Math.round(b.pct / 100 * 6)))}_bar`;
    }

    get profile() {
        return this._prof.get('ActiveProfile') ?? null;
    }

    get profiles() {
        return (this._prof.get('Profiles') ?? []).map(p => p.Profile);
    }

    setProfile(id) {
        this._prof.set('ActiveProfile', new GLib.Variant('s', id));
    }

    /** 0..1, or null when no screen can be dimmed from software. */
    get brightness() {
        if (!this._bright) return this._scale?.value ?? null;
        const b = this._bright.get('Brightness');
        return Number.isFinite(b) && b >= 0 ? b / 100 : null;
    }

    setBrightness(v) {
        if (this.brightness === null) return;
        v = Math.min(1, Math.max(0.01, v));
        if (this._bright) this._bright.set('Brightness', new GLib.Variant('i', Math.round(v * 100)));
        else this._scale.value = v;
    }

    // ── lock keys ──
    _locks() {
        this._keymap = attempt('keymap', () => backend().get_default_seat().get_keymap());
        if (this._keymap) this._on(this._keymap, 'state-changed', () => this.emit('locks'));
    }

    get caps() {
        return this._keymap?.get_caps_lock_state() ?? false;
    }

    get num() {
        return this._keymap?.get_num_lock_state() ?? false;
    }

    // ── network ──
    async _network() {
        const {default: NM} = await import('gi://NM');
        const client = await new Promise((ok, no) => NM.Client.new_async(null, (_o, res) => {
            try {
                ok(NM.Client.new_finish(res));
            } catch (e) {
                no(e);
            }
        }));
        if (this._dead) return;
        this.NM = NM;
        this.nm = client;
        for (const sig of ['notify::primary-connection', 'notify::state', 'notify::wireless-enabled', 'device-added', 'device-removed', 'notify::active-connections'])
            this._on(client, sig, () => this._watchWifi());
        this._watchWifi();
    }

    _watchWifi() {
        const dev = this.nm.get_devices().find(d => d.get_device_type() === this.NM.DeviceType.WIFI) ?? null;
        if (dev !== this._wifiDev) {
            for (const id of this._wifiIds ?? []) unhook(this._wifiDev, id);
            this._wifiDev = dev;
            this._wifiIds = dev ? ['access-point-added', 'access-point-removed', 'notify::active-access-point', 'state-changed']
                .map(s => dev.connect(s, () => this._queueNet())) : [];
        }
        this._queueNet();
    }

    _queueNet() {
        if (this._netIdle) return;
        this._netIdle = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._netIdle = 0;
            this.emit('network');
            return GLib.SOURCE_REMOVE;
        });
    }

    get hasWifi() {
        return !!this._wifiDev;
    }

    get wifiOn() {
        return this.nm?.wireless_enabled ?? false;
    }

    setWifi(on) {
        if (this.nm) this.nm.wireless_enabled = on;
    }

    get wired() {
        return this.nm?.get_primary_connection()?.get_connection_type() === '802-3-ethernet';
    }

    get networkIcon() {
        if (!this.nm) return 'wifi_off';
        const type = this.nm.get_primary_connection()?.get_connection_type();
        if (type === '802-3-ethernet' || (type && type !== '802-11-wireless')) return 'cable';
        const ap = this._wifiDev?.get_active_access_point();
        return ap ? wifiIcon(ap.get_strength()) : 'wifi_off';
    }

    /** Strongest access point per network name, connected one first. */
    networks() {
        if (!this._wifiDev || !this.wifiOn) return [];
        const active = this._wifiDev.get_active_access_point();
        const activeSsid = active?.get_ssid() ? decoder.decode(active.get_ssid().get_data()) : null;
        const best = new Map();
        for (const ap of this._wifiDev.get_access_points()) {
            const raw = ap.get_ssid();
            if (!raw) continue;
            const ssid = decoder.decode(raw.get_data());
            if (!ssid) continue;
            const strength = ap.get_strength();
            if ((best.get(ssid)?.strength ?? -1) < strength)
                best.set(ssid, {ssid, strength, ap, active: ssid === activeSsid, secure: !!(ap.get_wpa_flags() || ap.get_rsn_flags())});
        }
        return [...best.values()].sort((a, b) => (b.active - a.active) || (b.strength - a.strength)).slice(0, 8);
    }

    wiredDevices() {
        return (this.nm?.get_devices() ?? []).filter(d => d.get_device_type() === this.NM.DeviceType.ETHERNET)
            .map(d => ({name: d.get_iface(), active: d.get_state() === this.NM.DeviceState.ACTIVATED}));
    }

    /** Connects or disconnects. GNOME's own dialog asks for a password when one is needed. */
    toggleNetwork(n) {
        const done = (fin, res) => {
            try {
                this.nm[fin](res);
            } catch (e) {
                log(`[pastel-drop] network: ${e.message}`);
            }
        };
        if (n.active) {
            const ac = this._wifiDev.get_active_connection();
            if (ac) this.nm.deactivate_connection_async(ac, null, (_c, res) => done('deactivate_connection_finish', res));
            return;
        }
        const known = n.ap.filter_connections(this._wifiDev.filter_connections(this.nm.get_connections()));
        if (known.length) this.nm.activate_connection_async(known[0], this._wifiDev, n.ap.get_path(), null, (_c, res) => done('activate_connection_finish', res));
        else this.nm.add_and_activate_connection_async(null, this._wifiDev, n.ap.get_path(), null, (_c, res) => done('add_and_activate_connection_finish', res));
    }

    rescan() {
        this._wifiDev?.request_scan_async(null, (d, res) => {
            try {
                d.request_scan_finish(res);
            } catch {}  // scanning too often is refused; the list still refreshes on its own
        });
    }

    // ── bluetooth ──
    async _bluetooth() {
        const {default: GnomeBluetooth} = await import('gi://GnomeBluetooth?version=3.0');
        if (this._dead) return;
        const c = this.bt = new GnomeBluetooth.Client();
        for (const sig of ['notify::default-adapter-powered', 'notify::default-adapter', 'notify::default-adapter-setup-mode', 'device-added', 'device-removed'])
            this._on(c, sig, () => this._watchBt());
        this._btDevs = new Map();
        this._watchBt();
    }

    _watchBt() {
        const now = new Set(this._btStore());
        for (const [d, id] of this._btDevs) {
            if (!now.has(d)) {
                d.disconnect(id);
                this._btDevs.delete(d);
            }
        }
        for (const d of now)
            if (!this._btDevs.has(d)) this._btDevs.set(d, d.connect('notify', () => this.emit('bluetooth')));
        this.emit('bluetooth');
    }

    _btStore() {
        const store = this.bt?.get_devices();
        return store ? Array.from({length: store.get_n_items()}, (_, i) => store.get_item(i)) : [];
    }

    get hasBluetooth() {
        return !!this.bt?.default_adapter;
    }

    get bluetoothOn() {
        return this.bt?.default_adapter_powered ?? false;
    }

    setBluetooth(on) {
        if (this.bt) this.bt.default_adapter_powered = on;
    }

    get discovering() {
        return this.bt?.default_adapter_setup_mode ?? false;
    }

    setDiscovering(on) {
        if (this.bt) this.bt.default_adapter_setup_mode = on;
    }

    bluetoothDevices() {
        return this._btStore().map(d => ({name: d.alias || d.name || d.address, connected: d.connected, paired: d.paired, icon: btIcon(d.icon ?? ''), dev: d}))
            .sort((a, b) => (b.connected - a.connected) || (b.paired - a.paired) || a.name.localeCompare(b.name)).slice(0, 5);
    }

    toggleDevice(d) {
        this.bt.connect_service(d.dev.get_object_path(), !d.connected, null, (c, res) => {
            try {
                c.connect_service_finish(res);
            } catch (e) {
                log(`[pastel-drop] bluetooth: ${e.message}`);
            }
        });
    }

    get bluetoothIcon() {
        return !this.bluetoothOn ? 'bluetooth_disabled' : this.bluetoothDevices().some(d => d.connected) ? 'bluetooth_connected' : 'bluetooth';
    }

    destroy() {
        this._dead = true;
        for (const [o, id] of this._ids) unhook(o, id);
        for (const k of ['sink', 'source']) for (const id of this[`_${k}Ids`] ?? []) this[`_${k}`].disconnect(id);
        for (const id of this._wifiIds ?? []) unhook(this._wifiDev, id);
        for (const [d, id] of this._btDevs ?? []) d.disconnect(id);
        if (this._netIdle) GLib.source_remove(this._netIdle);
        if (this.discovering) this.setDiscovering(false);
        for (const p of [this._bat, this._prof, this._bright]) p?.destroy();
        if (this._scale) unhook(this._scale, this._scaleId);
        this._scale = null;
        this.nm = this.bt = this.mixer = this._sink = this._source = this._wifiDev = null;
    }
}

export const wifiIcon = s => ['signal_wifi_0_bar', 'network_wifi_1_bar', 'network_wifi_2_bar', 'network_wifi_3_bar', 'network_wifi'][Math.min(4, Math.floor(s / 20))];
const btIcon = n => (/headset|headphones/.test(n) ? 'headphones' : /audio/.test(n) ? 'speaker' : /phone/.test(n) ? 'smartphone'
    : /mouse/.test(n) ? 'mouse' : /keyboard/.test(n) ? 'keyboard' : 'bluetooth');

/** Keep-awake toggle: a GNOME session inhibitor for idle and suspend. */
export class IdleInhibitor extends Emitter {
    constructor() {
        super();
        this.since = null;
        this._cookie = 0;
    }

    get active() {
        return !!this._cookie;
    }

    set(on) {
        if (on === this.active || this._busy) return;
        this._busy = true;
        const args = on ? ['Inhibit', new GLib.Variant('(susu)', ['Pastel Shell', 0, 'Keep awake is on', 4 | 8])]
            : ['Uninhibit', new GLib.Variant('(u)', [this._cookie])];
        session.call('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', ...args, null, Gio.DBusCallFlags.NONE, 3000, null, (c, res) => {
            this._busy = false;
            try {
                const out = c.call_finish(res).deepUnpack();
                this._cookie = on ? out[0] : 0;
                this.since = on ? new Date() : null;
            } catch (e) {
                log(`[pastel-drop] keep awake: ${e.message}`);
            }
            this.emit('changed');
        });
    }

    destroy() {
        this.set(false);
    }
}
