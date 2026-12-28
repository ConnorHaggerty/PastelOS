// Live check of the Open-Meteo service — run by hand: gjs -m devtools/test-weather.js "London"
import GLib from 'gi://GLib';
import {Weather} from '../extensions/pastel-drop@pastel-os/services/weather.js';

const values = {'weather-location': ARGV[0] ?? '', 'weather-units': 'celsius'};
const settings = {get_string: k => values[k], connect: () => 1, disconnect() {}};
const loop = new GLib.MainLoop(null, false);
const w = new Weather(settings);
w.connect('changed', () => {
    print(w.configured ? w.error ?? `${w.city}: ${w.format(w.now.temp)} ${w.now.text}, ${w.now.days.length} days, icon ${w.now.icon}` : 'no place set: nothing requested');
    loop.quit();
});
GLib.timeout_add_seconds(0, 20, () => loop.quit());
if (values['weather-location']) loop.run();
w.destroy();
