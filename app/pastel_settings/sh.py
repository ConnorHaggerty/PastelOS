"""Small, dependable wrappers for running system tools without blocking the UI."""
import json
import os
import shutil
import subprocess
import threading

from gi.repository import GLib


def have(cmd):
    return shutil.which(cmd) is not None


def run_sync(args, timeout=10, input=None):
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=timeout, input=input,
                           env={**os.environ, 'LC_ALL': 'C'})
        return p.returncode, p.stdout, p.stderr
    except Exception as e:  # missing binary, timeout
        return -1, '', str(e)


def run(args, cb=None, timeout=60, input=None):
    """Run in a thread; cb(rc, out, err) is called on the main loop."""
    def work():
        res = run_sync(args, timeout=timeout, input=input)
        if cb:
            GLib.idle_add(lambda: (cb(*res), False)[1])
    threading.Thread(target=work, daemon=True).start()


def in_thread(fn, cb):
    """Run fn() off the main loop, then cb(result) on it."""
    def work():
        try:
            res = fn()
        except Exception as e:
            res = e
        GLib.idle_add(lambda: (cb(res), False)[1])
    threading.Thread(target=work, daemon=True).start()


def run_json(args, cb, timeout=30):
    def done(rc, out, err):
        try:
            cb(json.loads(out) if rc == 0 and out.strip() else None)
        except ValueError:
            cb(None)
    run(args, done, timeout=timeout)


def read(path, default=''):
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return default


def human_bytes(n):
    n = float(n or 0)
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if n < 1024 or unit == 'TB':
            return f'{n:.0f} {unit}' if unit in ('B', 'KB') else f'{n:.1f} {unit}'
        n /= 1024


def root_write(path, content, cb=None):
    """Write a root-owned file through pkexec (polkit asks for the admin password). cb(ok, err)."""
    run(['pkexec', 'tee', path], (lambda rc, out, err: cb(rc == 0, err.strip())) if cb else None,
        timeout=180, input=content)


def root_run(args, cb=None, timeout=600, input=None):
    """Run a command as root through pkexec. cb(rc, out, err)."""
    run(['pkexec'] + list(args), cb, timeout=timeout, input=input)
