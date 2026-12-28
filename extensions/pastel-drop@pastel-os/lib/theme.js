import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Emitter} from './emitter.js';
import {THEMES, PASTEL_NAMES} from './tokens.js';
import {buildCss} from './styles.js';
import {buildShellStyles} from './shellStyles.js';
import {m3} from './m3.js';
import {surfaceAlpha} from './geometry.js';

/** Looks a schema up in the user's compiled schemas, then beside a sibling extension. */
export function lookupSettings(id, extraDirs = []) {
    const dirs = [
        GLib.build_filenamev([GLib.get_user_data_dir(), 'glib-2.0', 'schemas']),
        ...extraDirs,
    ];
    for (const dir of dirs) {
        try {
            if (!GLib.file_test(GLib.build_filenamev([dir, 'gschemas.compiled']), GLib.FileTest.EXISTS)) continue;
            const src = Gio.SettingsSchemaSource.new_from_directory(dir, Gio.SettingsSchemaSource.get_default(), false);
            const schema = src.lookup(id, true);
            if (schema) return new Gio.Settings({settings_schema: schema});
        } catch (e) {
            logError(e, `pastel-drop: schema ${id} in ${dir}`);
        }
    }
    const def = Gio.SettingsSchemaSource.get_default().lookup(id, true);
    return def ? new Gio.Settings({settings_schema: def}) : null;
}

/** Tracks the Sqsy variant + accent (or the drop's own override) and keeps our stylesheet loaded. */
export class ThemeManager extends Emitter {
    constructor(settings, cacheDir) {
        super();
        this._settings = settings;
        this._dir = cacheDir;
        GLib.mkdir_with_parents(cacheDir, 0o755);
        this._file = null;
        this._n = 0;
        this.glass = false;
        const extDir = GLib.build_filenamev([GLib.get_user_data_dir(), 'gnome-shell', 'extensions', 'sqsy-theme@pastel-os', 'schemas']);
        this._sqsy = lookupSettings('org.gnome.shell.extensions.sqsy', [extDir]);
        this._ids = [];
        this._ids.push([settings, settings.connect('changed', () => this.refresh())]);
        if (this._sqsy) this._ids.push([this._sqsy, this._sqsy.connect('changed', () => this.refresh())]);
        this.refresh();
    }

    get variant() {
        let v = this._settings.get_string('variant');
        if (v === 'auto') v = this._sqsy?.get_string('variant') ?? 'dark';
        return THEMES[v] ? v : 'dark';
    }

    get accent() {
        let a = this._settings.get_string('accent');
        if (a === 'auto') a = this._sqsy?.get_string('accent') ?? 'lavender';
        return PASTEL_NAMES.includes(a) ? a : 'lavender';
    }

    get tokens() {
        // Solid (alpha 1) or tint (0.95) while Blur my Shell isn't blurring the shell.
        return {...THEMES[this.variant], accent: this.accent,
            surfaceAlpha: surfaceAlpha(this._settings.get_string('fallback-opacity'))};
    }

    /** Blur my Shell started or stopped blurring the shell: the surface follows. */
    setGlass(on) {
        if (on === this.glass) return;
        this.glass = on;
        this.refresh();
    }

    /** Picks a theme or accent where it is actually decided: the Sqsy theme if we follow it. */
    choose(key, value) {
        const own = this._settings.get_string(key) !== 'auto' || !this._sqsy;
        (own ? this._settings : this._sqsy).set_string(key, value);
    }

    refresh() {
        const key = `${this.variant}/${this.accent}/${this._settings.get_string('fallback-opacity')}/${this.glass}`;
        if (key === this._key) return;
        const tokens = this.tokens;
        this.m3 = m3(tokens, tokens.accent);
        const path = GLib.build_filenamev([this._dir, `drop-${this.variant}-${this._n++}.css`]);
        GLib.file_set_contents(path, buildCss(tokens, this.glass) + buildShellStyles(tokens, this.glass));
        const file = Gio.File.new_for_path(path);
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        try {
            theme.load_stylesheet(file);
        } catch (e) {
            logError(e, 'pastel-drop: stylesheet rejected');
            file.delete(null);
            return;
        }
        this._unload();
        this._file = file;
        this._key = key;
        this.emit('changed');
    }

    _unload() {
        if (!this._file) return;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._file);
        try {
            this._file.delete(null);
        } catch {}
        this._file = null;
    }

    destroy() {
        for (const [obj, id] of this._ids) obj.disconnect(id);
        this._ids = [];
        this._unload();
    }
}
