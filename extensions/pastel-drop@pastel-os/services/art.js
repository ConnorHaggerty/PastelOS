// Cover art as a local file. Players hand out file:// or http(s):// addresses; remote ones (Spotify's
// covers, for example) are fetched once and kept in the cache folder.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';

const KEEP = 40, MAX_BYTES = 8 * 1024 * 1024;

export class ArtCache {
    constructor(dir) {
        this._dir = dir;
        GLib.mkdir_with_parents(dir, 0o755);
        this._session = new Soup.Session({timeout: 15, user_agent: 'pastel-shell'});
        this._cancel = new Gio.Cancellable();
        this._busy = new Map();
        this._prune();
    }

    /** Path of the picture, or null when there is none or it can't be fetched. */
    async get(url) {
        if (!url) return null;
        if (url.startsWith('file://')) {
            const path = Gio.File.new_for_uri(url).get_path();
            return path && GLib.file_test(path, GLib.FileTest.EXISTS) ? path : null;
        }
        if (!/^https?:\/\//.test(url)) return null;
        const path = GLib.build_filenamev([this._dir, GLib.compute_checksum_for_string(GLib.ChecksumType.SHA256, url, -1)]);
        if (GLib.file_test(path, GLib.FileTest.EXISTS)) return path;
        if (!this._busy.has(url)) this._busy.set(url, this._fetch(url, path).finally(() => this._busy.delete(url)));
        return this._busy.get(url);
    }

    _fetch(url, path) {
        return new Promise(ok => {
            const msg = Soup.Message.new('GET', url);
            if (!msg) {
                ok(null);
                return;
            }
            this._session.send_and_read_async(msg, GLib.PRIORITY_LOW, this._cancel, (s, res) => {
                try {
                    const bytes = s.send_and_read_finish(res);
                    const type = msg.get_response_headers().get_content_type()[0] ?? '';
                    if (msg.get_status() !== Soup.Status.OK || !type.startsWith('image/') || bytes.get_size() > MAX_BYTES) throw new Error(`HTTP ${msg.get_status()} ${type}`);
                    GLib.file_set_contents(path, bytes.get_data());
                    ok(path);
                } catch (e) {
                    if (!this._cancel.is_cancelled()) log(`[pastel-drop] cover art: ${e.message}`);
                    ok(null);
                }
            });
        });
    }

    _prune() {
        try {
            const en = Gio.File.new_for_path(this._dir).enumerate_children('standard::name,time::modified', Gio.FileQueryInfoFlags.NONE, null);
            const files = [];
            for (let i = en.next_file(null); i; i = en.next_file(null)) files.push([i.get_attribute_uint64('time::modified'), en.get_child(i)]);
            files.sort((a, b) => b[0] - a[0]).slice(KEEP).forEach(([, f]) => f.delete(null));
        } catch (e) {
            logError(e, 'pastel-drop: cover cache');
        }
    }

    destroy() {
        this._cancel.cancel();
        this._session.abort();
    }
}
