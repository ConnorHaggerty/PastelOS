// Weather from Open-Meteo, the service Caelestia uses. Nothing is requested until the user types a
// place in settings: Caelestia guesses the location from the IP address, this does not.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';
import {Emitter} from '../lib/emitter.js';
import {parseForecast} from '../lib/weatherParse.js';

const REFRESH_S = 30 * 60;

export class Weather extends Emitter {
    constructor(settings) {
        super();
        this._settings = settings;
        this._session = new Soup.Session({timeout: 15, user_agent: 'pastel-shell'});
        this._cancel = null;
        this._place = null;
        this.now = null;
        this.city = '';
        this.error = null;
        this._id = settings.connect('changed::weather-location', () => {
            this._place = null;
            this.now = null;
            this.refresh();
        });
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, REFRESH_S, () => {
            this.refresh();
            return GLib.SOURCE_CONTINUE;
        });
        this.refresh();
    }

    get configured() {
        return !!this._settings.get_string('weather-location').trim();
    }

    get fahrenheit() {
        return this._settings.get_string('weather-units') === 'fahrenheit';
    }

    format(c) {
        return Number.isFinite(c) ? `${Math.round(this.fahrenheit ? c * 9 / 5 + 32 : c)}°${this.fahrenheit ? 'F' : 'C'}` : '--';
    }

    async refresh() {
        this._cancel?.cancel();
        const cancel = this._cancel = new Gio.Cancellable();
        const query = this._settings.get_string('weather-location').trim();
        if (!query) {
            this.city = '';
            this.emit('changed');
            return;
        }
        try {
            if (this._place?.query !== query) {
                const g = await this._json(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(query)}`, cancel);
                const p = g?.results?.[0];
                if (!p) throw new Error(`no place called “${query}”`);
                this._place = {query, lat: p.latitude, lon: p.longitude, name: p.name};
            }
            const {lat, lon, name} = this._place;
            const j = await this._json(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=7`
                + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m'
                + '&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset', cancel);
            const now = parseForecast(j);
            if (!now) throw new Error('unexpected answer');
            this.now = now;
            this.city = name;
            this.error = null;
        } catch (e) {
            if (cancel.is_cancelled()) return;
            this.error = e.message;
            log(`[pastel-drop] weather: ${e.message}`);
        }
        this.emit('changed');
    }

    _json(url, cancel) {
        const msg = Soup.Message.new('GET', url);
        return new Promise((ok, no) => this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancel, (s, res) => {
            try {
                const bytes = s.send_and_read_finish(res);
                if (msg.get_status() !== Soup.Status.OK) throw new Error(`HTTP ${msg.get_status()}`);
                ok(JSON.parse(new TextDecoder().decode(bytes.get_data())));
            } catch (e) {
                no(e);
            }
        }));
    }

    destroy() {
        GLib.source_remove(this._timer);
        this._settings.disconnect(this._id);
        this._cancel?.cancel();
        this._session.abort();
    }
}
