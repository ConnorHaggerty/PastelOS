import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {animationsEnabled, driveValue} from '../lib/motion.js';

export class Ring {
    constructor({size = 48, thickness = 6, color = 'mint', theme}) {
        this._theme = theme;
        this._color = color;
        this._thickness = thickness;
        this.value = 0;
        this.actor = new St.Widget({layout_manager: new Clutter.BinLayout(), width: size, height: size});
        this._area = new St.DrawingArea({x_expand: true, y_expand: true});
        this._driver = new St.Widget({width: 0, height: 0});
        this.actor.add_child(this._area);
        this.actor.add_child(this._driver);
        this._area.connect('repaint', a => this._paint(a));
        const id = theme.connect('changed', () => this._area.queue_repaint());
        this.actor.connect('destroy', () => theme.disconnect(id));
    }

    setValue(v, {animate = true, duration = 700} = {}) {
        const to = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
        const from = this.value;
        if (!animate || !this.actor.mapped || !animationsEnabled()) {
            this.value = to;
            this._area.queue_repaint();
            return;
        }
        driveValue(this._driver, {duration}, p => {
            this.value = from + (to - from) * p;
            this._area.queue_repaint();
        });
    }

    _paint(area) {
        const [w, h] = area.get_surface_size();
        const t = this._theme.tokens;
        const cr = area.get_context();
        const cx = w / 2, cy = h / 2, r = Math.min(w, h) / 2 - this._thickness / 2 - 1;
        cr.setLineWidth(this._thickness);
        cr.setLineCap(Cairo.LineCap.ROUND);
        const [gr, gg, gb] = t.grey;
        cr.setSourceRGBA(gr / 255, gg / 255, gb / 255, 0.22);
        cr.arc(cx, cy, r, 0, 2 * Math.PI);
        cr.stroke();
        if (this.value > 0.001) {
            const [cr_, cg, cb] = t.rgb[this._color];
            cr.setSourceRGBA(cr_ / 255, cg / 255, cb / 255, 1);
            cr.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * this.value);
            cr.stroke();
        }
        cr.$dispose();
    }
}
