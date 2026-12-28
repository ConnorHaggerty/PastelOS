// What differs between the GNOME versions we run on (47 to 51). Entries look for the feature
// itself, not a version number, so an older GNOME keeps taking the path it always has.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAJOR = parseInt(Config.PACKAGE_VERSION);

/** Constructor property that stacks a St.BoxLayout: `vertical` until 47, gone in 51; `orientation` since 48. */
export const VERTICAL = GObject.Object.find_property.call(St.BoxLayout, 'orientation')
    ? {orientation: Clutter.Orientation.VERTICAL} : {vertical: true};

/** Opens or closes a popup menu at once. 51 reads this object; before that it counts as "no animation flags". */
export const INSTANT = {animate: false};

/** Clutter.get_default_backend() is gone in 51. */
export const backend = () => global.stage.context?.get_backend() ?? Clutter.get_default_backend();

/** BoxPointer's _muteInput and _muteKeys: flags until 50, event controllers from 51. */
export function mute(boxPointer, field, on) {
    if (typeof boxPointer[field] === 'object') boxPointer[field].enabled = on;
    else boxPointer[field] = on;
}

/**
 * Options for layoutManager.addChrome() and trackChrome(). affectsInputRegion only shaped input
 * under X11; 50 dropped it together with global.set_stage_input_region() and rejects it.
 */
export function chrome({affectsInputRegion, ...params}) {
    return global.set_stage_input_region ? {affectsInputRegion, ...params} : params;
}

/**
 * Silences the overview's own Super key handler; returns what brings it back. It is tied to the
 * overview's controls since 48. In 47 it is a bare handler: the first one, connected at startup.
 */
export function silenceStockSuper(controls) {
    if (MAJOR < 48) {
        const id = GObject.signal_handler_find(global.display, {signalId: 'overlay-key'});
        if (!id) return () => {};
        GObject.signal_handler_block(global.display, id);
        return () => GObject.signal_handler_unblock(global.display, id);
    }
    global.display.disconnectObject(controls);
    return () => global.display.connectObject('overlay-key', () => {
        if (!Main.overview.animationInProgress) Main.overview.toggle();
    }, controls);
}

/** Whether a modal grab really got the keyboard. Until 49 another program could hold it; from 50 a grab is only ever revoked. */
export const hasKeyboard = grab => grab.get_seat_state
    ? (grab.get_seat_state() & Clutter.GrabState.KEYBOARD) !== 0 : !grab.is_revoked();

/**
 * Returns a function that fills `uniform float name[size]` of a pipeline. In 47 set_uniform_float()
 * takes the array for a number and crashes the whole shell, which cannot be probed for, so this one
 * goes by version: there every element is set by itself.
 */
export function floatArray(pipeline, name, size) {
    if (MAJOR >= 48) {
        const loc = pipeline.get_uniform_location(name);
        return values => pipeline.set_uniform_float(loc, 1, size, values);
    }
    const locs = Array.from({length: size}, (_v, i) => pipeline.get_uniform_location(`${name}[${i}]`));
    const last = [];
    return values => locs.forEach((loc, i) => {
        const v = values[i] ?? 0;
        if (v !== last[i]) pipeline.set_uniform_1f(loc, last[i] = v);
    });
}

/**
 * An effect class that runs a fragment snippet after the actor is drawn, with one vec4 uniform
 * set through setVec4(). Shell.GLSLEffect until 50, Clutter.ShaderEffect from 51.
 */
export function fragmentEffect(name, uniform, code) {
    const declarations = `uniform vec4 ${uniform};`;
    if (Shell.GLSLEffect) {
        return GObject.registerClass({GTypeName: name}, class extends Shell.GLSLEffect {
            vfunc_build_pipeline() {
                this.add_glsl_snippet(Cogl.SnippetHook?.FRAGMENT ?? Shell.SnippetHook.FRAGMENT, declarations, code, false);
            }

            setVec4(values) {
                this._loc ??= this.get_uniform_location(uniform);
                this.set_uniform_float(this._loc, 4, values);
                this.queue_repaint();
            }
        });
    }
    return GObject.registerClass({GTypeName: name}, class extends Clutter.ShaderEffect {
        vfunc_get_static_snippet() {
            return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, declarations, code);
        }

        setVec4(values) {
            this.set_uniform_float(uniform, 4, values);
            this.queue_repaint();
        }
    });
}
