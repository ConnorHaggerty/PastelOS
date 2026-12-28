import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Emitter} from '../lib/emitter.js';

const PREFIX = 'org.mpris.MediaPlayer2.';
const PLAYER_XML = `<node><interface name="org.mpris.MediaPlayer2.Player">
<method name="PlayPause"/><method name="Next"/><method name="Previous"/>
<method name="SetPosition"><arg type="o" direction="in"/><arg type="x" direction="in"/></method>
<property name="PlaybackStatus" type="s" access="read"/>
<property name="Metadata" type="a{sv}" access="read"/>
<property name="CanSeek" type="b" access="read"/><property name="Shuffle" type="b" access="readwrite"/>
<property name="LoopStatus" type="s" access="readwrite"/>
<property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/>
</interface></node>`;
const ROOT_XML = `<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/>
<property name="Identity" type="s" access="read"/><property name="DesktopEntry" type="s" access="read"/></interface></node>`;
const PlayerProxy = Gio.DBusProxy.makeProxyWrapper(PLAYER_XML);
const RootProxy = Gio.DBusProxy.makeProxyWrapper(ROOT_XML);

const unpack = v => (v instanceof GLib.Variant ? v.deepUnpack() : v);

export class Mpris extends Emitter {
    constructor() {
        super();
        this.players = new Map();
        this._bus = Gio.DBus.session;
        this._sub = this._bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _sig, params) => {
                const [name, , owner] = params.deepUnpack();
                if (!name.startsWith(PREFIX)) return;
                if (owner) this._add(name);
                else this._remove(name);
            });
        this._bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames',
            null, null, Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
                try {
                    const [names] = c.call_finish(res).deepUnpack();
                    names.filter(n => n.startsWith(PREFIX)).forEach(n => this._add(n));
                } catch (e) {
                    logError(e, 'mpris ListNames');
                }
            });
    }

    _add(name) {
        if (this.players.has(name)) return;
        const entry = {name, player: null, root: null};
        this.players.set(name, entry);
        try {
            entry.player = new PlayerProxy(this._bus, name, '/org/mpris/MediaPlayer2', (p, err) => {
                if (err) return;
                p.connect('g-properties-changed', () => this.emit('changed'));
                this.emit('changed');
            });
            entry.root = new RootProxy(this._bus, name, '/org/mpris/MediaPlayer2', () => this.emit('changed'));
        } catch (e) {
            logError(e, `mpris ${name}`);
        }
    }

    _remove(name) {
        if (this.players.delete(name)) this.emit('changed');
    }

    list() {
        const out = [];
        for (const e of this.players.values()) {
            const p = e.player;
            if (!p) continue;
            const md = unpack(p.Metadata) ?? {};
            const get = k => unpack(md[k]);
            const artists = get('xesam:artist');
            out.push({
                name: e.name,
                identity: e.root?.Identity ?? e.name.slice(PREFIX.length),
                title: get('xesam:title') ?? '',
                artist: Array.isArray(artists) ? artists.join(', ') : (artists ?? ''),
                album: get('xesam:album') ?? '',
                art: get('mpris:artUrl') ?? '',
                status: p.PlaybackStatus ?? 'Stopped',
                playing: p.PlaybackStatus === 'Playing',
                length: Number(get('mpris:length') ?? 0) / 1e6,
                trackId: get('mpris:trackid') ?? null,
                canNext: p.CanGoNext ?? true,
                canPrev: p.CanGoPrevious ?? true,
                canSeek: p.CanSeek ?? false,
                shuffle: p.Shuffle ?? null,         // null: the player doesn't support it
                loop: p.LoopStatus ?? null,
                proxy: p,
                raise: () => e.root?.RaiseRemote?.(),
            });
        }
        return out.sort((a, b) => (a.status === 'Playing' ? -1 : 0) - (b.status === 'Playing' ? -1 : 0));
    }

    /** The player the dashboard shows: the one picked by hand, else whichever is playing. */
    get active() {
        const all = this.list();
        return all.find(p => p.name === this._chosen) ?? all[0] ?? null;
    }

    choose(name) {
        this._chosen = name;
        this.emit('changed');
    }

    /** Seconds into the track. Players never announce this, it has to be asked for. */
    position(p) {
        return new Promise(ok => this._bus.call(p.name, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', ['org.mpris.MediaPlayer2.Player', 'Position']), null, Gio.DBusCallFlags.NONE, 1000, null, (c, res) => {
                try {
                    ok(Number(c.call_finish(res).recursiveUnpack()[0]) / 1e6);
                } catch {
                    ok(null);
                }
            }));
    }

    seek(p, seconds) {
        if (p.canSeek && p.trackId) p.proxy.SetPositionRemote(p.trackId, Math.round(seconds * 1e6));
    }

    destroy() {
        if (this._sub) this._bus.signal_unsubscribe(this._sub);
        this._sub = 0;
        this.players.clear();
    }
}
