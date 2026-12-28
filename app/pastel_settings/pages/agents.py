"""Agents: manage running AI agent sessions and the jobs feed, and set safeguards.

Two places hold agent settings:
  ~/.config/pastel-os/agents.json  resource limits, enforced by Pastel Shell in the shell for any agent CLI
  ~/.claude/settings.json          Claude Code permission rules (deny / ask / allow), read by new sessions
"""
import json
import os
import shutil
import signal
import time

from gi.repository import Adw, Gio, GLib, GObject, Gtk

from .. import gs
from .. import widgets as W
from ..widgets import Page

HOME = os.path.expanduser('~')
CONFIG = os.path.join(GLib.get_user_config_dir(), 'pastel-os', 'agents.json')
EVENTS = os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'agent-guard.jsonl')
JOBS = os.path.join(GLib.get_user_data_dir(), 'pastel-os', 'jobs')
CLAUDE = os.path.join(HOME, '.claude', 'settings.json')
CLK = os.sysconf('SC_CLK_TCK')
PAGE_KB = os.sysconf('SC_PAGE_SIZE') // 1024

GUARD_DEFAULTS = {'enabled': False, 'action': 'notify', 'maxMemoryMb': 4096, 'maxRuntimeMin': 0,
                  'maxCpuPct': 0, 'cpuSustainSec': 120, 'maxSessions': 0}
STATUS_COLOR = {'running': 'mint', 'queued': 'lavender', 'failed': 'coral', 'done': 'sky'}


# ── shared config (same shape as lib/agentConfig.js in Pastel Shell) ─────────────
def load_config():
    try:
        with open(CONFIG) as f:
            raw = json.load(f)
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    g = raw.get('guard') if isinstance(raw.get('guard'), dict) else {}
    names = [n.strip()[:15] for n in raw.get('processNames', []) if isinstance(n, str) and n.strip()] \
        if isinstance(raw.get('processNames'), list) else []
    return {**raw, 'processNames': names or ['claude'], 'guard': {**GUARD_DEFAULTS, **g}}


def save_config(cfg):
    os.makedirs(os.path.dirname(CONFIG), exist_ok=True)
    tmp = CONFIG + '.tmp'
    with open(tmp, 'w') as f:
        json.dump(cfg, f, indent=2)
    os.replace(tmp, CONFIG)


def drop_enabled():
    s = gs.get('org.gnome.shell')
    return bool(s) and 'pastel-drop@pastel-os' in s.get_strv('enabled-extensions')


# ── /proc ───────────────────────────────────────────────────────────────────────
def scan(names):
    uid = os.getuid()
    try:
        uptime = float(open('/proc/uptime').read().split()[0])
    except OSError:
        return []
    out = []
    for pid in os.listdir('/proc'):
        if not pid.isdigit():
            continue
        base = f'/proc/{pid}'
        try:
            comm = open(f'{base}/comm').read().strip()
            if comm not in names or os.stat(base).st_uid != uid:
                continue
            stat = open(f'{base}/stat').read()
            f = stat[stat.rindex(')') + 2:].split()
            try:
                cwd = os.readlink(f'{base}/cwd')
            except OSError:
                cwd = ''
            out.append({'pid': int(pid), 'name': comm, 'cwd': cwd, 'state': f[0],
                        'ticks': int(f[11]) + int(f[12]),
                        'uptime': max(0, uptime - int(f[19]) / CLK),
                        'rss_kb': int(f[21]) * PAGE_KB})
        except (OSError, ValueError, IndexError):
            continue  # exited mid-read
    return sorted(out, key=lambda s: -s['uptime'])


def short(path):
    return '~' + path[len(HOME):] if path.startswith(HOME) else path


def dur(sec):
    sec = int(sec)
    if sec < 60:
        return f'{sec}s'
    if sec < 3600:
        return f'{sec // 60}m'
    if sec < 86400:
        return f'{sec // 3600}h {sec % 3600 // 60}m'
    return f'{sec // 86400}d {sec % 86400 // 3600}h'


def mb(kb):
    return f'{kb / 1048576:.1f} GB' if kb >= 1048576 else f'{kb // 1024} MB'


def load_jobs():
    jobs = []
    try:
        names = [n for n in os.listdir(JOBS) if n.endswith('.json') and not n.startswith('.')]
    except OSError:
        return []
    now = time.time()
    for n in names:
        try:
            with open(os.path.join(JOBS, n)) as f:
                j = json.load(f)
            if not isinstance(j, dict) or not j.get('id'):
                continue
            u = j.get('updated')
            if isinstance(u, (int, float)):
                u = u / 1000 if u > 1e11 else u
            elif isinstance(u, str):
                try:
                    from datetime import datetime
                    u = datetime.fromisoformat(u.replace('Z', '+00:00')).timestamp()
                except ValueError:
                    u = None
            j['_file'] = n
            j['_age'] = now - u if u else None
            j['_stale'] = j.get('status') == 'running' and j['_age'] is not None and j['_age'] > 600
            jobs.append(j)
        except (OSError, ValueError):
            continue
    order = {'running': 0, 'queued': 1, 'failed': 2, 'done': 3}
    return sorted(jobs, key=lambda j: (order.get(j.get('status'), 4), j['_age'] or 0))


def _clear(container):
    c = container.get_first_child()
    while c:
        n = c.get_next_sibling()
        container.remove(c)
        c = n


def _confirm(parent, heading, body, verb, cb, destructive=True):
    d = Adw.AlertDialog(heading=heading, body=body)
    d.add_response('cancel', 'Cancel')
    d.add_response('ok', verb)
    d.set_response_appearance('ok', Adw.ResponseAppearance.DESTRUCTIVE if destructive else Adw.ResponseAppearance.SUGGESTED)
    d.connect('response', lambda _d, r: r == 'ok' and cb())
    d.present(parent)


class _Live:
    """Polls while the page is on screen."""
    interval = 2000

    def _start_polling(self, widget):
        self._poll = 0
        widget.connect('map', lambda *_: self._resume())
        widget.connect('unmap', lambda *_: self._pause())

    def _resume(self):
        if not self._poll:
            self.tick()
            self._poll = GLib.timeout_add(self.interval, lambda: (self.tick(), True)[1])

    def _pause(self):
        if self._poll:
            GLib.source_remove(self._poll)
            self._poll = 0


# ── Agents ──────────────────────────────────────────────────────────────────────
class AgentsPage(_Live, Page):
    id = 'agents'
    title = 'Agents'
    icon = 'system-run-symbolic'
    color = 'sky'
    category = 'ai'
    blurb = 'Running AI agents, what they are working on, and their jobs'
    keywords = 'agents, ai, claude, claude code, sessions, pause, resume, stop, kill, jobs, automation, processes, coding agent'

    def build(self, c):
        self.cfg = load_config()
        self._prev = {}
        self._prev_at = 0
        self._sig = None

        self.stats = W.box(False, 10)
        self.s_live = W.stat('Running', 0, 'mint')
        self.s_paused = W.stat('Paused', 0, 'lemon')
        self.s_jobs = W.stat('Jobs active', 0, 'sky')
        self.s_failed = W.stat('Jobs failed', 0, 'coral')
        for s in (self.s_live, self.s_paused, self.s_jobs, self.s_failed):
            self.stats.append(s)
        c.append(self.stats)

        btns = W.box(False, 6)
        btns.append(W.button('Pause all', self._pause_all, icon='media-playback-pause-symbolic'))
        btns.append(W.button('Resume all', self._resume_all, icon='media-playback-start-symbolic'))
        self.g_sessions = W.group('Sessions', 'Every agent process running as you. Pausing freezes it instantly '
                                  '(nothing is lost); resume picks up exactly where it stopped.', btns)
        c.append(self.g_sessions)
        self.empty = W.action_row('No agents running', 'Start one in a terminal and it shows up here.',
                                  icon='system-run-symbolic', color='lavender')
        self.rows = {}

        clear = W.button('Clear finished', self._clear_finished, icon='edit-clear-all-symbolic')
        self.g_jobs = W.group('Jobs feed', 'Long-running work reported by agents and scripts. Shown in the '
                              'Pastel Shell Agents tab too.', clear)
        c.append(self.g_jobs)
        self.job_rows = []
        self._job_sig = None

        g = W.group('Detection')
        names = W.entry_row('Agent process names (comma separated)', ', '.join(self.cfg['processNames']),
                            on_apply=self._set_names)
        g.add(names)
        g.add(W.info_row('Jobs folder', short(JOBS), copy=True))
        ex = W.action_row('Report a job', 'Write {"id", "title", "status": queued|running|done|failed, '
                          '"progress": 0–1, "updated": unix time} to <jobs folder>/<id>.json',
                          icon='document-edit-symbolic', color='sky')
        ex.set_subtitle_lines(0)
        g.add(ex)
        c.append(g)
        self._start_polling(self.content)

    # sessions
    def tick(self):
        now = time.monotonic()
        sessions = scan(self.cfg['processNames'])
        dt = now - self._prev_at if self._prev_at else 0
        for s in sessions:
            p = self._prev.get(s['pid'])
            s['cpu'] = max(0.0, 100 * (s['ticks'] - p) / CLK / dt) if p is not None and dt > 0 else None
        self._prev = {s['pid']: s['ticks'] for s in sessions}
        self._prev_at = now

        sig = tuple((s['pid'], s['state'] in 'Tt') for s in sessions)
        if sig != self._sig:
            self._sig = sig
            for r in list(self.rows.values()) + [self.empty]:
                if r.get_parent():
                    self.g_sessions.remove(r)
            self.rows = {}
            if not sessions:
                self.g_sessions.add(self.empty)
            for s in sessions:
                self.rows[s['pid']] = self._session_row(s)
                self.g_sessions.add(self.rows[s['pid']])
        for s in sessions:
            r = self.rows.get(s['pid'])
            if r:
                cpu = '–' if s['cpu'] is None else f"{s['cpu']:.0f}% CPU"
                r.set_subtitle(GLib.markup_escape_text(
                    f"{short(s['cwd']) or '?'} · {s['name']} {s['pid']} · up {dur(s['uptime'])} · {cpu} · {mb(s['rss_kb'])}"))
        paused = sum(1 for s in sessions if s['state'] in 'Tt')
        self.s_live.value_label.set_label(str(len(sessions) - paused))
        self.s_paused.value_label.set_label(str(paused))
        self._tick_jobs()

    def _session_row(self, s):
        stopped = s['state'] in 'Tt'
        name = os.path.basename(s['cwd'].rstrip('/')) or s['name']
        r = Adw.ActionRow(title=GLib.markup_escape_text(name + ('  ·  paused' if stopped else '')))
        r.add_prefix(W.dot('lemon' if stopped else 'mint'))
        pid = s['pid']
        if stopped:
            r.add_suffix(W.button(None, lambda: self._signal(pid, signal.SIGCONT, 'Resumed'),
                                  icon='media-playback-start-symbolic', tooltip='Resume'))
        else:
            r.add_suffix(W.button(None, lambda: self._signal(pid, signal.SIGSTOP, 'Paused'),
                                  icon='media-playback-pause-symbolic', tooltip='Pause'))
        if s['cwd']:
            r.add_suffix(W.button(None, lambda: Gio.AppInfo.launch_default_for_uri(GLib.filename_to_uri(s['cwd']), None),
                                  icon='folder-open-symbolic', tooltip='Open project folder'))
        r.add_suffix(W.button(None, lambda: self._stop(s, name), icon='process-stop-symbolic', tooltip='Stop'))
        return r

    def _signal(self, pid, sig, what):
        try:
            os.kill(pid, sig)
            self.toast(f'{what} {pid}')
        except ProcessLookupError:
            self.toast('That agent already exited')
        except PermissionError:
            self.toast('Not allowed to signal that process')
        self._sig = None
        GLib.timeout_add(150, lambda: (self.tick(), False)[1])

    def _stop(self, s, name):
        def go():
            # a paused process can't handle SIGTERM until it runs again
            if s['state'] in 'Tt':
                try:
                    os.kill(s['pid'], signal.SIGCONT)
                except OSError:
                    pass
            self._signal(s['pid'], signal.SIGTERM, 'Stopped')
        _confirm(self.app.window, f'Stop {name}?',
                 'The agent is asked to exit. Unsaved conversation state in that session may be lost.', 'Stop', go)

    def _each(self, sig, want_stopped, verb):
        n = 0
        for s in scan(self.cfg['processNames']):
            if (s['state'] in 'Tt') == want_stopped:
                try:
                    os.kill(s['pid'], sig)
                    n += 1
                except OSError:
                    pass
        self.toast(f'{verb} {n} agent{"s" if n != 1 else ""}' if n else 'Nothing to do')
        self._sig = None
        GLib.timeout_add(150, lambda: (self.tick(), False)[1])

    def _pause_all(self):
        self._each(signal.SIGSTOP, False, 'Paused')

    def _resume_all(self):
        self._each(signal.SIGCONT, True, 'Resumed')

    def _set_names(self, text):
        names = [n.strip()[:15] for n in text.split(',') if n.strip()]
        cfg = load_config()
        cfg['processNames'] = names or ['claude']
        save_config(cfg)
        self.cfg = cfg
        self._sig = None
        self.toast('Watching: ' + ', '.join(cfg['processNames']))
        self.tick()

    # jobs
    def _tick_jobs(self):
        jobs = load_jobs()
        active = sum(1 for j in jobs if j.get('status') in ('running', 'queued') and not j['_stale'])
        self.s_jobs.value_label.set_label(str(active))
        self.s_failed.value_label.set_label(str(sum(1 for j in jobs if j.get('status') == 'failed')))
        sig = tuple((j['_file'], j.get('status'), j.get('progress'), j['_stale'], j.get('title')) for j in jobs)
        if sig == self._job_sig:
            return
        self._job_sig = sig
        for r in self.job_rows:
            self.g_jobs.remove(r)
        self.job_rows = []
        if not jobs:
            self.job_rows.append(W.action_row('No jobs reported', 'Nothing has written to the jobs folder yet.'))
        for j in jobs[:30]:
            status = 'stale' if j['_stale'] else j.get('status', '?')
            sub = ' · '.join(x for x in [j.get('agent', ''),
                                         f"updated {dur(j['_age'])} ago" if j['_age'] is not None else ''] if x)
            r = W.action_row(str(j.get('title') or j['id']), sub or None)
            r.add_prefix(W.dot('lemon' if j['_stale'] else STATUS_COLOR.get(status, 'lavender')))
            if isinstance(j.get('progress'), (int, float)) and status == 'running':
                lb = Gtk.LevelBar(value=max(0, min(1, j['progress'])), valign=Gtk.Align.CENTER, width_request=110)
                r.add_suffix(lb)
            r.add_suffix(W.chip(status.upper(), 'lemon' if j['_stale'] else STATUS_COLOR.get(status, 'lavender')))
            r.add_suffix(W.button(None, lambda f=j['_file']: self._rm_job(f), icon='user-trash-symbolic', tooltip='Remove'))
            self.job_rows.append(r)
        for r in self.job_rows:
            self.g_jobs.add(r)

    def _rm_job(self, fname):
        try:
            os.remove(os.path.join(JOBS, fname))
        except OSError as e:
            self.toast(str(e))
        self._tick_jobs()

    def _clear_finished(self):
        n = 0
        for j in load_jobs():
            if j.get('status') in ('done', 'failed') or j['_stale']:
                try:
                    os.remove(os.path.join(JOBS, j['_file']))
                    n += 1
                except OSError:
                    pass
        self.toast(f'Cleared {n} job{"s" if n != 1 else ""}')
        self._tick_jobs()


# ── Claude Code settings ────────────────────────────────────────────────────────
PERMISSION_MODES = [
    ('', 'Not set'),
    ('manual', 'Ask for everything'),
    ('acceptEdits', 'Auto-accept file edits'),
    ('plan', 'Plan only (read, no changes)'),
    ('auto', 'Auto (classifier decides)'),
    ('dontAsk', "Don't ask (deny what isn't allowed)"),
    ('bypassPermissions', 'Bypass all permission checks'),
]

PRESETS = [
    ('deny', 'Block destructive deletes', 'rm -rf, dd, mkfs, shred',
     ['Bash(rm -rf:*)', 'Bash(rm -fr:*)', 'Bash(dd:*)', 'Bash(mkfs:*)', 'Bash(shred:*)']),
    ('deny', 'Protect git history', 'force push, hard reset, git clean',
     ['Bash(git push --force:*)', 'Bash(git push -f:*)', 'Bash(git reset --hard:*)', 'Bash(git clean:*)']),
    ('deny', 'No root', 'sudo, su, pkexec, doas',
     ['Bash(sudo:*)', 'Bash(su:*)', 'Bash(pkexec:*)', 'Bash(doas:*)']),
    ('deny', 'Keep secrets unreadable', '.env files, ~/.ssh, ~/.aws, ~/.gnupg, GitHub CLI tokens',
     ['Read(**/.env)', 'Read(**/.env.*)', 'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.gnupg/**)',
      'Read(~/.config/gh/**)']),
    ('deny', 'Protect shell & SSH config', '~/.bashrc, ~/.zshrc, ~/.profile, ~/.ssh',
     ['Edit(~/.bashrc)', 'Edit(~/.zshrc)', 'Edit(~/.profile)', 'Edit(~/.ssh/**)']),
    ('ask', 'Ask before pushing', 'any git push needs your OK', ['Bash(git push:*)']),
    ('ask', 'Ask before going online', 'web fetches and searches need your OK', ['WebFetch', 'WebSearch']),
]


def claude_read():
    try:
        with open(CLAUDE) as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def claude_update(fn):
    """Re-read, apply fn(settings), write atomically. Backs up the original once."""
    d = claude_read()
    fn(d)
    perms = d.get('permissions')
    if isinstance(perms, dict):
        for k in ('allow', 'ask', 'deny'):
            if k in perms and not perms[k]:
                del perms[k]
        if not perms:
            del d['permissions']
    os.makedirs(os.path.dirname(CLAUDE), exist_ok=True)
    bak = CLAUDE + '.pastel-backup'
    if os.path.exists(CLAUDE) and not os.path.exists(bak):
        shutil.copy2(CLAUDE, bak)
    tmp = CLAUDE + '.pastel-tmp'
    with open(tmp, 'w') as f:
        json.dump(d, f, indent=2)
        f.write('\n')
    os.replace(tmp, CLAUDE)


def _perms(d):
    p = d.get('permissions')
    if not isinstance(p, dict):
        p = d['permissions'] = {}
    return p


def _rules(d, kind):
    p = d.get('permissions') if isinstance(d.get('permissions'), dict) else {}
    r = p.get(kind)
    return [x for x in r if isinstance(x, str)] if isinstance(r, list) else []


# ── Safeguards ──────────────────────────────────────────────────────────────────
class SafeguardsPage(Page):
    id = 'safeguards'
    title = 'Agent Safeguards'
    icon = 'security-high-symbolic'
    color = 'coral'
    category = 'ai'
    blurb = 'Limits and permission rules that keep agents from doing damage'
    keywords = ('safeguards, guard rails, limits, permissions, deny, allow, ask, claude code, memory limit, cpu limit, '
                'runtime, kill switch, secrets, sudo, force push, rm -rf, bypass permissions, agent safety')

    def build(self, c):
        self._limits(c)
        self._events(c)
        if os.path.isdir(os.path.dirname(CLAUDE)):
            self._claude(c)
        else:
            g = W.group('Claude Code')
            g.add(W.unavailable_row('Permission rules', 'Claude Code is not set up for this user (~/.claude missing)'))
            c.append(g)

    # resource limits
    def _limits(self, c):
        cfg = load_config()
        gd = cfg['guard']
        g = W.group('Resource limits', 'Applies to every agent listed on the Agents page. Enforced by Pastel Shell '
                    'in the background, even with this window closed. 0 turns a limit off.')
        if not drop_enabled():
            warn = W.action_row('Pastel Shell is not running', 'Limits are saved but nothing enforces them until '
                                'Pastel Shell is enabled.', icon='dialog-warning-symbolic', color='peach')
            g.add(warn)

        def setter(key, cast=int):
            def f(v):
                cfg2 = load_config()
                cfg2['guard'][key] = cast(v)
                save_config(cfg2)
            return f

        on = Adw.SwitchRow(title='Enforce limits', active=gd['enabled'],
                           subtitle='Watch agents every few seconds and act when one crosses a line')
        on.connect('notify::active', lambda r, _p: setter('enabled', bool)(r.get_active()))
        g.add(on)

        actions = [('notify', 'Notify me'), ('pause', 'Pause the agent'), ('stop', 'Stop the agent')]
        act = Adw.ComboRow(title='When a limit is hit', model=Gtk.StringList.new([a[1] for a in actions]),
                           subtitle='Paused agents can be resumed from the Agents page')
        act.set_selected(next((i for i, a in enumerate(actions) if a[0] == gd['action']), 0))
        act.connect('notify::selected', lambda r, _p: setter('action', str)(actions[r.get_selected()][0]))
        g.add(act)

        def spin(title, key, lo, hi, step, sub):
            r = Adw.SpinRow(title=title, subtitle=sub, adjustment=Gtk.Adjustment(
                lower=lo, upper=hi, step_increment=step, page_increment=step * 10, value=gd[key]))
            r.connect('notify::value', lambda r, _p: setter(key)(r.get_value()))
            on.bind_property('active', r, 'sensitive', GObject.BindingFlags.DEFAULT)
            r.set_sensitive(gd['enabled'])
            g.add(r)

        spin('Memory per agent (MB)', 'maxMemoryMb', 0, 131072, 256, 'Resident memory of one agent process')
        spin('Run time per agent (minutes)', 'maxRuntimeMin', 0, 10080, 15, 'How long one session may stay open')
        spin('CPU per agent (%)', 'maxCpuPct', 0, 6400, 10, '100% is one full core')
        spin('…sustained for (seconds)', 'cpuSustainSec', 10, 3600, 10, 'Short bursts under this are ignored')
        spin('Agents at once', 'maxSessions', 0, 64, 1, 'Newest agents over the limit get the action')
        act.set_sensitive(gd['enabled'])
        on.bind_property('active', act, 'sensitive', GObject.BindingFlags.DEFAULT)
        c.append(g)

    def _events(self, c):
        try:
            with open(EVENTS) as f:
                lines = f.readlines()[-8:]
        except OSError:
            lines = []
        evs = []
        for line in reversed(lines):
            try:
                evs.append(json.loads(line))
            except ValueError:
                pass
        clear = W.button('Clear', self._clear_events, icon='edit-clear-all-symbolic') if evs else None
        g = W.group('Recent safeguard actions', None, clear)
        if not evs:
            g.add(W.action_row('Nothing yet', 'When a limit trips, it is listed here.'))
        color = {'notify': 'sky', 'pause': 'lemon', 'stop': 'coral'}
        for e in evs:
            when = e.get('t', '')[:16].replace('T', ' ')
            r = W.action_row(f"{e.get('name', 'agent')} · {short(e.get('cwd', ''))}",
                             f"{when} · {e.get('detail', '')}")
            r.add_suffix(W.chip(e.get('action', '?').upper(), color.get(e.get('action'), 'lavender')))
            g.add(r)
        c.append(g)

    def _clear_events(self):
        try:
            os.remove(EVENTS)
        except OSError:
            pass
        self.refresh()

    # Claude Code
    def _claude(self, c):
        d = claude_read()
        perms = d.get('permissions') if isinstance(d.get('permissions'), dict) else {}
        g = W.group('Claude Code permissions', f'Saved to {short(CLAUDE)} (the original is backed up once to '
                    'settings.json.pastel-backup). New sessions pick changes up; deny always wins over allow.')
        cur = perms.get('defaultMode', '')
        modes = PERMISSION_MODES if any(m[0] == cur for m in PERMISSION_MODES) else PERMISSION_MODES + [(cur, cur)]
        mode = Adw.ComboRow(title='Starting permission mode', model=Gtk.StringList.new([m[1] for m in modes]))
        mode.set_selected(next(i for i, m in enumerate(modes) if m[0] == cur))

        def set_mode(r, _p):
            v = modes[r.get_selected()][0]

            def fn(d):
                p = _perms(d)
                if v:
                    p['defaultMode'] = v
                else:
                    p.pop('defaultMode', None)
            claude_update(fn)
            self.toast('Starting mode saved')
        mode.connect('notify::selected', set_mode)
        g.add(mode)

        lock = Adw.SwitchRow(title='Never allow bypass mode',
                             subtitle='Removes "bypass permissions" even when asked for on the command line',
                             active=perms.get('disableBypassPermissionsMode') == 'disable')

        def set_lock(r, _p):
            def fn(d):
                p = _perms(d)
                if r.get_active():
                    p['disableBypassPermissionsMode'] = 'disable'
                else:
                    p.pop('disableBypassPermissionsMode', None)
            claude_update(fn)
        lock.connect('notify::active', set_lock)
        g.add(lock)
        c.append(g)

        g = W.group('Guard rails', 'One switch per common risk. Each adds a set of rules below.')
        for kind, title, sub, rules in PRESETS:
            have = set(_rules(d, kind))
            r = Adw.SwitchRow(title=GLib.markup_escape_text(title),
                              subtitle=GLib.markup_escape_text(f"{'Blocks' if kind == 'deny' else 'Asks first'}: {sub}"),
                              active=all(x in have for x in rules))
            r.add_prefix(W.icon_chip('action-unavailable-symbolic' if kind == 'deny' else 'dialog-question-symbolic',
                                     'coral' if kind == 'deny' else 'lemon'))
            r.connect('notify::active', lambda row, _p, k=kind, rs=rules: self._preset(k, rs, row.get_active()))
            g.add(r)
        c.append(g)

        g = W.group('Custom rules', 'Tool(pattern) — e.g. Bash(npm run test:*), Read(./secrets/**), WebFetch(domain:github.com)')
        for kind, title, color, sub in [('deny', 'Blocked', 'coral', 'Never allowed'),
                                        ('ask', 'Ask first', 'lemon', 'Always prompts'),
                                        ('allow', 'Allowed', 'mint', 'Runs without asking')]:
            rules = _rules(d, kind)
            ex = Adw.ExpanderRow(title=title, subtitle=f'{sub} · {len(rules)} rule{"s" if len(rules) != 1 else ""}')
            ex.add_prefix(W.dot(color))
            for rule in rules:
                rr = Adw.ActionRow(title=GLib.markup_escape_text(rule), css_classes=['monospace'])
                rr.add_suffix(W.button(None, lambda k=kind, x=rule: self._edit_rule(k, x, False),
                                       icon='list-remove-symbolic', tooltip='Remove'))
                ex.add_row(rr)
            add = W.entry_row('Add a rule', on_apply=lambda t, k=kind: self._edit_rule(k, t.strip(), True))
            ex.add_row(add)
            g.add(ex)
        c.append(g)

        hooks = d.get('hooks') if isinstance(d.get('hooks'), dict) else {}
        g = W.group('Hooks', 'Commands Claude Code runs on events (read only here; edit with /hooks in Claude Code).')
        if not hooks:
            g.add(W.action_row('No hooks configured'))
        for ev, entries in hooks.items():
            cmds = [h.get('command', '') for e in entries if isinstance(e, dict)
                    for h in e.get('hooks', []) if isinstance(h, dict)]
            for cmd in cmds or ['(empty)']:
                g.add(W.info_row(ev, short(cmd)))
        c.append(g)

    def _preset(self, kind, rules, on):
        def fn(d):
            p = _perms(d)
            cur = [x for x in p.get(kind, []) if isinstance(x, str)] if isinstance(p.get(kind), list) else []
            if on:
                cur += [r for r in rules if r not in cur]
            else:
                cur = [r for r in cur if r not in rules]
            p[kind] = cur
        claude_update(fn)
        self.toast('Rules saved')
        GLib.idle_add(lambda: (self.refresh(), False)[1])

    def _edit_rule(self, kind, rule, add):
        if not rule:
            return

        def fn(d):
            p = _perms(d)
            cur = [x for x in p.get(kind, []) if isinstance(x, str)] if isinstance(p.get(kind), list) else []
            if add and rule not in cur:
                cur.append(rule)
            elif not add:
                cur = [r for r in cur if r != rule]
            p[kind] = cur
        claude_update(fn)
        self.toast(('Added ' if add else 'Removed ') + rule)
        GLib.idle_add(lambda: (self.refresh(), False)[1])
