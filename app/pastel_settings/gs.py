"""GSettings lookup that also finds the Pastel OS extension schemas."""
import os

from gi.repository import Gio, GLib

EXT_DIR = os.path.join(GLib.get_user_data_dir(), 'gnome-shell', 'extensions')
_cache = {}


def _sources():
    """Extension folders first: copies in glib-2.0/schemas go stale when an extension gains settings."""
    here = os.path.join(os.path.dirname(__file__), '..', '..', 'extensions')
    exts = ('sqsy-theme@pastel-os', 'pastel-drop@pastel-os', 'dash-to-dock@micxgx.gmail.com', 'blur-my-shell@aunetx')
    dirs = [os.path.join(EXT_DIR, ext, 'schemas') for ext in exts]
    dirs += [os.path.join(here, ext, 'schemas') for ext in exts[:2]]
    dirs.append(os.path.join(GLib.get_user_data_dir(), 'glib-2.0', 'schemas'))
    default = Gio.SettingsSchemaSource.get_default()
    out = []
    for d in dirs:
        if os.path.exists(os.path.join(d, 'gschemas.compiled')):
            try:
                out.append(Gio.SettingsSchemaSource.new_from_directory(d, default, False))
            except GLib.Error:
                pass
    return [*out, default]


def schema(schema_id):
    for src in _sources():
        s = src.lookup(schema_id, False) if src else None    # this folder only, not its parents
        if s:
            return s
    default = Gio.SettingsSchemaSource.get_default()
    return default.lookup(schema_id, True) if default else None


def get(schema_id, path=None):
    """Gio.Settings or None when the schema isn't installed."""
    key = (schema_id, path)
    if key in _cache:
        return _cache[key]
    s = schema(schema_id)
    st = Gio.Settings.new_full(s, None, path) if s else None
    _cache[key] = st
    return st


def has_key(settings, key):
    return settings is not None and settings.props.settings_schema.has_key(key)
