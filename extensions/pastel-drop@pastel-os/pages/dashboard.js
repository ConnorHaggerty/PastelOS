// Dashboard tab, ported from caelestia-dots/shell modules/dashboard/{Dash,dash/*}.qml:
// weather + user on top, clock + calendar + resource rings below, media down the right side.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {monthGrid, shiftMonth} from '../lib/calendarGrid.js';
import {formatUptime} from '../lib/format.js';
import {Page} from './ui.js';
import {icon, text, row, col, stack, card, iconButton, scrollStep, Shape, Progress, Cover} from '../shell/kit.js';

const {CENTER, FILL, START} = Clutter.ActorAlign;
const GAP = 12, TOP_H = 110, MEDIA_W = 200;

export class DashboardPage extends Page {
    constructor(ctx) {
        super('dashboard', 'Dashboard', 'dashboard');
        this._ctx = ctx;
        const now = new Date();
        this._y = now.getFullYear();
        this._m = now.getMonth();

        const outer = row(GAP);
        const left = col(GAP);
        const top = row(GAP);
        top.add_child(this._weatherCard());
        top.add_child(this._userCard());
        const bottom = row(GAP);
        bottom.add_child(this._clockCard());
        bottom.add_child(this._calendarCard());
        bottom.add_child(this._resourceCard());
        left.add_child(top);
        left.add_child(bottom);
        outer.add_child(left);
        outer.add_child(this._mediaCard());
        this.actor.add_child(outer);

        this._ids = [
            [ctx.sys, ctx.sys.connect('changed', s => {
                if (!this._visible) return;
                if (s.cpu.pct != null) this._rings.cpu.setValue(s.cpu.pct / 100);
                if (s.ram.pct != null) this._rings.ram.setValue(s.ram.pct / 100);
            })],
            [ctx.perf, ctx.perf.connect('changed', p => {
                if (!this._visible) return;
                if (p.disk) this._rings.disk.setValue(p.disk.pct / 100);
                this._uptime.text = `up ${formatUptime(Math.round(p.uptime))}`;
            })],
            [ctx.weather, ctx.weather.connect('changed', () => this._syncWeather())],
            [ctx.mpris, ctx.mpris.connect('changed', () => {
                if (this._visible) this._syncMedia();
            })],
        ];
        this._syncWeather();
        this._tick();
        this._buildCalendar();
    }

    // ── weather (SmallWeather.qml) ──
    _weatherCard() {
        const b = new St.Button({style_class: 'pdb-surfaceContainer', style: 'border-radius: 42px;', width: 275, height: TOP_H, can_focus: true, accessible_name: 'Weather'});
        const r = row(20, {x_align: CENTER, y_align: CENTER});
        this._wIcon = icon('cloud', 62, 'secondary');
        r.add_child(this._wIcon);
        const c = col(4, {y_align: CENTER});
        this._wTemp = text('--', 'headline-m', 'primary', {x_align: CENTER});
        this._wText = text('', 'body-s', 'onSurface', {x_align: CENTER});
        c.add_child(this._wTemp);
        c.add_child(this._wText);
        r.add_child(c);
        b.set_child(r);
        b.connect('clicked', () => this._ctx.drop.show('weather'));
        return b;
    }

    _syncWeather() {
        const w = this._ctx.weather, n = w.now;
        this._wIcon.setName(n?.icon ?? 'cloud_off');
        this._wTemp.text = n ? w.format(n.temp) : `--°${w.fahrenheit ? 'F' : 'C'}`;
        this._wText.text = n?.text ?? (w.configured ? (w.error ? 'No weather' : 'Loading…') : 'Choose a place');
    }

    // ── user (User.qml): gem logo, slanted-pill portrait, clamshell uptime, speech bubble ──
    _userCard() {
        const bin = new St.Widget({style_class: 'pdb-surfaceContainer', style: 'border-radius: 28px;', width: 340, height: TOP_H});
        const at = (a, x, y) => {
            a.set({x_align: START, y_align: START});
            a.set_position(16 + x, 16 + y);
            bin.add_child(a);
        };
        const h = TOP_H - 32, logo = 46, pfpX = 4 + logo - 22;
        const face = GLib.build_filenamev([GLib.get_home_dir(), '.face']);
        const account = `/var/lib/AccountsService/icons/${GLib.get_user_name()}`;
        const pfp = new Cover({size: h, shape: 'pill', glyph: 'person_add'});
        pfp.setImage([face, account].find(p => GLib.file_test(p, GLib.FileTest.EXISTS)) ?? null);
        at(pfp.actor, pfpX, 0);
        const gem = new Shape(this._ctx, {size: logo, shape: 'gem', role: 'primaryContainer'});
        const os = GLib.get_os_info('LOGO') ?? 'start-here';
        gem.actor.add_child(new St.Icon({style_class: 'pdc-onPrimaryContainer', icon_size: 26, x_expand: true, y_expand: true, x_align: CENTER, y_align: CENTER,
            gicon: Gio.ThemedIcon.new_from_names([`${os}-symbolic`, `${GLib.get_os_info('ID')}-logo-symbolic`, 'start-here-symbolic', 'view-app-grid-symbolic'])}));
        at(gem.actor, 4, 0);
        const clam = new Shape(this._ctx, {size: logo, shape: 'clamshell', role: 'tertiaryContainer'});
        clam.actor.add_child(icon('clock_arrow_up', 22, 'onTertiaryContainer', {x_expand: true, y_expand: true}));
        const upX = pfpX + h - 32;
        at(clam.actor, upX, h - logo + 8);
        this._uptime = text('up …', 'body-m', 'onSurface', {width: 340 - 32 - upX - logo - 8, height: 20});
        at(this._uptime, upX + logo + 8, h - logo + 8 + (logo - 20) / 2);

        const bubble = (d, x, y) => at(new St.Widget({style_class: 'pdb-secondaryContainer', style: 'border-radius: 999px;', width: d, height: d}), x, y);
        const talkX = pfpX + h + 8;
        const says = row(4, {style_class: 'pdb-secondaryContainer', style: 'border-radius: 20px; padding: 0 12px; spacing: 4px;', height: 33});
        says.add_child(icon('select_window', 16, 'onSecondaryContainer'));
        says.add_child(text('GNOME...', 'body-s', 'onSecondaryContainer'));
        at(says, talkX + 2, 4);
        bubble(15, talkX + 14, 30);
        bubble(10, talkX, 40);
        return bin;
    }

    // ── clock (DateTime.qml) ──
    _clockCard() {
        const c = card('surfaceContainer', 16, 0, {width: 110, x_expand: false, y_expand: true, y_align: FILL});
        const mid = col(0, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true, style: 'spacing: 0;'});
        const line = (font, role, height) => {
            const l = text('', font, role, {x_align: CENTER, height});    // stacked tighter than the font asks for
            mid.add_child(l);
            return l;
        };
        this._hour = line('clock', 'secondary', 34);
        line('clock', 'primary', 26).text = '•••';
        this._minute = line('clock', 'secondary', 34);
        this._ampm = line('clock-s', 'primary', 26);
        c.add_child(mid);
        return c;
    }

    _tick() {
        const now = GLib.DateTime.new_now_local();
        const twelve = this._ctx.clockFormat() === '12h';
        this._hour.text = now.format(twelve ? '%I' : '%H');
        this._minute.text = now.format('%M');
        this._ampm.text = now.get_hour() >= 12 ? 'pm' : 'am';
        this._ampm.visible = twelve;
        const day = now.format('%F');
        if (this._day && day !== this._day) this._buildCalendar();
        this._day = day;
    }

    // ── calendar (Calendar.qml) ──
    _calendarCard() {
        const c = card('surfaceContainer', 28, 16, {x_expand: true, reactive: true, style: 'border-radius: 28px; padding: 16px; spacing: 6px;'});
        const nav = row(4);
        nav.add_child(iconButton('chevron_left', () => this._shift(-1), {size: 20, label: 'Previous month'}));
        this._month = new St.Button({style_class: 'pd-row-btn pdt-title-s pdc-primary', style: 'border-radius: 999px;', x_expand: true, can_focus: true, reactive: true, track_hover: true});
        this._month.connect('clicked', () => this._shift(0));
        nav.add_child(this._month);
        nav.add_child(iconButton('chevron_right', () => this._shift(1), {size: 20, label: 'Next month'}));
        c.add_child(nav);
        this._grid = new St.Widget({x_expand: true, layout_manager: new Clutter.GridLayout({column_homogeneous: true, row_spacing: 3, column_spacing: 3})});
        c.add_child(this._grid);
        c.connect('scroll-event', (_a, ev) => {
            const d = scrollStep(ev);
            if (d) this._shift(-d);
            return Clutter.EVENT_STOP;
        });
        return c;
    }

    _shift(d) {
        const now = new Date();
        ({year: this._y, month: this._m} = d ? shiftMonth(this._y, this._m, d) : {year: now.getFullYear(), month: now.getMonth()});
        this._grid.remove_all_transitions();
        this._grid.ease({opacity: 0, translation_x: -24 * d, duration: d ? 120 : 0, mode: Clutter.AnimationMode.EASE_OUT_QUAD, onComplete: () => {
            this._buildCalendar();
            this._grid.translation_x = 24 * d;
            this._grid.ease({opacity: 255, translation_x: 0, duration: 300, mode: Clutter.AnimationMode.EASE_OUT_QUINT});
        }});
    }

    _buildCalendar() {
        const lm = this._grid.layout_manager;
        this._grid.destroy_all_children();
        const first = Shell.util_get_week_start();
        const g = monthGrid(this._y, this._m, first, new Date());
        this._month.label = g.title;
        const weekend = i => [0, 6].includes((first + i) % 7);
        for (let i = 0; i < 7; i++) {
            const name = new Date(2023, 0, 1 + (first + i) % 7).toLocaleDateString(undefined, {weekday: 'short'});    // 2023-01-01 is a Sunday
            lm.attach(text(name, 'body-s', weekend(i) ? 'tertiary' : 'onSurface', {x_align: CENTER, style: 'font-weight: 500;'}), i, 0, 1, 1);
        }
        g.cells.forEach((d, i) => {
            const b = new St.Button({style_class: 'pd-row-btn', style: 'border-radius: 999px;', height: 26, x_expand: true, can_focus: true, reactive: true, track_hover: true});
            const n = text(d.d, 'body-s', d.isToday ? 'onPrimary' : weekend(i % 7) ? 'tertiary' : 'onSurfaceVariant',
                {x_align: CENTER, x_expand: true, y_expand: true, opacity: d.inMonth || d.isToday ? 255 : 102});
            const cell = stack({x_align: CENTER, y_align: CENTER, width: 32, height: 26});
            if (d.isToday) {
                const sun = new Shape(this._ctx, {size: 32, shape: 'sunny', role: 'primary'});
                sun.actor.translation_y = -3;
                sun.actor.set({x_align: START, y_align: START});
                cell.add_child(sun.actor);
            }
            cell.add_child(n);
            b.set_child(cell);
            b.connect('clicked', () => this._ctx.drop.show('calendar'));
            lm.attach(b, i % 7, 1 + Math.floor(i / 7), 1, 1);
        });
    }

    // ── resources (Resources.qml) ──
    _resourceCard() {
        const c = card('surfaceContainer', 16, 16, {x_expand: false, y_expand: true, y_align: FILL, style: 'border-radius: 16px; padding: 16px; spacing: 12px;'});
        this._rings = {};
        for (const [key, name, role] of [['cpu', 'memory', 'primary'], ['ram', 'memory_alt', 'tertiary'], ['disk', 'hard_disk', 'secondary']]) {
            const ring = this._rings[key] = new Progress(this._ctx, {size: 72, stroke: 6, role});
            ring.actor.add_child(icon(name, 30, role, {x_expand: true, y_expand: true}));
            ring.actor.y_expand = true;
            c.add_child(ring.actor);
        }
        return c;
    }

    // ── media (dash/Media.qml) ──
    _mediaCard() {
        const c = card('surfaceContainer', 56, 16, {width: MEDIA_W, x_expand: false, y_expand: true, y_align: FILL, style: 'border-radius: 56px; padding: 12px 16px 16px 16px; spacing: 0;'});
        const size = MEDIA_W - 24;
        this._prog = new Progress(this._ctx, {size, stroke: 6, start: -180, sweep: 180, wavy: true});
        this._cover = new Cover({size: size - 24});
        this._prog.actor.insert_child_at_index(this._cover.actor, 0);
        this._cover.actor.set({x_expand: true, y_expand: true});
        this._prog.actor.margin_bottom = 12;
        this._prog.actor.x_expand = true;
        c.add_child(this._prog.actor);
        const line = (font, role, gap) => {
            const l = text('', font, role, {x_align: CENTER, style: `margin-top: ${gap}px;`});
            c.add_child(l);
            return l;
        };
        this._title = line('title-s', 'primary', 0);
        this._album = line('body-s', 'outline', 6);
        this._artist = line('body-m', 'secondary', 6);
        const ctl = row(4, {style: 'spacing: 4px; margin-top: 12px;'});
        this._prev = iconButton('skip_previous', () => this._player?.proxy.PreviousRemote(), {kind: 'tonal', label: 'Previous track'});
        this._play = iconButton('play_arrow', () => this._player?.proxy.PlayPauseRemote(), {kind: 'filled', label: 'Play or pause'});
        this._play.x_expand = true;
        this._next = iconButton('skip_next', () => this._player?.proxy.NextRemote(), {kind: 'tonal', label: 'Next track'});
        [this._prev, this._play, this._next].forEach(b => ctl.add_child(b));
        c.add_child(ctl);
        return c;
    }

    _syncMedia() {
        const p = this._player = this._ctx.mpris.active;
        this._title.text = p ? p.title || 'Unknown title' : 'No media';
        this._album.text = p ? p.album || 'Unknown album' : 'No media';
        this._artist.text = p ? p.artist || 'Unknown artist' : 'No media';
        this._play.setIcon(p?.playing ? 'pause' : 'play_arrow');
        this._play.reactive = !!p;
        this._prev.reactive = !!p?.canPrev;
        this._next.reactive = !!p?.canNext;
        this._prog.setPlaying(!!p?.playing && this._visible);
        this._cover.setPlaying(!!p?.playing && this._visible);
        const url = p?.art ?? '';
        this._ctx.art.get(url).then(path => {
            if (!this._dead && (this._player?.art ?? '') === url) this._cover.setImage(path);
        }).catch(logError);
        this._syncPosition();
    }

    async _syncPosition() {
        const p = this._player;
        const pos = p?.length ? await this._ctx.mpris.position(p) : null;
        if (!this._dead && p === this._player) this._prog.setValue(pos === null ? 0 : pos % p.length / p.length);
    }

    onShow() {
        super.onShow();
        this._ctx.sys.start();
        this._ctx.perf.start();
        this._syncMedia();
        this._tick();
        this._t ||= GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            this._tick();
            if (this._player?.playing) this._syncPosition().catch(logError);
            return GLib.SOURCE_CONTINUE;
        });
    }

    onHide() {
        super.onHide();
        this._ctx.sys.stop();
        this._ctx.perf.stop();
        this._prog.setPlaying(false);
        this._cover.setPlaying(false);
        if (this._t) GLib.source_remove(this._t);
        this._t = 0;
    }

    destroy() {
        this.onHide();
        this._dead = true;
        for (const [obj, id] of this._ids) obj.disconnect(id);
        super.destroy();
    }
}
