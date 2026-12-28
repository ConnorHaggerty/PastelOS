import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'enumerate_children_async', 'enumerate_children_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async', 'next_files_finish');

const decoder = new TextDecoder();

export async function readText(path) {
    const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);
    return decoder.decode(bytes);
}

export async function readTextOr(path, fallback = null) {
    try {
        return await readText(path);
    } catch {
        return fallback;
    }
}

export async function listDir(path) {
    const en = await Gio.File.new_for_path(path).enumerate_children_async(
        'standard::name', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null);
    const names = [];
    for (;;) {
        const infos = await en.next_files_async(64, GLib.PRIORITY_DEFAULT, null);
        if (infos.length === 0) break;
        for (const info of infos) names.push(info.get_name());
    }
    return names;
}
