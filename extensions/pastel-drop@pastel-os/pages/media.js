// Media tab, ported from caelestia-dots/shell modules/dashboard/Media.qml: cover with its ring of
// bars, track details with a seek bar, and the player list, over drifting shapes. Upstream's lyrics
// come from a web service that would be told every track you play, so players are listed there instead.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Page} from './ui.js';
import {hexToRgba} from '../lib/geometry.js';
import {icon, text, row, col, iconButton, materialIcon, Shape, Cover} from '../shell/kit.js';

const {CENTER, FILL, START} = Clutter.ActorAlign;
const W = 1000, H = 320, SIDE = 300, COVER = 200, BARS = 45;
const POOL = ['circle', 'cookie4', 'cookie6', 'cookie7', 'cookie9', 'cookie12', 'sunny', 'verySunny', 'softBurst', 'pentagon', 'gem', 'pill', 'triangle', 'oval'];

const clock = s => {
    if (!Number.isFinite(s) || s < 0) return '--:--';
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), p = n => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(Math.floor(s % 60))}` : `${m}:${p(Math.floor(s % 60))}`;
};

/** StyledSlider { wavy: true }: a rippling played part, a round handle, a flat rest. */
class SeekBar {
    constructor(ctx, onSeek) {
        this._ctx = ctx;
        this._onSeek = onSeek;
        this.value = 0;
        this.enabled = false;
        this._phase = 0;
        this.actor = new St.DrawingArea({x_expand: true, height: 24, y_align: CENTER, reactive: true});
        this.actor.connect('repaint', a => this._paint(a));
        this.actor.connect('button-press-event', (_a, ev) => {
            if (!this.enabled) return Clutter.EVENT_PROPAGATE;
            this._grab = global.stage.grab(this.actor);
            this._move(ev);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('motion-event', (_a, ev) => {
            if (!this._grab) return Clutter.EVENT_PROPAGATE;
            this._move(ev);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('button-release-event', () => {
            if (!this._grab) return Clutter.EVENT_PROPAGATE;
            this._release();
            this._onSeek(this.value);
            return Clutter.EVENT_STOP;
        });
        this.actor.connect('destroy', () => this._release());
        const id = ctx.theme.connect('changed', () => this.actor.queue_repaint());
        this.actor.connect('destroy', () => ctx.theme.disconnect(id));
    }

    get dragging() {
        return !!this._grab;
    }

    _release() {
        this._grab?.dismiss();
        this._grab = null;
    }

    _move(ev) {
        const [ok, x] = this.actor.transform_stage_point(...ev.get_coords());
        if (!ok) return;
        this.value = Math.min(1, Math.max(0, (x - 6) / (this.actor.width - 12)));
        this.actor.queue_repaint();
        this.onDrag?.(this.value);
    }

    set(v) {
        if (this._grab) return;
        this.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
        this.actor.queue_repaint();
    }

    step(phase) {
        this._phase = phase;
        this.actor.queue_repaint();
    }

    _paint(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context(), m = this._ctx.theme.m3;
        const y = h / 2, x = 6 + (w - 12) * this.value;
        cr.setLineWidth(5);
        cr.setLineCap(1);    // round
        if (x + 12 < w - 3) {
            cr.setSourceRGBA(...hexToRgba(m.secondaryContainer, 1));
            cr.moveTo(x + 12, y);
            cr.lineTo(w - 3, y);
            cr.stroke();
        }
        cr.setSourceRGBA(...hexToRgba(m.primary, 1));
        if (x > 14) {
            for (let i = 3; i <= x - 9; i += 2) cr.lineTo(i, y + 3 * Math.sin(i / 7 - this._phase));
            cr.stroke();
        }
        cr.setLineWidth(4);
        cr.moveTo(x, y - 9);
        cr.lineTo(x, y + 9);
        cr.stroke();
        cr.$dispose();
    }
}

export class MediaPage extends Page {
    constructor(ctx) {
        super('media', 'Media', 'queue_music');
        this._ctx = ctx;
        this.actor.style = 'spacing: 0;';
        const root = new St.Widget({width: W, height: H, clip_to_allocation: true});
        this.actor.add_child(root);
        this._shapes = Array.from({length: 14}, (_, i) => this._drifter(root, i));

        // cover with the visualiser ring at rest (upstream draws it from cava's audio capture)
        const left = new St.Widget({layout_manager: new Clutter.BinLayout(), x: 16, y: (H - SIDE) / 2, width: SIDE, height: SIDE});
        const ring = new St.DrawingArea({x_expand: true, y_expand: true, x_align: FILL, y_align: FILL});
        ring.connect('repaint', a => {
            const cr = a.get_context();
            cr.setSourceRGBA(...hexToRgba(ctx.theme.m3.primary, 1));
            for (let i = 0; i < BARS; i++) {
                const t = i / BARS * 2 * Math.PI;
                cr.newSubPath();
                cr.arc(SIDE / 2 + Math.cos(t) * (COVER / 2 + 14), SIDE / 2 + Math.sin(t) * (COVER / 2 + 14), 3, 0, 2 * Math.PI);
            }
            cr.fill();
            cr.$dispose();
        });
        left.add_child(ring);
        this._cover = new Cover({size: COVER, shape: 'cookie9'});
        this._cover.actor.set({x_expand: true, y_expand: true});
        left.add_child(this._cover.actor);
        root.add_child(left);

        this._none = col(8, {x: 16 + SIDE + 24, y: 0, width: W - SIDE - 56, height: H});
        const none = col(8, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true});
        const clam = new Shape(ctx, {size: 112, shape: 'clamshell', role: 'primaryContainer'});
        clam.actor.add_child(icon('queue_music', 56, 'onPrimaryContainer', {x_expand: true, y_expand: true}));
        none.add_child(clam.actor);
        none.add_child(text('Nothing playing', 'headline-m', 'onSurface', {x_align: CENTER}));
        none.add_child(text('Play something for it to show up here!', 'body-l', 'onSurfaceVariant', {x_align: CENTER}));
        this._none.add_child(none);
        root.add_child(this._none);

        this._body = row(28, {x: 16 + SIDE + 28, y: 16, width: W - SIDE - 60, height: H - 32});
        const mid = col(4, {x_expand: true, y_align: CENTER, y_expand: true});
        this._title = text('', 'title-l', 'onSurface');
        this._artist = text('', 'title-m', 'onSurfaceVariant');
        this._album = text('', 'title-m', 'secondary');
        [this._title, this._artist, this._album].forEach(l => mid.add_child(l));
        const time = row(8, {style: 'spacing: 8px; margin-top: 32px;'});
        this._pos = text('', 'body-s', 'onSurfaceVariant');
        this._len = text('', 'body-s', 'onSurfaceVariant');
        this._seek = new SeekBar(ctx, v => {
            if (this._player) ctx.mpris.seek(this._player, v * this._player.length);
        });
        this._seek.onDrag = v => {
            this._pos.text = clock(v * (this._player?.length ?? 0));
        };
        [this._pos, this._seek.actor, this._len].forEach(a => time.add_child(a));
        mid.add_child(time);
        const ctl = row(4, {style: 'spacing: 4px; margin-top: 16px;'});
        const act = fn => () => this._player && fn(this._player);
        this._shuffle = iconButton('shuffle', act(p => {
            p.proxy.Shuffle = !p.shuffle;
        }), {kind: 'tonal', size: 22, pad: 13, label: 'Shuffle'});
        this._prev = iconButton('skip_previous', act(p => p.proxy.PreviousRemote()), {kind: 'tonal', size: 28, pad: 10, label: 'Previous track'});
        this._play = iconButton('play_arrow', act(p => p.proxy.PlayPauseRemote()), {kind: 'filled', size: 28, pad: 10, label: 'Play or pause'});
        this._play.x_expand = true;
        this._next = iconButton('skip_next', act(p => p.proxy.NextRemote()), {kind: 'tonal', size: 28, pad: 10, label: 'Next track'});
        this._loop = iconButton('repeat', act(p => {
            p.proxy.LoopStatus = {None: 'Track', Track: 'Playlist'}[p.loop] ?? 'None';
        }), {kind: 'tonal', size: 22, pad: 13, label: 'Repeat'});
        [this._shuffle, this._prev, this._play, this._next, this._loop].forEach(b => ctl.add_child(b));
        mid.add_child(ctl);
        this._body.add_child(mid);

        const side = col(12, {width: SIDE - 30, y_expand: true});
        const head = row(12);
        head.add_child(icon('graphic_eq', 24, 'onSurface'));
        head.add_child(text('Players', 'title-m'));
        side.add_child(head);
        this._players = col(4);
        side.add_child(this._players);
        this._body.add_child(side);
        root.add_child(this._body);

        this._id = ctx.mpris.connect('changed', () => {
            if (this._visible) this._sync();
        });
        this._sync();
    }

    _drifter(root, i) {
        const rand = (a, b) => a + Math.random() * (b - a), sign = () => (Math.random() < 0.5 ? -1 : 1);
        const size = 36 + i / 14 * 88, k = Math.floor(Math.random() * 4);
        const light = this._ctx.theme.variant === 'light';
        const s = new Shape(this._ctx, {size, shape: POOL[Math.floor(Math.random() * POOL.length)], role: ['primaryContainer', 'secondaryContainer', 'tertiaryContainer', 'outlineVariant'][k]});
        s.actor.set({x_align: START, y_align: START, opacity: Math.round(255 * (light ? [0.34, 0.34, 0.08, 0.2] : [0.16, 0.16, 0.04, 0.16])[k])});
        s.actor.set_position(rand(0, W - size), rand(0, H - size));
        s.actor.set_pivot_point(0.5, 0.5);
        s.actor.rotation_angle_z = rand(0, 360);
        root.add_child(s.actor);
        return {a: s.actor, size, vx: rand(4, 18) * sign(), vy: rand(4, 18) * sign(), vr: rand(-12, 12)};
    }

    _drift(dt) {
        for (const s of this._shapes) {
            const wrap = (v, max) => (v + s.size < 0 ? max : v > max ? -s.size : v);
            s.a.set_position(wrap(s.a.x + s.vx * dt, W), wrap(s.a.y + s.vy * dt, H));
            s.a.rotation_angle_z += s.vr * dt;
        }
    }

    _sync() {
        const p = this._player = this._ctx.mpris.active;
        this._none.visible = !p;
        this._body.visible = !!p;
        const playing = !!p?.playing && this._visible;
        this._cover.setPlaying(playing);
        this._animate(playing);
        const url = p?.art ?? '';
        this._ctx.art.get(url).then(path => {
            if (!this._dead && (this._player?.art ?? '') === url) this._cover.setImage(path);
        }).catch(logError);
        this._players.destroy_all_children();
        if (!p) return;
        this._title.text = p.title || 'Unknown title';
        this._artist.text = p.artist || 'Unknown artist';
        this._album.text = p.album || 'Unknown album';
        this._len.text = p.length ? clock(p.length) : '--:--';
        this._seek.enabled = p.canSeek && p.length > 0;
        this._play.setIcon(p.playing ? 'pause' : 'play_arrow');
        this._loop.setIcon(p.loop === 'Track' ? 'repeat_one' : 'repeat');
        for (const [b, on] of [[this._shuffle, p.shuffle !== null], [this._loop, p.loop !== null], [this._prev, p.canPrev], [this._next, p.canNext]]) b.reactive = on;
        const mark = (b, on) => {
            b.style_class = `pd-ib pd-ib-${on ? 'filled' : 'tonal'}`;
        };
        mark(this._shuffle, !!p.shuffle);
        mark(this._loop, p.loop === 'Track' || p.loop === 'Playlist');
        for (const o of this._ctx.mpris.list().slice(0, 5)) {
            const on = o.name === p.name;
            const b = new St.Button({style_class: 'pd-row-btn', x_expand: true, can_focus: true, reactive: true, track_hover: true, accessible_name: o.identity});
            const r = row(10, {x_expand: true, style: 'spacing: 10px; padding: 8px;'});
            r.add_child(new St.Icon({gicon: materialIcon(on ? 'check' : 'music_note'), icon_size: 20, style_class: `pdc-${on ? 'primary' : 'onSurfaceVariant'}`}));
            r.add_child(text(o.identity, on ? 'body-mb' : 'body-m', on ? 'primary' : 'onSurface', {x_expand: true}));
            b.set_child(r);
            b.connect('clicked', () => this._ctx.mpris.choose(o.name));
            this._players.add_child(b);
        }
        this._syncPosition().catch(logError);
    }

    async _syncPosition() {
        const p = this._player;
        if (!p) return;
        const pos = await this._ctx.mpris.position(p);
        if (this._dead || p !== this._player || this._seek.dragging) return;
        this._pos.text = clock(pos ?? NaN);
        this._seek.set(p.length ? (pos ?? 0) / p.length : 0);
    }

    _animate(on) {
        if (!!this._t === on) return;
        if (!on) {
            GLib.source_remove(this._t);
            this._t = 0;
            return;
        }
        let n = 0;
        this._t = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 33, () => {
            this._drift(0.033);
            this._seek.step(++n * 0.1);
            if (n % 15 === 0) this._syncPosition().catch(logError);
            return GLib.SOURCE_CONTINUE;
        });
    }

    onShow() {
        super.onShow();
        this._sync();
    }

    onHide() {
        super.onHide();
        this._cover.setPlaying(false);
        this._animate(false);
    }

    destroy() {
        this.onHide();
        this._dead = true;
        this._ctx.mpris.disconnect(this._id);
        super.destroy();
    }
}
