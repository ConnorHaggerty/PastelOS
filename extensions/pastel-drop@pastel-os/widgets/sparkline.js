import Cairo from 'gi://cairo';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import {animationsEnabled, driveValue} from '../lib/motion.js';

export class Sparkline {
    constructor({color = 'sky', height = 34, capacity = 60, theme}) {
        this._theme = theme;
        this._color = color;
        this._cap = capacity;
        this.data = [];
        this.reveal = 1;
        this.actor = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true, height});
        this._area = new St.DrawingArea({x_expand: true, y_expand: true});
        this._driver = new St.Widget({width: 0, height: 0});
        this.actor.add_child(this._area);
        this.actor.add_child(this._driver);
        this._area.connect('repaint', a => this._paint(a));
        const id = theme.connect('changed', () => this._area.queue_repaint());
        this.actor.connect('destroy', () => theme.disconnect(id));
    }

    setData(values) {
        this.data = values;
        this._area.queue_repaint();
    }

    // draw-in: the line is revealed left to right
    playReveal(duration = 900) {
        if (!this.actor.mapped || !animationsEnabled()) {
            this.reveal = 1;
            this._area.queue_repaint();
            return;
        }
        this.reveal = 0;
        driveValue(this._driver, {duration}, p => {
            this.reveal = p;
            this._area.queue_repaint();
        });
    }

    _paint(area) {
        const [w, h] = area.get_surface_size();
        const cr = area.get_context();
        const n = this.data.length;
        if (n >= 2) {
            const [r, g, b] = this._theme.tokens.rgb[this._color];
            const step = w / (this._cap - 1);
            const xs = this.data.map((_, i) => w - (n - 1 - i) * step);
            const ys = this.data.map(v => h - 2 - (Math.max(0, Math.min(100, v)) / 100) * (h - 4));
            cr.rectangle(0, 0, w * this.reveal, h);
            cr.clip();
            cr.moveTo(xs[0], h);
            xs.forEach((x, i) => cr.lineTo(x, ys[i]));
            cr.lineTo(xs[n - 1], h);
            cr.closePath();
            cr.setSourceRGBA(r / 255, g / 255, b / 255, 0.18);
            cr.fill();
            cr.setLineWidth(1.5);
            cr.setLineJoin(Cairo.LineJoin.ROUND);
            cr.moveTo(xs[0], ys[0]);
            for (let i = 1; i < n; i++) cr.lineTo(xs[i], ys[i]);
            cr.setSourceRGBA(r / 255, g / 255, b / 255, 1);
            cr.stroke();
        }
        cr.$dispose();
    }
}
