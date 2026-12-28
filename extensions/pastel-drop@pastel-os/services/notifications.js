// How many notifications are waiting, from GNOME's message tray. Shared by the clock's dot and the sidebar.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Emitter} from '../lib/emitter.js';

export class Notifications extends Emitter {
    constructor() {
        super();
        const changed = () => this.emit('changed');
        const watch = source => source.connectObject('notify::count', changed, this);
        Main.messageTray.getSources().forEach(watch);
        Main.messageTray.connectObject('source-added', (_t, source) => {
            watch(source);
            changed();
        }, 'source-removed', (_t, source) => {
            source.disconnectObject(this);
            changed();
        }, this);
    }

    get count() {
        return Main.messageTray.getSources().reduce((n, s) => n + s.notifications.length, 0);
    }

    destroy() {
        Main.messageTray.disconnectObject(this);
        Main.messageTray.getSources().forEach(s => s.disconnectObject(this));
    }
}
