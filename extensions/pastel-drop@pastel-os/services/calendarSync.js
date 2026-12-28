// Calendar sync beyond GNOME Online Accounts: ICS feeds by URL (e.g. a Google
// Calendar "secret iCal address"), local .ics files, and any *.ics dropped into
// ~/.local/share/pastel-os/calendars/ (the same feed pattern as Agents jobs —
// vdirsyncer/khal can sync a real CalDAV/Google account into that folder).
// Masters are cached as JSON so the drawer works offline and starts instantly.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup';
import {Emitter} from '../lib/emitter.js';
import {readTextOr, listDir} from '../lib/fs.js';
import {parseICS, expandEvents} from '../lib/ics.js';

Gio._promisify(Soup.Session.prototype, 'send_async', 'send_finish');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_async', 'replace_contents_finish');

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export class CalendarSync extends Emitter {
    constructor({settings, cachePath, feedDir}) {
        super();
        this._settings = settings;
        this._cachePath = cachePath;
        this._feedDir = feedDir;
        this._session = new Soup.Session({timeout: 20, user_agent: 'pastel-drop/calendar-sync'});
        this._bySource = new Map();
        this._masters = [];
        this._signature = '';
        this._busy = false;
        this._destroyed = false;
        this._timer = 0;
        this._debounce = 0;
        this._monitor = null;
        this._settingIds = ['changed::calendar-urls', 'changed::calendar-files',
            'changed::calendar-refresh-minutes', 'changed::calendar-sync-enabled']
            .map(sig => settings.connect(sig, () => this._restart()));
        this._loadCache();
    }

    get enabled() {
        try {
            return this._settings.get_boolean('calendar-sync-enabled');
        } catch {
            return true;
        }
    }

    /** Concrete events overlapping [start, end) Dates, in the stock event shape. */
    getEvents(start, end) {
        if (!this.enabled || !this._masters.length) return [];
        try {
            return expandEvents(this._masters, start.getTime(), end.getTime());
        } catch (e) {
            log(`[pastel-drop] calendar expand failed: ${e.message}`);
            return [];
        }
    }

    start() {
        GLib.mkdir_with_parents(this._feedDir, 0o755);
        GLib.mkdir_with_parents(GLib.path_get_dirname(this._cachePath), 0o755);
        try {
            this._monitor = Gio.File.new_for_path(this._feedDir)
                .monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._monitor.connect('changed', () => this._scheduleRefresh(false));
        } catch (e) {
            log(`[pastel-drop] calendar feed watch failed: ${e.message}`);
        }
        this._restart();
    }

    _restart() {
        if (this._destroyed) return;
        if (this._timer) GLib.source_remove(this._timer);
        this._timer = 0;
        if (!this.enabled) return;
        const minutes = Math.max(1, this._settings.get_int('calendar-refresh-minutes') || 15);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, minutes * 60_000, () => {
            this._refresh(true);
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh(true);
        if (this._masters.length) this.emit('changed');
    }

    _scheduleRefresh(urls) {
        if (this._debounce || this._destroyed) return;
        this._debounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._debounce = 0;
            this._refresh(urls);
            return GLib.SOURCE_REMOVE;
        });
    }

    sources() {
        const urls = this.enabled ? (this._settings.get_strv('calendar-urls') ?? []) : [];
        const files = this.enabled ? (this._settings.get_strv('calendar-files') ?? []) : [];
        return [
            ...urls.filter(Boolean).map(url => ({id: `url:${url}`, url})),
            ...files.filter(Boolean).map(path => ({id: `file:${path}`, path})),
        ];
    }

    async _feedSources() {
        try {
            const names = await listDir(this._feedDir);
            return names.filter(n => n.toLowerCase().endsWith('.ics'))
                .map(n => ({id: `feed:${n}`, path: GLib.build_filenamev([this._feedDir, n])}));
        } catch {
            return [];
        }
    }

    async _loadCache() {
        const text = await readTextOr(this._cachePath, null);
        if (!text || this._destroyed) return;
        try {
            const data = JSON.parse(text);
            for (const [id, masters] of Object.entries(data.sources ?? {}))
                this._bySource.set(id, masters);
            this._recompute();
        } catch (e) {
            log(`[pastel-drop] calendar cache unreadable: ${e.message}`);
        }
    }

    async _saveCache() {
        try {
            const obj = {fetchedAt: Date.now(), sources: Object.fromEntries(this._bySource)};
            await Gio.File.new_for_path(this._cachePath).replace_contents_async(
                GLib.Bytes.new(encoder.encode(JSON.stringify(obj))), null, false,
                Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            log(`[pastel-drop] calendar cache write failed: ${e.message}`);
        }
    }

    _recompute() {
        this._masters = [...this._bySource.values()].flat();
        const sig = this._masters.map(m => `${m.uid}@${m.startMs}`).sort().join('|');
        const changed = sig !== this._signature;
        this._signature = sig;
        return changed;
    }

    async _fetchUrl(url) {
        const message = Soup.Message.new('GET', url);
        if (!message) throw new Error(`bad URL ${url}`);
        const stream = await this._session.send_async(message, GLib.PRIORITY_DEFAULT, null);
        const status = message.get_status();
        if (status < 200 || status >= 300) throw new Error(`HTTP ${status} for ${url}`);
        const chunks = [];
        for (;;) {
            const bytes = await stream.read_bytes_async(65536, GLib.PRIORITY_DEFAULT, null);
            if (!bytes || bytes.get_size() === 0) break;
            chunks.push(bytes.get_data());
        }
        const total = chunks.reduce((n, c) => n + c.length, 0);
        const all = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) {
            all.set(c, off);
            off += c.length;
        }
        return decoder.decode(all);
    }

    async _refresh(withUrls) {
        if (this._busy || this._destroyed || !this.enabled) return;
        this._busy = true;
        try {
            const sources = [...(withUrls ? this.sources() : []), ...(await this._feedSources())];
            const seen = new Set();
            let fetched = false;
            for (const src of sources) {
                seen.add(src.id);
                try {
                    const text = src.url ? await this._fetchUrl(src.url) : await readTextOr(src.path, null);
                    if (text == null) throw new Error(`unreadable ${src.path}`);
                    this._bySource.set(src.id, parseICS(text, src.id));
                    fetched = true;
                } catch (e) {
                    log(`[pastel-drop] calendar source ${src.id} failed: ${e.message}`);
                }
                if (this._destroyed) return;
            }
            // Drop sources that are no longer configured/found.
            for (const id of [...this._bySource.keys()])
                if (!seen.has(id)) this._bySource.delete(id);
            if (this._recompute()) this.emit('changed');
            if (fetched) await this._saveCache();
        } finally {
            this._busy = false;
        }
    }

    destroy() {
        this._destroyed = true;
        if (this._timer) GLib.source_remove(this._timer);
        if (this._debounce) GLib.source_remove(this._debounce);
        this._timer = this._debounce = 0;
        this._monitor?.cancel();
        this._monitor = null;
        this._session.abort();
        for (const id of this._settingIds) this._settings.disconnect(id);
        this._settingIds = [];
    }
}
