// The app launcher on the bottom border (modules/launcher): results grow upwards from the search
// field; ">" switches to commands, "> calc" to the calculator and "> scheme" to the colour themes.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {THEME_ORDER, PASTEL_NAMES} from '../lib/tokens.js';
import {calc} from '../lib/calc.js';
import {icon, text, row, col, materialIcon} from './kit.js';

const {CENTER, FILL} = Clutter.ActorAlign;
const ITEM_W = 600, ITEM_H = 57, GAP = 8, MAX = 7, PAD = 16;

export class Launcher {
    constructor(ctx) {
        this._ctx = ctx;
        this._items = [];
        this._sel = 0;
        this.actor = col(PAD, {width: ITEM_W + PAD * 2, style: `spacing: ${PAD}px; padding: ${PAD}px ${PAD}px 6px ${PAD}px;`});
        this._area = new St.Widget({width: ITEM_W, clip_to_allocation: true});
        this._hl = new St.Widget({style_class: 'pd-highlight', width: ITEM_W, height: ITEM_H});
        this._list = new St.Widget({width: ITEM_W});
        this._area.add_child(this._hl);
        this._area.add_child(this._list);
        this._none = row(12, {width: ITEM_W, visible: false, style: 'spacing: 12px; padding: 16px;'});
        this._none.add_child(new St.Widget({x_expand: true}));
        this._none.add_child(icon('manage_search', 44, 'onSurfaceVariant'));
        const msg = col(0, {y_align: CENTER});
        msg.add_child(text('No results', 'body-l', 'onSurfaceVariant'));
        msg.add_child(text('Try searching for something else', 'body-m', 'onSurfaceVariant'));
        this._none.add_child(msg);
        this._none.add_child(new St.Widget({x_expand: true}));
        this.actor.add_child(this._area);
        this.actor.add_child(this._none);
        this.entry = new St.Entry({style_class: 'pd-search', hint_text: 'Type “>” for commands', can_focus: true, x_expand: true,
            primary_icon: new St.Icon({gicon: materialIcon('search'), icon_size: 22})});
        this.actor.add_child(this.entry);
        this.entry.clutter_text.connect('text-changed', () => this._query());
        this.entry.clutter_text.connect('activate', () => this._activate(this._sel));
        this._area.reactive = true;
        this._area.connect('scroll-event', (_a, ev) => {
            const d = {[Clutter.ScrollDirection.UP]: -1, [Clutter.ScrollDirection.DOWN]: 1}[ev.get_scroll_direction()];
            if (d) this._select(this._sel + d);
            return Clutter.EVENT_STOP;
        });
        this._query();
    }

    // ── results ──
    _apps(q) {
        const sys = Shell.AppSystem.get_default();
        const usage = Shell.AppUsage.get_default();
        const byUse = (a, b) => usage.compare(a.get_id(), b.get_id());
        let apps;
        if (q) {
            const seen = new Set();
            apps = [];
            for (const group of Shell.AppSystem.search(q)) {
                apps.push(...group.filter(id => !seen.has(id) && seen.add(id)).map(id => sys.lookup_app(id)).filter(a => a?.get_app_info()?.should_show()).sort(byUse));
            }
            // a name that starts with the query beats one that merely mentions it
            const starts = a => (a.get_name().toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1);
            apps.sort((a, b) => starts(a) - starts(b));
        } else {
            apps = sys.get_installed().filter(i => i.should_show()).map(i => sys.lookup_app(i.get_id())).filter(Boolean)
                .sort((a, b) => byUse(a, b) || a.get_name().localeCompare(b.get_name()));
        }
        return apps.map(a => ({title: a.get_name(), sub: a.get_description() || a.get_app_info()?.get_generic_name?.() || a.get_name(),
            icon: () => a.create_icon_texture(33), run: () => a.open_new_window(-1)}));
    }

    _commands(q) {
        const sys = SystemActions.getDefault();
        const fillIn = s => () => {
            this.entry.text = s;
            this.entry.clutter_text.set_cursor_position(-1);
            return true;    // stay open
        };
        const iface = this._ctx.interfaceSettings;
        return [
            ['calculate', 'Calculator', 'Do simple maths', fillIn('>calc ')],
            ['palette', 'Scheme', 'Change the colour theme', fillIn('>scheme ')],
            ['light_mode', 'Light', 'Switch apps to light mode', () => iface.set_string('color-scheme', 'default')],
            ['dark_mode', 'Dark', 'Switch apps to dark mode', () => iface.set_string('color-scheme', 'prefer-dark')],
            ['power_settings_new', 'Shutdown', 'Shut down the system', () => sys.activatePowerOff()],
            ['cached', 'Reboot', 'Restart the system', () => sys.activateRestart()],
            ['logout', 'Logout', 'Log out of this session', () => sys.activateLogout()],
            ['lock', 'Lock', 'Lock the screen', () => sys.activateLockScreen()],
            ['bedtime', 'Sleep', 'Suspend', () => sys.activateSuspend()],
            ['settings', 'Settings', 'Open settings', () => this._ctx.launchSettings()],
        ].filter(([, t, d]) => `${t} ${d}`.toLowerCase().includes(q)).map(([i, title, sub, run]) => ({title, sub, icon: () => icon(i, 28), run}));
    }

    _schemes(q) {
        const theme = this._ctx.theme;
        const cap = s => s[0].toUpperCase() + s.slice(1);
        const mk = (kind, v, cur) => ({title: cap(v), sub: `${kind}${cur === v ? ' · current' : ''}`,
            icon: () => icon(cur === v ? 'check' : 'palette', 28, 'primary'), run: () => theme.choose(kind === 'Theme' ? 'variant' : 'accent', v)});
        return [...THEME_ORDER.map(v => mk('Theme', v, theme.variant)), ...PASTEL_NAMES.map(v => mk('Accent', v, theme.accent))]
            .filter(i => `${i.title} ${i.sub}`.toLowerCase().includes(q));
    }

    _query() {
        const raw = this.entry.text;
        const q = raw.trim();
        if (/^>\s*calc\s/i.test(raw)) {
            const expr = raw.replace(/^>\s*calc\s+/i, '');
            const v = calc(expr);
            const shown = v === null ? null : String(Number(v.toPrecision(12)));
            this._items = [{title: shown ?? (expr.trim() ? 'Not a calculation yet' : 'Type a calculation'), sub: shown === null ? 'For example 12 * (3 + 4)' : 'Enter copies the result',
                icon: () => icon('calculate', 28), run: () => {
                    if (shown === null) return true;
                    St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, shown);
                    return false;
                }}];
        } else if (/^>\s*scheme\s/i.test(raw)) {
            this._items = this._schemes(raw.replace(/^>\s*scheme\s+/i, '').trim().toLowerCase());
        } else if (q.startsWith('>')) {
            this._items = this._commands(q.slice(1).trim().toLowerCase());
        } else {
            this._items = this._apps(q);
        }
        this._render();
    }

    _render() {
        this._list.destroy_all_children();
        this._rows = new Map();
        this._top = 0;
        const n = Math.min(MAX, this._items.length);
        this._area.height = Math.max(1, n * (ITEM_H + GAP) - GAP);
        this._area.visible = n > 0;
        this._none.visible = n === 0;
        this._sel = 0;
        this._hl.remove_all_transitions();
        this._hl.y = 0;
        this._list.y = 0;
        this._fill();
        this._ctx.shell?.resized('launcher');
    }

    /** Only rows on (or next to) the screen are built. */
    _fill() {
        for (let i = this._top; i < Math.min(this._items.length, this._top + MAX); i++) {
            if (this._rows.has(i)) continue;
            const it = this._items[i];
            const b = new St.Button({style_class: 'pd-row-btn', x: 0, y: i * (ITEM_H + GAP), width: ITEM_W, height: ITEM_H, reactive: true, track_hover: true, accessible_name: it.title});
            const r = row(12, {x_expand: true, x_align: FILL, style: 'spacing: 12px; padding: 8px 12px;'});
            const pic = new St.Bin({width: 36, height: 36, y_align: CENTER});
            pic.set_child(it.icon());
            r.add_child(pic);
            const c = col(0, {x_expand: true, y_align: CENTER});
            c.add_child(text(it.title, 'body-m'));
            c.add_child(text(it.sub, 'body-s', 'onSurfaceVariant'));
            r.add_child(c);
            b.set_child(r);
            b.connect('clicked', () => this._activate(i));
            this._list.add_child(b);
            this._rows.set(i, b);
        }
    }

    _select(i) {
        if (!this._items.length) return;
        this._sel = Math.min(this._items.length - 1, Math.max(0, i));
        if (this._sel < this._top) this._top = this._sel;
        else if (this._sel >= this._top + MAX) this._top = this._sel - MAX + 1;
        this._fill();
        const ease = {duration: 250, mode: Clutter.AnimationMode.EASE_OUT_QUINT};
        this._list.ease({y: -this._top * (ITEM_H + GAP), ...ease});
        this._hl.ease({y: (this._sel - this._top) * (ITEM_H + GAP), ...ease});
    }

    _activate(i) {
        const it = this._items[i];
        if (!it) return;
        try {
            if (it.run() === true) return;
        } catch (e) {
            logError(e, `pastel-drop: launch ${it.title}`);
        }
        this._ctx.shell.set('launcher', false);
    }

    // ── drawer hooks ──
    onOpen() {
        if (this.entry.text) this.entry.text = '';    // runs the query
        else this._query();
    }

    /** The shell holds the keyboard now. */
    focus() {
        this.entry.grab_key_focus();
    }

    onKey(sym) {
        const d = {[Clutter.KEY_Down]: 1, [Clutter.KEY_Tab]: 1, [Clutter.KEY_Up]: -1, [Clutter.KEY_ISO_Left_Tab]: -1}[sym];
        if (!d) return false;
        this._select(this._sel + d);
        return true;
    }

    get titles() {
        return this._items.map(i => i.title);
    }

    destroy() {
        this.actor.destroy();
    }
}
