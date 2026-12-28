import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {THEMES, PASTEL_NAMES} from './tokens.js';
import {buildShellCss} from './shellCss.js';
import {buildGtkCss, installGtkCss, removeGtkCss} from './gtkCss.js';

const VARIANTS = [['dark', 'Dark'], ['light', 'Light'], ['river', 'River'], ['ink', 'Ink']];
const GNOME_ACCENT = {lavender: 'purple', rose: 'pink', mint: 'green', peach: 'orange', sky: 'blue', lemon: 'yellow', coral: 'red'};
const RAINBOW = ['lavender', 'mint', 'sky', 'peach', 'rose', 'lemon', 'coral'];
const cap = s => s[0].toUpperCase() + s.slice(1);

const SqsyToggle = GObject.registerClass(
class SqsyToggle extends QuickMenuToggle {
    _init(settings) {
        super._init({title: 'Sqsy', iconName: 'applications-graphics-symbolic', toggleMode: false});
        this._s = settings;
        this.menu.setHeader('applications-graphics-symbolic', 'Sqsy Theme', 'Variant and accent');
        this._items = new Map();
        for (const [id, name] of VARIANTS) {
            const item = new PopupMenu.PopupMenuItem(name);
            item.connect('activate', () => this._s.set_string('variant', id));
            this.menu.addMenuItem(item);
            this._items.set(id, item);
        }
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Accent'));
        const row = new St.BoxLayout({style: 'spacing: 8px; padding: 6px 12px;', x_expand: true});
        this._swatches = new Map();
        for (const n of PASTEL_NAMES) {
            const [r, g, b] = THEMES.dark.rgb[n];
            const sw = new St.Button({style: `width: 24px; height: 24px; border-radius: 12px; background-color: rgb(${r},${g},${b});`, can_focus: true, accessible_name: n});
            sw.connect('clicked', () => this._s.set_string('accent', n));
            row.add_child(sw);
            this._swatches.set(n, sw);
        }
        const host = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        host.add_child(row);
        this.menu.addMenuItem(host);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Pastel Settings…', () => {
            try {
                GLib.spawn_command_line_async('pastel-settings --page appearance');
            } catch (e) {
                logError(e);
            }
        });
        // clicking the toggle body cycles variants
        this.connect('clicked', () => {
            const i = VARIANTS.findIndex(v => v[0] === this._s.get_string('variant'));
            this._s.set_string('variant', VARIANTS[(i + 1) % VARIANTS.length][0]);
        });
        this._s.connectObject('changed', () => this._sync(), this);
        this._sync();
    }

    _sync() {
        const v = this._s.get_string('variant');
        const a = this._s.get_string('accent');
        this.subtitle = `${VARIANTS.find(x => x[0] === v)?.[1] ?? v} · ${cap(a)}`;
        this.checked = true;
        for (const [id, item] of this._items) item.setOrnament(id === v ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);
        for (const [n, sw] of this._swatches) {
            const [r, g, b] = THEMES.dark.rgb[n];
            sw.style = `width: 24px; height: 24px; border-radius: 12px; background-color: rgb(${r},${g},${b});${n === a ? ' border: 3px solid white;' : ''}`;
        }
    }
});

const SqsyIndicator = GObject.registerClass(
class SqsyIndicator extends SystemIndicator {
    _init(settings) {
        super._init();
        this.quickSettingsItems.push(new SqsyToggle(settings));
    }

    destroy() {
        this.quickSettingsItems.forEach(i => i.destroy());
        super.destroy();
    }
});

export default class SqsyTheme extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._n = 0;
        this._cache = GLib.build_filenamev([GLib.get_user_cache_dir(), 'sqsy-theme']);
        GLib.mkdir_with_parents(this._cache, 0o755);
        this._settings.connectObject('changed', (_s, key) => this._apply(key), this);
        this._apply(null);
        this._syncToggle();
        // tag quick toggles with a pastel each (St has no :nth-child)
        this._grid = Main.panel.statusArea.quickSettings.menu._grid;
        this._grid?.connectObject('child-added', () => this._tagToggles(), 'child-removed', () => this._tagToggles(), this);
        Main.panel.statusArea.quickSettings.menu.connectObject('open-state-changed', (_m, open) => open && this._tagToggles(), this);
        this._tagToggles();
        log('[sqsy] ready');
    }

    _apply(key) {
        if (key === 'quick-toggle') {
            this._syncToggle();
            return;
        }
        const s = this._settings;
        const variant = THEMES[s.get_string('variant')] ? s.get_string('variant') : 'river';
        const accent = s.get_string('accent');
        const t = THEMES[variant];
        const css = buildShellCss(t, {
            accent, panelOpacity: s.get_double('panel-opacity'), popupOpacity: s.get_double('popup-opacity'),
            rainbow: s.get_boolean('rainbow-toggles'),
        });
        const path = GLib.build_filenamev([this._cache, `sqsy-${variant}-${this._n++}.css`]);
        GLib.file_set_contents(path, css);
        const file = Gio.File.new_for_path(path);
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        try {
            theme.load_stylesheet(file);
        } catch (e) {
            logError(e, 'sqsy: stylesheet rejected');
            return;
        }
        this._unload();
        this._file = file;

        if (s.get_boolean('sync-color-scheme')) {
            const scheme = variant === 'light' ? 'default' : 'prefer-dark';
            if (this._iface.get_string('color-scheme') !== scheme) this._iface.set_string('color-scheme', scheme);
            try {
                if (this._iface.settings_schema.has_key('accent-color') && this._iface.get_string('accent-color') !== GNOME_ACCENT[accent])
                    this._iface.set_string('accent-color', GNOME_ACCENT[accent]);
            } catch {}
        }
        if (s.get_boolean('gtk-theming')) installGtkCss(gtk3 => buildGtkCss(t, accent, gtk3));
        else if (key === 'gtk-theming') removeGtkCss();
    }

    _tagToggles() {
        if (!this._grid) return;
        let i = 0;
        for (const child of this._grid.get_children()) {
            if (!(child instanceof St.Widget)) continue;
            RAINBOW.forEach(c => child.remove_style_class_name(`sqsy-c-${c}`));
            if (!this._settings) continue;
            const isToggle = child.has_style_class_name?.('quick-toggle') || child.has_style_class_name?.('quick-toggle-has-menu');
            if (isToggle && child.visible) child.add_style_class_name(`sqsy-c-${RAINBOW[i++ % RAINBOW.length]}`);
        }
    }

    _syncToggle() {
        this._indicator?.destroy();
        this._indicator = null;
        if (!this._settings.get_boolean('quick-toggle')) return;
        this._indicator = new SqsyIndicator(this._settings);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    _unload() {
        if (!this._file) return;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._file);
        try {
            this._file.delete(null);
        } catch {}
        this._file = null;
    }

    disable() {
        // Disabled on the lock screen too: keep GTK colours then, so apps don't flip on every lock.
        this._settings.disconnectObject(this);
        this._grid?.disconnectObject(this);
        Main.panel.statusArea.quickSettings.menu.disconnectObject(this);
        const s = this._settings;
        this._settings = null;
        this._tagToggles();
        this._settings = s;
        this._grid = null;
        this._indicator?.destroy();
        this._indicator = null;
        this._unload();
        if (!Main.sessionMode.isLocked && this._settings.get_boolean('gtk-theming') && Main.sessionMode.currentMode === 'user')
            removeGtkCss();
        this._settings = null;
        this._iface = null;
    }
}
