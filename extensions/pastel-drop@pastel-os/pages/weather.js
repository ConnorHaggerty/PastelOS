// Weather tab, ported from caelestia-dots/shell modules/dashboard/WeatherTab.qml.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Page} from './ui.js';
import {icon, text, row, col, card, fill, iconButton, materialIcon} from '../shell/kit.js';

const {CENTER} = Clutter.ActorAlign;

export class WeatherPage extends Page {
    constructor(ctx) {
        super('weather', 'Weather', 'cloud');
        this._ctx = ctx;
        this._box = col(12, {x_expand: true});
        this.actor.add_child(this._box);
        this._ids = [
            [ctx.weather, ctx.weather.connect('changed', () => this._build())],
            [ctx.settings, ctx.settings.connect('changed::weather-units', () => this._build())],
        ];
        this._build();
    }

    _build() {
        // a place being typed must survive a refresh that lands meanwhile
        if (this._entry?.has_key_focus?.() || this._entry?.clutter_text.has_key_focus()) return;
        const w = this._ctx.weather, n = w.now;
        this._entry = null;
        this._box.destroy_all_children();
        if (!n || this._editing) this._ask();
        else this._show(w, n);
        this._ctx.relayout();
    }

    _ask() {
        const w = this._ctx.weather;
        const loading = w.configured && !w.error && !w.now;
        const c = card('surfaceContainer', 56, 32, {x_expand: true, style: 'border-radius: 56px; padding: 40px; spacing: 12px;'});
        c.add_child(icon(loading ? 'downloading' : 'edit_location_alt', 72, 'secondary'));
        c.add_child(text(loading ? 'Loading…' : 'Where are you?', 'headline-s', 'onSurface', {x_align: CENTER}));
        c.add_child(text(w.error && w.configured ? `Couldn’t get the weather: ${w.error}` : 'Type a town or city. It is sent to open-meteo.com to look up the forecast.',
            'body-m', w.error && w.configured ? 'error' : 'onSurfaceVariant', {x_align: CENTER}));
        this._entry = new St.Entry({style_class: 'pd-search', hint_text: 'Town or city', width: 360, x_align: CENTER, can_focus: true,
            text: this._ctx.settings.get_string('weather-location'), primary_icon: new St.Icon({gicon: materialIcon('search'), icon_size: 22})});
        this._entry.clutter_text.connect('activate', () => {
            const place = this._entry.text.trim();
            this._entry = null;
            this._editing = false;
            global.stage.set_key_focus(null);
            if (place === this._ctx.settings.get_string('weather-location')) this._ctx.weather.refresh();
            else this._ctx.settings.set_string('weather-location', place);
            this._build();
        });
        c.add_child(this._entry);
        this._box.add_child(c);
    }

    _show(w, n) {
        const time = s => (s ? GLib.DateTime.new_from_iso8601(`${s}:00`, GLib.TimeZone.new_local())?.format(this._ctx.clockFormat() === '12h' ? '%-I:%M %p' : '%H:%M') : null) ?? '--';
        const head = row(20, {style: 'spacing: 20px; padding: 0 16px;'});
        const place = col(4);
        const name = row(4);
        name.add_child(text(w.city, 'headline-m'));
        name.add_child(iconButton('edit_location_alt', () => {
            this._editing = true;
            this._build();
        }, {size: 18, pad: 6, label: 'Change place'}));
        place.add_child(name);
        place.add_child(text(new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'}), 'body-s', 'onSurfaceVariant'));
        head.add_child(place);
        head.add_child(fill());
        for (const [i, label, v] of [['wb_twilight', 'Sunrise', n.sunrise], ['bedtime', 'Sunset', n.sunset]]) {
            const r = row(8);
            r.add_child(icon(i, 36, 'tertiary'));
            const c = col(0, {y_align: CENTER});
            c.add_child(text(label, 'body-s', 'onSurfaceVariant'));
            c.add_child(text(time(v), 'body-sb'));
            r.add_child(c);
            head.add_child(r);
        }
        this._box.add_child(head);

        const big = card('surfaceContainer', 56, 4, {x_expand: true, height: 132});
        const mid = row(20, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true});
        mid.add_child(icon(n.icon, 116, 'secondary'));
        const t = col(0, {y_align: CENTER, style: 'spacing: 0;'});
        t.add_child(text(w.format(n.temp), 'display', 'primary', {height: 62}));
        t.add_child(text(n.text, 'body-m', 'onSurfaceVariant', {style: 'margin-left: 4px;'}));
        mid.add_child(t);
        big.add_child(mid);
        this._box.add_child(big);

        const stats = new St.BoxLayout({x_expand: true, style: 'spacing: 12px;'});
        stats.layout_manager.homogeneous = true;
        const wind = w.fahrenheit ? `${Math.round(n.wind * 0.6214)} mph` : `${Math.round(n.wind)} km/h`;
        for (const [i, label, v, role] of [['water_drop', 'Humidity', `${Math.round(n.humidity)}%`, 'secondary'],
            ['thermostat', 'Feels like', w.format(n.feels), 'primary'], ['air', 'Wind', wind, 'tertiary']]) {
            const c = card('surfaceContainer', 12, 0, {x_expand: true, height: 60});
            const r = row(12, {x_align: CENTER, y_align: CENTER, x_expand: true, y_expand: true});
            r.add_child(icon(i, 30, role));
            const l = col(0, {y_align: CENTER});
            l.add_child(text(label, 'body-s', 'onSurface', {opacity: 178}));
            l.add_child(text(v, 'body-sb'));
            r.add_child(l);
            c.add_child(r);
            stats.add_child(c);
        }
        this._box.add_child(stats);

        this._box.add_child(text('7-day forecast', 'body-mb', 'onSurface', {style: 'margin: 12px 0 0 12px;'}));
        const days = new St.BoxLayout({x_expand: true, style: 'spacing: 12px;'});
        days.layout_manager.homogeneous = true;
        n.days.forEach((d, i) => {
            const date = new Date(`${d.date}T12:00`);
            const c = card('surfaceContainer', 16, 12, {x_expand: true, style: 'border-radius: 16px; padding: 12px 4px; spacing: 6px;'});
            c.add_child(text(i === 0 ? 'Today' : date.toLocaleDateString(undefined, {weekday: 'short'}), 'body-mb', 'primary', {x_align: CENTER}));
            c.add_child(text(date.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}), 'body-s', 'onSurfaceVariant', {x_align: CENTER, opacity: 178}));
            c.add_child(icon(d.icon, 38, 'secondary'));
            c.add_child(text(`${w.format(d.min).slice(0, -1)} / ${w.format(d.max).slice(0, -1)}`, 'body-sb', 'tertiary', {x_align: CENTER}));
            days.add_child(c);
        });
        this._box.add_child(days);
    }

    onHide() {
        super.onHide();
        if (this._editing) {
            this._editing = false;
            this._entry = null;
            this._build();
        }
    }

    destroy() {
        for (const [o, id] of this._ids) o.disconnect(id);
        super.destroy();
    }
}
