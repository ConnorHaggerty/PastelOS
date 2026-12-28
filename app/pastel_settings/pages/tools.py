"""Tools: GNOME's own utilities (System Monitor, Disks, …) in one list, plus the Windows utilities GNOME never
shipped — Event Viewer, Task Scheduler, Environment Variables, Hosts File, Folder Options, Virtual Memory."""
import json
import os
import re
import shlex
from datetime import datetime

from gi.repository import Adw, Gio, GLib, Gtk

from .. import sh
from .. import widgets as W
from ..widgets import Page


def _app_info(desktop_id):
    """Gio.DesktopAppInfo or None (PyGObject raises instead of returning NULL)."""
    try:
        return Gio.DesktopAppInfo.new(desktop_id)
    except TypeError:
        return None

HOME = os.path.expanduser('~')


def _kids(w):
    c = w.get_first_child()
    while c:
        yield c
        c = c.get_next_sibling()


def _clear(w):
    for k in list(_kids(w)):
        w.remove(k)


def _dialog(parent, heading, text, mono=True):
    d = Adw.AlertDialog(heading=heading)
    tv = Gtk.TextView(editable=False, monospace=mono, wrap_mode=Gtk.WrapMode.WORD_CHAR,
                      top_margin=8, bottom_margin=8, left_margin=8, right_margin=8)
    tv.get_buffer().set_text(text)
    sc = Gtk.ScrolledWindow(min_content_height=340, min_content_width=600)
    sc.set_child(tv)
    d.set_extra_child(sc)
    d.add_response('ok', 'Close')
    d.present(parent)


# ── Task Manager ────────────────────────────────────────────────────────────────
# GNOME already ships good apps for these: list them cleanly instead of re-implementing them.
TOOL_APPS = [
    ('Monitoring', [
        ('org.gnome.SystemMonitor', 'System Monitor', 'Processes, CPU, memory, network and file systems — the Task Manager'),
        ('org.gnome.Logs', 'Logs', 'Browse the system journal'),
        ('org.gnome.Usage', 'Usage', 'Which apps use the most power and storage'),
    ]),
    ('Storage', [
        ('org.gnome.DiskUtility', 'Disks', 'Partitions, formatting, SMART health, disk images and benchmarks'),
        ('org.gnome.baobab', 'Disk Usage Analyzer', 'See what is filling up a drive'),
        ('org.gnome.FileRoller', 'Archive Manager', 'Open and create zip, tar and 7z files'),
    ]),
    ('Security & devices', [
        ('org.gnome.seahorse.Application', 'Passwords and Keys', 'Saved passwords, SSH and PGP keys'),
        ('org.gnome.Firmware', 'Firmware', 'Update device firmware (fwupd)'),
        ('org.gnome.Connections', 'Connections', 'Remote desktop to other computers (RDP / VNC)'),
    ]),
    ('Customising', [
        ('org.gnome.tweaks', 'GNOME Tweaks', 'The classic hidden-settings app'),
        ('com.mattjakeman.ExtensionManager', 'Extension Manager', 'Browse and install shell extensions'),
        ('ca.desrt.dconf-editor', 'dconf Editor', 'Every setting key, raw'),
        ('org.gnome.font-viewer', 'Fonts', 'Preview and install fonts'),
        ('org.gnome.Characters', 'Characters', 'Emoji and special characters'),
    ]),
    ('Everything else', [
        ('org.gnome.Software', 'Software', 'Install and update apps'),
        ('org.gnome.Terminal', 'Terminal', 'Command line'),
        ('org.gnome.Ptyxis', 'Ptyxis', 'Command line'),
        ('org.gnome.Settings', 'GNOME Settings', 'The stock settings app (colour profiles, Wacom tablets, adding online accounts)'),
    ]),
]
# apt package to offer when a tool is missing
TOOL_PKGS = {'org.gnome.SystemMonitor': 'gnome-system-monitor', 'org.gnome.DiskUtility': 'gnome-disk-utility',
             'org.gnome.baobab': 'baobab', 'org.gnome.Logs': 'gnome-logs', 'org.gnome.tweaks': 'gnome-tweaks',
             'ca.desrt.dconf-editor': 'dconf-editor', 'org.gnome.Firmware': 'gnome-firmware', 'org.gnome.Usage': 'gnome-usage'}


class SystemToolsPage(Page):
    id = 'systools'
    title = 'System Tools'
    icon = 'applications-utilities-symbolic'
    color = 'peach'
    category = 'tools'
    blurb = 'System Monitor, Disks, Logs and the other GNOME utilities in one list'
    keywords = 'task manager, system monitor, processes, disks, disk management, partitions, format, disk usage, ' \
               'logs, passwords, keys, firmware, dconf editor, tweaks, administrative tools'

    def build(self, c):
        for title, apps in TOOL_APPS:
            g = W.group(title)
            shown = 0
            for app_id, name, desc in apps:
                info = _app_info(app_id + '.desktop')
                if info:
                    r = W.action_row(name, desc, chevron=True, activatable_cb=lambda i=info: self._launch(i))
                    gicon = info.get_icon()
                    if gicon:
                        img = Gtk.Image.new_from_gicon(gicon)
                        img.set_pixel_size(32)
                        r.add_prefix(img)
                    g.add(r)
                    shown += 1
                elif app_id in TOOL_PKGS:
                    r = W.action_row(name, f'{desc} · not installed', icon='list-add-symbolic', color='peach')
                    r.add_suffix(W.button('Install…', lambda pkg=TOOL_PKGS[app_id], n=name: self._install(pkg, n)))
                    g.add(r)
                    shown += 1
            if shown:
                c.append(g)

    def _launch(self, info):
        try:
            info.launch([], None)
        except GLib.Error as e:
            self.toast(e.message[:100])

    def _install(self, pkg, name):
        self.toast(f'Installing {name}…')
        sh.root_run(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', pkg],
                    lambda rc, o, e: (self.toast(f'{name} installed' if rc == 0 else f'Install failed: {(e or o).strip()[-120:]}'),
                                      self.refresh() if rc == 0 else None))


def _can_read_journal():
    import grp
    try:
        mine = {grp.getgrgid(g).gr_name for g in os.getgroups()}
    except KeyError:
        mine = set()
    return os.getuid() == 0 or bool(mine & {'systemd-journal', 'adm', 'wheel'})


# ── Event Viewer ────────────────────────────────────────────────────────────────
PRIO = {0: ('Emergency', 'coral'), 1: ('Alert', 'coral'), 2: ('Critical', 'coral'), 3: ('Error', 'coral'),
        4: ('Warning', 'lemon'), 5: ('Notice', 'sky'), 6: ('Info', 'sky'), 7: ('Debug', 'lavender')}


class EventViewerPage(Page):
    id = 'events'
    title = 'Event Viewer'
    icon = 'dialog-warning-symbolic'
    color = 'lemon'
    category = 'tools'
    blurb = 'System and app logs, filtered to what actually went wrong'
    keywords = 'event viewer, logs, journal, journalctl, errors, warnings, crashes, boot log, system log, diagnostics'

    def build(self, c):
        bar = W.box(False, 8)
        self.level = Gtk.DropDown.new_from_strings(['Errors and worse', 'Warnings and worse', 'Everything (info)'])
        self.boot = Gtk.DropDown.new_from_strings(['This boot', 'Previous boot', 'Last 24 hours'])
        self.scope = Gtk.DropDown.new_from_strings(['System', 'My session'])
        self.q = Gtk.SearchEntry(placeholder_text='Filter by text or app…', hexpand=True)
        for w in (self.level, self.boot, self.scope, self.q):
            bar.append(w)
        bar.append(W.button(None, self.reload, icon='view-refresh-symbolic', tooltip='Reload'))
        c.append(bar)
        self.summary = W.box(False, 10)
        c.append(self.summary)
        self.lb = Gtk.ListBox(css_classes=['boxed-list'], selection_mode=Gtk.SelectionMode.NONE)
        self.lb.set_filter_func(self._filter)
        self.holder = W.box(True, 0)
        c.append(self.holder)
        for w in (self.level, self.boot, self.scope):
            w.connect('notify::selected', lambda *_: self.reload())
        self.q.connect('search-changed', lambda *_: self.lb.invalidate_filter())
        self.reload()

    def reload(self):
        _clear(self.holder)
        self.holder.append(W.loading('Reading the journal…', 44))
        args = ['journalctl', '-o', 'json', '--no-pager', '-n', '600', '-r', '-p', ['err', 'warning', 'info'][self.level.get_selected()]]
        args += [['-b', '0'], ['-b', '-1'], ['--since', '-24h']][self.boot.get_selected()]
        if self.scope.get_selected() == 1:
            args.append('--user')
        sh.run(args, self._got, timeout=60)

    def _got(self, rc, out, err):
        _clear(self.holder)
        self.lb.remove_all()
        _clear(self.summary)
        events = []
        for line in out.splitlines():
            try:
                events.append(json.loads(line))
            except ValueError:
                pass
        counts = {'coral': 0, 'lemon': 0, 'sky': 0}
        for e in events:
            try:
                prio = int(e.get('PRIORITY', 6))
            except ValueError:
                prio = 6
            label, color = PRIO.get(prio, ('Info', 'sky'))
            counts[color if color in counts else 'sky'] += 1
            msg = e.get('MESSAGE', '')
            if isinstance(msg, list):  # binary messages arrive as byte arrays
                msg = bytes(x for x in msg if isinstance(x, int)).decode(errors='replace')
            src = e.get('SYSLOG_IDENTIFIER') or e.get('_COMM') or e.get('_SYSTEMD_UNIT') or 'kernel'
            ts = int(e.get('__REALTIME_TIMESTAMP', 0)) / 1e6
            when = datetime.fromtimestamp(ts).strftime('%b %d %H:%M:%S') if ts else ''
            r = Adw.ActionRow(title=GLib.markup_escape_text(str(msg).splitlines()[0][:160] if msg else '(empty)'),
                              subtitle=GLib.markup_escape_text(f'{when} · {src}'), activatable=True)
            r.add_prefix(W.dot(color))
            r.add_suffix(W.chip(label.upper(), color))
            r.ev = e
            r.text = f'{msg} {src}'.lower()
            r.connect('activated', lambda row: _dialog(self.app.window, row.ev.get('SYSLOG_IDENTIFIER', 'Event'),
                                                       '\n'.join(f'{k}: {v}' for k, v in sorted(row.ev.items()) if not k.startswith('__'))))
            self.lb.append(r)
        self.summary.append(W.stat('Errors', counts['coral'], 'coral'))
        self.summary.append(W.stat('Warnings', counts['lemon'], 'lemon'))
        self.summary.append(W.stat('Info', counts['sky'], 'sky'))
        if self.scope.get_selected() == 0 and not _can_read_journal():
            g = W.group()
            r = W.action_row('You only see your own logs', 'System services and the kernel log need the '
                             'systemd-journal group (takes effect after you sign in again).',
                             icon='dialog-information-symbolic', color='lemon')
            r.add_suffix(W.button('Grant access…', self._grant))
            g.add(r)
            self.holder.append(g)
        if not events:
            self.holder.append(W.label(err.strip()[:200] or 'Nothing logged for this filter. 🎉', 'muted'))
        self.holder.append(self.lb)

    def _grant(self):
        user = GLib.get_user_name()
        sh.root_run(['usermod', '-aG', 'systemd-journal', user],
                    lambda rc, o, e: self.toast('Added — sign out and back in to see system logs' if rc == 0
                                                else (e or 'Cancelled').strip()[:100]))

    def _filter(self, row):
        q = self.q.get_text().lower()
        return not q or q in row.text


# ── Task Scheduler ──────────────────────────────────────────────────────────────
UNIT_DIR = os.path.join(GLib.get_user_config_dir(), 'systemd', 'user')
SCHEDULES = [('hourly', 'Every hour'), ('daily', 'Every day at midnight'), ('*-*-* 09:00', 'Every day at 9:00'),
             ('Mon..Fri *-*-* 09:00', 'Weekdays at 9:00'), ('weekly', 'Every Monday'), ('monthly', 'First of the month'),
             ('*:0/15', 'Every 15 minutes'), ('boot', '5 minutes after I sign in'), ('custom', 'Custom (OnCalendar)…')]


def timer_units(name, command, schedule, description=''):
    svc = (f'[Unit]\nDescription={description or name} (Pastel Task Scheduler)\n\n'
           f'[Service]\nType=oneshot\nExecStart=/bin/sh -c {shlex.quote(command)}\n')
    when = 'OnStartupSec=5min' if schedule == 'boot' else f'OnCalendar={schedule}\nPersistent=true'
    tmr = (f'[Unit]\nDescription={description or name} (Pastel Task Scheduler)\n\n'
           f'[Timer]\n{when}\n\n[Install]\nWantedBy=timers.target\n')
    return svc, tmr


class TaskSchedulerPage(Page):
    id = 'scheduler'
    title = 'Task Scheduler'
    icon = 'alarm-symbolic'
    color = 'peach'
    category = 'tools'
    blurb = 'Run commands on a schedule, see every timer on the system'
    keywords = 'task scheduler, schedule, cron, crontab, timers, systemd timers, run at, recurring, automation, every day'

    def build(self, c):
        g = W.group('My scheduled tasks', 'Created here as systemd user timers. They run while you are signed in '
                    '(missed runs catch up).', W.button('New task…', self._new, icon='list-add-symbolic'))
        self.g_mine = g
        self.mine_rows = []
        c.append(g)
        self.g_sys = W.group('All timers on this PC')
        self.sys_rows = []
        c.append(self.g_sys)
        _, cron, _ = sh.run_sync(['crontab', '-l'])
        lines = [l for l in cron.splitlines() if l.strip() and not l.lstrip().startswith('#')]
        g = W.group('Cron jobs (crontab)', 'Older style schedules. Edit with crontab -e.')
        for l in lines or ['No cron jobs']:
            r = Adw.ActionRow(title=GLib.markup_escape_text(l), css_classes=['monospace'] if lines else [])
            g.add(r)
        c.append(g)
        self.reload()

    def reload(self):
        def got(scope):
            def cb(rc, out, err):
                try:
                    timers = json.loads(out) if rc == 0 else []
                except ValueError:
                    timers = []
                self._show(scope, timers)
            return cb
        sh.run(['systemctl', '--user', 'list-timers', '--all', '--output=json', '--no-pager'], got('user'))
        sh.run(['systemctl', 'list-timers', '--all', '--output=json', '--no-pager'], got('system'))

    def _show(self, scope, timers):
        if scope == 'user':
            for r in self.mine_rows:
                self.g_mine.remove(r)
            self.mine_rows = []
        else:
            for r in self.sys_rows:
                self.g_sys.remove(r)
            self.sys_rows = []
        for t in timers:
            unit = t.get('unit', '')
            nxt, last = t.get('next'), t.get('last')
            fmt = lambda us: datetime.fromtimestamp(us / 1e6).strftime('%a %b %d %H:%M') if us else 'never'
            sub = f"Next: {fmt(nxt)} · Last: {fmt(last)} · runs {t.get('activates', '')}"
            r = W.action_row(unit.removesuffix('.timer'), sub, icon='alarm-symbolic', color='peach' if scope == 'user' else 'lavender')
            if scope == 'user':
                svc = t.get('activates', '')
                r.add_suffix(W.button(None, lambda s=svc: sh.run(['systemctl', '--user', 'start', s],
                                                                 lambda rc, o, e: self.toast('Started' if rc == 0 else e.strip()[:100])),
                                      icon='media-playback-start-symbolic', tooltip='Run now'))
                if unit.startswith('pastel-'):
                    r.add_suffix(W.button(None, lambda u=unit: self._delete(u), icon='user-trash-symbolic', tooltip='Delete'))
                self.mine_rows.append(r)
            else:
                self.sys_rows.append(r)
        if scope == 'user' and not self.mine_rows:
            self.mine_rows.append(W.action_row('No tasks yet', 'Create one to run a command on a schedule.'))
        for r in (self.mine_rows if scope == 'user' else self.sys_rows):
            (self.g_mine if scope == 'user' else self.g_sys).add(r)

    def _new(self):
        d = Adw.AlertDialog(heading='New scheduled task')
        box = W.box(True, 8)
        name = Gtk.Entry(placeholder_text='Name (e.g. backup-notes)')
        cmd = Gtk.Entry(placeholder_text='Command (e.g. rsync -a ~/Notes /mnt/backup/)')
        when = Gtk.DropDown.new_from_strings([s[1] for s in SCHEDULES])
        custom = Gtk.Entry(placeholder_text='OnCalendar, e.g. Sat *-*-* 03:00', visible=False)
        when.connect('notify::selected', lambda *_: custom.set_visible(SCHEDULES[when.get_selected()][0] == 'custom'))
        for w in (name, cmd, when, custom):
            box.append(w)
        d.set_extra_child(box)
        d.add_response('cancel', 'Cancel')
        d.add_response('ok', 'Create')
        d.set_response_appearance('ok', Adw.ResponseAppearance.SUGGESTED)
        d.connect('response', lambda _d, r: r == 'ok' and self._create(
            name.get_text(), cmd.get_text(), SCHEDULES[when.get_selected()][0], custom.get_text()))
        d.present(self.app.window)

    def _create(self, name, command, schedule, custom):
        slug = re.sub(r'[^a-z0-9-]+', '-', name.lower()).strip('-')[:40]
        if not slug or not command.strip():
            return self.toast('A task needs a name and a command')
        if schedule == 'custom':
            schedule = custom.strip()
            rc, _, err = sh.run_sync(['systemd-analyze', 'calendar', schedule])
            if rc != 0:
                return self.toast(f'Schedule not understood: {err.strip()[:80]}')
        svc, tmr = timer_units(name, command.strip(), schedule)
        os.makedirs(UNIT_DIR, exist_ok=True)
        with open(os.path.join(UNIT_DIR, f'pastel-{slug}.service'), 'w') as f:
            f.write(svc)
        with open(os.path.join(UNIT_DIR, f'pastel-{slug}.timer'), 'w') as f:
            f.write(tmr)
        sh.run_sync(['systemctl', '--user', 'daemon-reload'])
        sh.run(['systemctl', '--user', 'enable', '--now', f'pastel-{slug}.timer'],
               lambda rc, o, e: (self.toast(f'Scheduled {name}' if rc == 0 else e.strip()[:120]), self.reload()))

    def _delete(self, unit):
        base = unit.removesuffix('.timer')
        sh.run_sync(['systemctl', '--user', 'disable', '--now', unit])
        for ext in ('.timer', '.service'):
            try:
                os.remove(os.path.join(UNIT_DIR, base + ext))
            except OSError:
                pass
        sh.run_sync(['systemctl', '--user', 'daemon-reload'])
        self.toast(f'Deleted {base}')
        self.reload()


# ── Environment Variables ───────────────────────────────────────────────────────
ENV_FILE = os.path.join(GLib.get_user_config_dir(), 'environment.d', '60-pastel.conf')


def parse_env(text):
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s and not s.startswith('#') and '=' in s:
            k, v = s.split('=', 1)
            out.append((k.strip(), v.strip().strip('"')))
    return out


class EnvVarsPage(Page):
    id = 'envvars'
    title = 'Environment Variables'
    icon = 'utilities-terminal-symbolic'
    color = 'lavender'
    category = 'tools'
    blurb = 'Variables every app you start gets, like PATH and EDITOR'
    keywords = 'environment variables, env, path, editor, system properties, advanced, user variables, set variable'

    def build(self, c):
        self.vars = parse_env(sh.read(ENV_FILE))
        g = W.group('My variables', f'Saved to {ENV_FILE.replace(HOME, "~")}; apps started after your next sign-in '
                    'see them. Use $PATH or ${HOME} to refer to other variables.')
        for k, v in self.vars:
            r = Adw.ActionRow(title=GLib.markup_escape_text(k), subtitle=GLib.markup_escape_text(v), css_classes=['monospace'])
            r.set_subtitle_selectable(True)
            r.add_suffix(W.button(None, lambda k=k: self._remove(k), icon='list-remove-symbolic', tooltip='Remove'))
            g.add(r)
        key = Adw.EntryRow(title='Name')
        val = Adw.EntryRow(title='Value')
        val.add_suffix(W.button('Add', lambda: self._add(key.get_text(), val.get_text())))
        g.add(key)
        g.add(val)
        c.append(g)

        g = W.group('PATH, in search order')
        for p in os.environ.get('PATH', '').split(':'):
            r = Adw.ActionRow(title=GLib.markup_escape_text(p.replace(HOME, '~') or '(empty)'))
            if p and not os.path.isdir(p):
                r.set_subtitle('Folder does not exist')
                r.add_prefix(W.dot('coral'))
            g.add(r)
        c.append(g)

        g = W.group('All variables this app was started with')
        ex = Adw.ExpanderRow(title=f'{len(os.environ)} variables', subtitle='Read only')
        for k in sorted(os.environ):
            if k in ('LS_COLORS',):
                continue
            ex.add_row(W.info_row(k, os.environ[k][:200], copy=True))
        g.add(ex)
        system = parse_env(sh.read('/etc/environment'))
        if system:
            ex2 = Adw.ExpanderRow(title='System-wide (/etc/environment)', subtitle='Read only')
            for k, v in system:
                ex2.add_row(W.info_row(k, v))
            g.add(ex2)
        c.append(g)

    def _save(self):
        os.makedirs(os.path.dirname(ENV_FILE), exist_ok=True)
        with open(ENV_FILE, 'w') as f:
            f.write('# Managed by Pastel Settings → Environment Variables\n')
            for k, v in self.vars:
                f.write(f'{k}="{v}"\n' if (' ' in v and not v.startswith('"')) else f'{k}={v}\n')
        self.refresh()

    def _add(self, k, v):
        k = k.strip()
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]*', k):
            return self.toast('Names use letters, digits and _ and cannot start with a digit')
        self.vars = [(a, b) for a, b in self.vars if a != k] + [(k, v.strip())]
        self._save()
        self.toast(f'{k} saved — sign out and back in to apply')

    def _remove(self, k):
        self.vars = [(a, b) for a, b in self.vars if a != k]
        self._save()


# ── Hosts File ──────────────────────────────────────────────────────────────────
def parse_hosts(text):
    out = []
    for i, line in enumerate(text.splitlines()):
        s = line.split('#', 1)[0].split()
        if len(s) >= 2:
            out.append({'line': i, 'ip': s[0], 'names': s[1:]})
    return out


class HostsPage(Page):
    id = 'hosts'
    title = 'Hosts File'
    icon = 'network-server-symbolic'
    color = 'sky'
    category = 'tools'
    blurb = 'Point names at addresses yourself, or block a site everywhere'
    keywords = 'hosts, /etc/hosts, block website, dns override, local domain, ip address, name resolution'
    SYSTEM = {'localhost', 'ip6-localhost', 'ip6-loopback', 'ip6-allnodes', 'ip6-allrouters'}

    def build(self, c):
        self.text = sh.read('/etc/hosts')
        entries = parse_hosts(self.text)
        g = W.group('Entries', 'Changes need your password. Lookups use these before DNS.')
        for e in entries:
            system = bool(set(e['names']) & self.SYSTEM) or e['names'][0] == GLib.get_host_name()
            blocked = e['ip'] in ('0.0.0.0', '127.0.0.1', '::') and not system
            r = W.action_row(' '.join(e['names']), e['ip'] + ('  · blocked' if blocked else '  · system' if system else ''))
            r.add_prefix(W.dot('coral' if blocked else 'lavender' if system else 'sky'))
            if not system:
                r.add_suffix(W.button(None, lambda ln=e['line']: self._remove(ln), icon='list-remove-symbolic', tooltip='Remove'))
            g.add(r)
        c.append(g)
        g = W.group('Add')
        ip = Adw.EntryRow(title='Address (e.g. 192.168.1.20)')
        names = Adw.EntryRow(title='Names (e.g. nas nas.home)')
        names.add_suffix(W.button('Add', lambda: self._add(ip.get_text().strip(), names.get_text().split())))
        g.add(ip)
        g.add(names)
        block = Adw.EntryRow(title='Block a site (e.g. example.com)')
        block.add_suffix(W.button('Block', lambda: self._add('0.0.0.0', [block.get_text().strip(), 'www.' + block.get_text().strip()]),
                                  'pill-btn', 'destructive-action'))
        g.add(block)
        c.append(g)

    def _write(self, text, msg):
        sh.root_write('/etc/hosts', text, lambda ok, err: (self.toast(msg if ok else (err or 'Cancelled')[:100]), ok and self.refresh()))

    def _add(self, ip, names):
        names = [n for n in names if re.fullmatch(r'[A-Za-z0-9.-]+', n) and n.strip('.')]
        if not names or not re.fullmatch(r'[0-9a-fA-F:.]+', ip or ''):
            return self.toast('Need an IP address and at least one name')
        self._write(self.text.rstrip('\n') + f'\n{ip}\t{" ".join(names)}\n', f'Added {names[0]}')

    def _remove(self, line):
        lines = self.text.splitlines()
        del lines[line]
        self._write('\n'.join(lines) + '\n', 'Removed')


# ── Folder Options ──────────────────────────────────────────────────────────────
NAUT = 'org.gnome.nautilus.preferences'
CHOOSER = 'org.gtk.gtk4.Settings.FileChooser'


class FolderOptionsPage(Page):
    id = 'folders'
    title = 'Folder Options'
    icon = 'folder-symbolic'
    color = 'lemon'
    category = 'tools'
    blurb = 'How Files shows and opens things: hidden files, clicks, views'
    keywords = 'folder options, file explorer, nautilus, files, hidden files, show hidden, single click, double click, ' \
               'list view, icon view, thumbnails, sort folders first, delete permanently'

    def build(self, c):
        g = W.group('View')
        g.add(W.combo_row(NAUT, 'default-folder-viewer', 'Default view', [('icon-view', 'Grid'), ('list-view', 'List')]))
        g.add(W.switch_row(CHOOSER, 'show-hidden', 'Show hidden files', 'Dot-files in Files and file pickers'))
        g.add(W.switch_row(CHOOSER, 'sort-directories-first', 'Folders before files'))
        g.add(W.switch_row('org.gnome.nautilus.list-view', 'use-tree-view', 'Expandable folders in list view'))
        g.add(W.combo_row(NAUT, 'date-time-format', 'Dates', [('simple', 'Simple (Yesterday, 10:30)'), ('detailed', 'Detailed')]))
        c.append(g)
        g = W.group('Behaviour')
        g.add(W.combo_row(NAUT, 'click-policy', 'Open items with', [('double', 'Double click'), ('single', 'Single click')]))
        g.add(W.combo_row(NAUT, 'recursive-search', 'Search subfolders', [('always', 'Always'), ('local-only', 'On this PC only'), ('never', 'Never')]))
        g.add(W.combo_row(NAUT, 'show-image-thumbnails', 'Thumbnails', [('always', 'Always'), ('local-only', 'On this PC only'), ('never', 'Never')]))
        g.add(W.combo_row(NAUT, 'show-directory-item-counts', 'Count items in folders', [('always', 'Always'), ('local-only', 'On this PC only'), ('never', 'Never')]))
        g.add(W.switch_row(NAUT, 'show-delete-permanently', '"Delete permanently" in menus'))
        g.add(W.switch_row(NAUT, 'show-create-link', '"Create link" in menus'))
        c.append(g)


# ── Virtual Memory ──────────────────────────────────────────────────────────────
class VirtualMemoryPage(Page):
    id = 'swap'
    title = 'Virtual Memory'
    icon = 'drive-harddisk-symbolic'
    color = 'peach'
    category = 'tools'
    blurb = 'Swap space and how eagerly the system uses it'
    keywords = 'virtual memory, swap, page file, zram, swappiness, memory pressure, hibernate'

    def build(self, c):
        rc, out, _ = sh.run_sync(['swapon', '--show', '--bytes', '--noheadings', '--raw', '--output=NAME,TYPE,SIZE,USED,PRIO'])
        g = W.group('Swap devices', 'The Linux page file: memory that spills to disk (or compressed RAM with zram).')
        rows = [l.split() for l in out.splitlines() if l.strip()]
        if not rows:
            g.add(W.action_row('No swap', 'When memory runs out, apps are closed instead of slowed down.'))
        for name, typ, size, used, prio in rows:
            gb = lambda b: f'{int(b) / 2**30:.1f} GB'
            r = W.action_row(name, f'{typ} · {gb(used)} used of {gb(size)} · priority {prio}',
                             icon='drive-harddisk-symbolic', color='mint' if 'zram' in name else 'peach')
            g.add(r)
        c.append(g)
        g = W.group('Behaviour')
        try:
            cur = int(open('/proc/sys/vm/swappiness').read())
        except (OSError, ValueError):
            cur = 60
        r = Adw.SpinRow(title='Swappiness', subtitle='0–200. Lower keeps apps in RAM longer; 60 is the default, 10 suits desktops with lots of RAM.',
                        adjustment=Gtk.Adjustment(lower=0, upper=200, step_increment=5, page_increment=20, value=cur))
        r.add_suffix(W.button('Apply', lambda: self._swappiness(int(r.get_value()))))
        g.add(r)
        c.append(g)

    def _swappiness(self, v):
        sh.root_run(['sh', '-c', f'sysctl -w vm.swappiness={v} && printf "vm.swappiness = {v}\\n" > /etc/sysctl.d/99-pastel-swappiness.conf'],
                    lambda rc, o, e: self.toast(f'Swappiness {v} (kept after restart)' if rc == 0 else (e or 'Cancelled').strip()[:100]))
