// Paints the single Caelestia surface (bar + border + open panels) with the blob shader.
// The pipeline draws straight into the stage: no offscreen texture, and only the boxes the
// surface can touch, so windows redrawing in the middle of the screen cost nothing here.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Mtk from 'gi://Mtk';
import {DECLARATIONS, FRAGMENT, UNIFORMS, packUniforms, paintRegions} from '../lib/blob.js';
import {backend, floatArray} from '../lib/compat.js';

let _pipeline = null;

function pipeline() {
    if (!_pipeline) {
        const ctx = backend().get_cogl_context();
        _pipeline = Cogl.Pipeline.new(ctx);
        _pipeline.set_layer_null_texture(0);    // gives the fragment stage its texture coordinates
        // Cogl turns blending off for pipelines it believes are opaque; the shader ignores this colour
        const hint = new Cogl.Color();
        hint.init_from_4f(0, 0, 0, 0.5);
        _pipeline.set_color(hint);
        _pipeline.add_snippet(Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, DECLARATIONS, FRAGMENT));
    }
    return _pipeline;
}

export function dropPipeline() {
    _pipeline = null;
}

export const Surface = GObject.registerClass(class PastelSurface extends Clutter.Actor {
    /** `bar` is the width of the left edge: the bar's on the main monitor, the border's elsewhere. */
    _init({bar, ...params} = {}) {
        super._init({name: 'pastelSurface', reactive: false, ...params});
        this._bar = bar;
        this._rects = [];
        this._color = [0, 0, 0, 1];
        this._regions = null;
        this._pipe = pipeline().copy();
        this._setUniforms = floatArray(this._pipe, 'pdU', UNIFORMS);
    }

    /** Monitor changed size: everything is stale. */
    reset() {
        this._regions = null;
        this.queue_redraw();
    }

    setColor(rgba) {
        this._color = rgba;
        this.queue_redraw();
    }

    /** New blob rects: repaints only what moved. */
    setRects(rects) {
        const key = JSON.stringify(rects);
        if (key === this._key) return;
        this._key = key;
        const old = this._rects;
        this._rects = rects;
        this._regions = null;
        const all = [...old, ...rects];
        if (!all.length) return;
        // joins reach past a panel by the smoothing radius and nudge the border next to it
        const m = 48;
        const x1 = Math.max(0, Math.min(...all.map(r => r.x)) - m), y1 = Math.max(0, Math.min(...all.map(r => r.y)) - m);
        const x2 = Math.min(this.width, Math.max(...all.map(r => r.x + r.w)) + m), y2 = Math.min(this.height, Math.max(...all.map(r => r.y + r.h)) + m);
        this.queue_redraw_with_clip(new Mtk.Rectangle({x: Math.floor(x1), y: Math.floor(y1),
            width: Math.max(1, Math.ceil(x2 - x1)), height: Math.max(1, Math.ceil(y2 - y1))}));
    }

    vfunc_paint_node(root) {
        const W = this.width, H = this.height;
        if (W < 1 || H < 1) return;
        const u = packUniforms({W, H, rects: this._rects, color: this._color, bar: this._bar, opacity: this.get_paint_opacity() / 255});
        this._setUniforms(u);
        const node = Clutter.PipelineNode.new(this._pipe);
        this._regions ??= paintRegions(W, H, this._rects, this._bar);
        for (const [x1, y1, x2, y2] of this._regions)
            node.add_texture_rectangle(new Clutter.ActorBox({x1, y1, x2, y2}), x1 / W, y1 / H, x2 / W, y2 / H);
        root.add_child(node);
    }
});
