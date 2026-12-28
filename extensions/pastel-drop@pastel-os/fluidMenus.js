// Gives the top-right Quick Settings (and its power submenu) the drop's fluid motion:
// a spring grow from the indicator corner instead of the stock fade. Instance override only.
import Clutter from 'gi://Clutter';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import {springTo, stopSpring, animationsEnabled} from './lib/motion.js';
import {mute} from './lib/compat.js';

const PA = BoxPointer.PopupAnimation;
const OPEN = {stiffness: 240, damping: 22};
const CLOSE = {stiffness: 520, damping: 46};

export function makeFluid(menu, {pivotX = 1, pivotY = 0} = {}) {
    const bp = menu._boxPointer ?? menu.actor;
    const proto = BoxPointer.BoxPointer.prototype;
    menu.box?.add_style_class_name?.('pd-fluid');

    bp.open = function (animate, onComplete) {
        if (!(animate & PA.FULL) || !animationsEnabled())
            return proto.open.call(this, animate, onComplete);
        this.remove_all_transitions();
        stopSpring(this);
        mute(this, '_muteKeys', false);
        this.set_pivot_point(pivotX, pivotY);
        this.opacity = 0;
        this.scale_x = 0.82;
        this.scale_y = 0.62;
        this.translation_y = -8;
        this.show();
        // opacity on a fast ease; geometry on the spring (it may overshoot a hair)
        this.ease({opacity: 255, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        springTo(this, {scale_x: 1, scale_y: 1, translation_y: 0}, {config: OPEN, onDone: () => {
            mute(this, '_muteInput', false);
            onComplete?.();
        }});
        return undefined;
    };

    bp.close = function (animate, onComplete) {
        if (!this.visible) return undefined;
        if (!(animate & PA.FULL) || !animationsEnabled())
            return proto.close.call(this, animate, onComplete);
        mute(this, '_muteInput', true);
        mute(this, '_muteKeys', true);
        this.remove_all_transitions();
        this.ease({opacity: 0, duration: 130, delay: 30, mode: Clutter.AnimationMode.EASE_IN_QUAD});
        springTo(this, {scale_x: 0.9, scale_y: 0.78, translation_y: -6}, {config: CLOSE, onDone: () => {
            this.hide();
            this.opacity = 0;
            this.scale_x = this.scale_y = 1;
            this.translation_y = 0;
            onComplete?.();
        }});
        return undefined;
    };

    return () => {
        stopSpring(bp);
        delete bp.open;
        delete bp.close;
        bp.scale_x = bp.scale_y = 1;
        bp.translation_y = 0;
        menu.box?.remove_style_class_name?.('pd-fluid');
    };
}
