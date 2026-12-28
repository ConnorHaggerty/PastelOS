// A plain window for the smoke test to list, focus and preview.
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: ARGV[1] ?? 'org.gnome.TextEditor'});
app.connect('activate', () => {
    const w = new Gtk.ApplicationWindow({application: app, title: ARGV[0] ?? 'notes.md — Harness window', default_width: 900, default_height: 560});
    w.set_child(new Gtk.Label({label: 'A window for the smoke test'}));
    w.present();
});
app.run([]);
