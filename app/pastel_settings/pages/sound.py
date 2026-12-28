"""Sound: outputs, inputs, per-card enable/disable + profiles, app volumes, system sounds (PipeWire)."""
import json
import os

from gi.repository import Adw, GLib, Gtk

from .. import gs, sh
from .. import widgets as W
from ..widgets import Page

STATE = os.path.join(GLib.get_user_config_dir(), 'pastel-os', 'audio-profiles.json')


def load_state():
    try:
        with open(STATE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_state(d):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE, 'w') as f:
        json.dump(d, f, indent=1)


def parse_pw(objs):
    nodes, devices, default = [], {}, {}
    for o in objs or []:
        t = o.get('type', '').rsplit(':', 1)[-1]
        info = o.get('info') or {}
        p = info.get('props') or o.get('props') or {}
        params = info.get('params') or {}
        mc = p.get('media.class', '')
        if t == 'Device' and mc.startswith('Audio'):
            devices[o['id']] = {
                'id': o['id'], 'name': str(p.get('device.description') or p.get('device.nick') or p.get('device.name') or o['id']),
                'bus': p.get('device.bus', ''), 'icon': p.get('device.icon-name') or 'audio-card-symbolic',
                'profiles': [(e.get('index'), e.get('name'), e.get('description') or e.get('name'), e.get('available', 'unknown'), e.get('priority', 0))
                             for e in params.get('EnumProfile', [])],
                'profile': (params.get('Profile') or [{}])[0].get('name'),
            }
        elif t == 'Node' and mc in ('Audio/Sink', 'Audio/Source', 'Stream/Output/Audio', 'Stream/Input/Audio'):
            pr = (params.get('Props') or [{}])[0]
            vols = pr.get('channelVolumes') or [pr.get('volume', 1.0)]
            lin = sum(vols) / len(vols) if vols else 1.0
            nodes.append({'id': o['id'], 'class': mc, 'name': p.get('node.name', ''),
                          'desc': str(p.get('node.description') or p.get('application.name') or p.get('node.name', '')),
                          'app': str(p.get('application.name', '')), 'icon': p.get('application.icon-name') or p.get('device.icon-name'),
                          'device': p.get('device.id'), 'volume': lin ** (1 / 3), 'mute': bool(pr.get('mute'))})
        elif t == 'Metadata' and p.get('metadata.name') == 'default':
            for m in o.get('metadata', []):
                v = m.get('value')
                if isinstance(v, dict) and m.get('key') in ('default.audio.sink', 'default.audio.source'):
                    default[m['key']] = v.get('name')
    return nodes, devices, default


class SoundPage(Page):
    id = 'sound'
    title = 'Sound'
    icon = 'audio-speakers-symbolic'
    color = 'peach'
    category = 'hardware'
    blurb = 'Speakers, microphones, which devices are on, and app volumes'
    keywords = 'audio, speakers, headphones, microphone, input, output, volume, mute, disable device, enable device, profile, HDMI audio, alerts'

    def build(self, c):
        if not sh.have('pw-dump') or not sh.have('wpctl'):
            c.append(W.group('PipeWire tools not found', 'Install pipewire-bin (pw-dump, wpctl).'))
            return
        self.groups = {}
        for key, title, desc in [
            ('out', 'Output', 'Pick where sound plays and how loud.'),
            ('in', 'Input', 'Microphones and line-in.'),
            ('dev', 'Devices', 'Switch a whole sound card off to hide it everywhere, or pick its profile (stereo, surround, HDMI port…).'),
            ('apps', 'Applications', 'Per-app volume for anything playing right now.'),
        ]:
            g = W.group(title, desc)
            g._rows = []
            self.groups[key] = g
            c.append(g)
        self.groups['out'].set_header_suffix(W.button(None, self.reload, icon='view-refresh-symbolic', tooltip='Refresh'))
        spin = W.loading('Listening to PipeWire…', 40)
        self.groups['out'].add(spin)
        self.groups['out']._rows.append(spin)

        snd = gs.get('org.gnome.desktop.sound')
        g = W.group('System sounds')
        g.add(W.switch_row(snd, 'event-sounds', 'Alert sounds', 'Play sounds for events and notifications'))
        g.add(W.switch_row(snd, 'input-feedback-sounds', 'Input feedback sounds'))
        g.add(W.switch_row(snd, 'allow-volume-above-100-percent', 'Over-amplification', 'Allow volume above 100%'))
        test = W.box(False, 8, margin_top=6)
        for ch in ('front-left', 'front-center', 'front-right', 'rear-left', 'rear-right'):
            f = f'/usr/share/sounds/freedesktop/stereo/audio-channel-{ch}.oga'
            if os.path.exists(f):
                test.append(W.button(ch.replace('-', ' ').title(), lambda f=f: sh.run(['pw-play', f]), 'pill-btn', 'flat'))
        g.add(W.action_row('Speaker test', 'Play a voice on each channel of the default output'))
        g.add(test)
        c.append(g)
        self._debounce = {}
        self.reload()

    def reload(self):
        sh.run_json(['pw-dump'], self._got)

    def _reset(self, key):
        g = self.groups[key]
        for r in g._rows:
            g.remove(r)
        g._rows = []

    def _add(self, key, row):
        self.groups[key].add(row)
        self.groups[key]._rows.append(row)

    def _got(self, objs):
        overamp = gs.get('org.gnome.desktop.sound')
        top = 1.5 if overamp and overamp.get_boolean('allow-volume-above-100-percent') else 1.0
        nodes, devices, default = parse_pw(objs)
        self.devices = devices
        for k in self.groups:
            self._reset(k)
        for key, cls, dkey in (('out', 'Audio/Sink', 'default.audio.sink'), ('in', 'Audio/Source', 'default.audio.source')):
            items = [n for n in nodes if n['class'] == cls]
            if not items:
                self._add(key, W.action_row('No devices', 'Nothing enabled here. Turn a card on under Devices.'))
            radio_group = None
            for n in items:
                is_def = n['name'] == default.get(dkey)
                row = Adw.ActionRow(title=GLib.markup_escape_text(n['desc']), subtitle='Default' if is_def else '')
                rb = Gtk.CheckButton(active=is_def, valign=Gtk.Align.CENTER, tooltip_text='Make default')
                if radio_group:
                    rb.set_group(radio_group)
                radio_group = radio_group or rb
                rb.connect('toggled', lambda b, i=n['id']: b.get_active() and sh.run(['wpctl', 'set-default', str(i)], lambda *a: self.reload()))
                row.add_prefix(rb)
                row.add_suffix(self._volume(n, top))
                self._add(key, row)
        for d in sorted(devices.values(), key=lambda d: d['name'] or ''):
            self._add('dev', self._device_row(d))
        streams = [n for n in nodes if n['class'].startswith('Stream/')]
        if not streams:
            self._add('apps', W.action_row('Nothing playing', 'Apps appear here while they make or record sound.'))
        for n in streams:
            row = Adw.ActionRow(title=GLib.markup_escape_text(n['app'] or n['desc']),
                                subtitle='Recording' if n['class'] == 'Stream/Input/Audio' else 'Playing')
            row.add_prefix(Gtk.Image.new_from_icon_name(n['icon'] or 'audio-x-generic-symbolic'))
            row.add_suffix(self._volume(n, top))
            self._add('apps', row)

    def _volume(self, n, top):
        b = W.box(False, 6, valign=Gtk.Align.CENTER)
        mute = Gtk.ToggleButton(icon_name='audio-volume-muted-symbolic' if n['mute'] else 'audio-volume-high-symbolic',
                                active=n['mute'], css_classes=['flat', 'circular'], valign=Gtk.Align.CENTER, tooltip_text='Mute')
        mute.connect('toggled', lambda t, i=n['id']: (t.set_icon_name('audio-volume-muted-symbolic' if t.get_active() else 'audio-volume-high-symbolic'),
                                                     sh.run(['wpctl', 'set-mute', str(i), '1' if t.get_active() else '0'])))
        sc = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, top, 0.01)
        sc.set_size_request(220, -1)
        sc.set_value(min(n['volume'], top))
        sc.set_draw_value(True)
        sc.set_value_pos(Gtk.PositionType.RIGHT)
        sc.set_format_value_func(lambda _s, v: f'{round(v * 100)}%')
        if top > 1:
            sc.add_mark(1.0, Gtk.PositionType.BOTTOM, None)
        sc.connect('value-changed', lambda s, i=n['id']: self._set_volume(i, s.get_value()))
        b.append(mute)
        b.append(sc)
        return b

    def _set_volume(self, node_id, v):
        # coalesce slider drags into one wpctl call per ~60 ms
        self._debounce[node_id] = v
        if getattr(self, '_vol_t', 0):
            return

        def flush():
            self._vol_t = 0
            for i, val in list(self._debounce.items()):
                sh.run(['wpctl', 'set-volume', str(i), f'{val:.3f}'])
            self._debounce.clear()
            return False
        self._vol_t = GLib.timeout_add(60, flush)

    def _device_row(self, d):
        on = d['profile'] not in (None, 'off')
        row = Adw.ExpanderRow(title=GLib.markup_escape_text(d['name'] or f'Device {d["id"]}'),
                              subtitle=GLib.markup_escape_text(('On · ' + next((p[2] for p in d['profiles'] if p[1] == d['profile']), d['profile'] or '')) if on else 'Off'))
        row.add_prefix(W.icon_chip('audio-card-symbolic', 'peach' if on else 'lavender'))
        sw = Gtk.Switch(active=on, valign=Gtk.Align.CENTER, tooltip_text='Enable or disable this device')
        sw.connect('state-set', lambda s, active, d=d: self._enable(d, active) or False)
        row.add_suffix(sw)
        profs = [p for p in d['profiles'] if p[1] != 'off']
        if profs:
            combo = Adw.ComboRow(title='Profile', model=Gtk.StringList.new([p[2] + ('' if p[3] != 'no' else ' (unplugged)') for p in profs]))
            sel = next((i for i, p in enumerate(profs) if p[1] == d['profile']), Gtk.INVALID_LIST_POSITION)
            combo.set_selected(sel)
            combo.connect('notify::selected', lambda c, *_: c.get_selected() < len(profs) and self._set_profile(d, profs[c.get_selected()]))
            row.add_row(combo)
        row.add_row(W.info_row('Bus', d['bus'] or '–'))
        return row

    def _set_profile(self, d, prof):
        if prof[1] == d['profile']:
            return
        st = load_state()
        st[d['name']] = prof[1]
        save_state(st)
        sh.run(['wpctl', 'set-profile', str(d['id']), str(prof[0])], lambda *a: GLib.timeout_add(300, lambda: (self.reload(), False)[1]))

    def _enable(self, d, active):
        st = load_state()
        if active:
            want = st.get(d['name'])
            profs = [p for p in d['profiles'] if p[1] != 'off']
            prof = next((p for p in profs if p[1] == want), None) or \
                max(profs, key=lambda p: (p[3] != 'no', p[4]), default=None)
            if not prof:
                return
            idx = prof[0]
        else:
            if d['profile'] and d['profile'] != 'off':
                st[d['name']] = d['profile']
                save_state(st)
            idx = next((p[0] for p in d['profiles'] if p[1] == 'off'), 0)

        def done(rc, out, err):
            self.toast(f'{d["name"]} {"enabled" if active else "disabled"}' if rc == 0 else err.strip()[:100])
            GLib.timeout_add(400, lambda: (self.reload(), False)[1])
        sh.run(['wpctl', 'set-profile', str(d['id']), str(idx)], done)
