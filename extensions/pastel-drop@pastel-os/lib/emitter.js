export class Emitter {
    constructor() {
        this._handlers = new Map();
        this._next = 0;
    }

    connect(name, fn) {
        const id = ++this._next;
        if (!this._handlers.has(name)) this._handlers.set(name, new Map());
        this._handlers.get(name).set(id, fn);
        return id;
    }

    disconnect(id) {
        for (const m of this._handlers.values()) m.delete(id);
    }

    emit(name, ...args) {
        const m = this._handlers.get(name);
        if (!m) return;
        for (const fn of [...m.values()]) {
            try {
                fn(...args);
            } catch (e) {
                logError(e, `emitter ${name}`);
            }
        }
    }
}
