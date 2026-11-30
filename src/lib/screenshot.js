'use strict';

// GNOME Wayland rejects grim. The screenshot portal writes a file; we read it and delete it.

const { spawnSync } = require('child_process');
const fs = require('fs');

const PORTAL = `
import sys
import dbus
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib
from urllib.parse import unquote, urlparse

DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
loop = GLib.MainLoop()
token = "webtmux"
sender = bus.get_unique_name()[1:].replace(".", "_")
path = "/org/freedesktop/portal/desktop/request/%s/%s" % (sender, token)
out = {}

def on_response(response, results):
    out["code"] = int(response)
    uri = results.get("uri")
    out["uri"] = str(uri) if uri else ""
    loop.quit()

bus.add_signal_receiver(on_response, signal_name="Response", dbus_interface="org.freedesktop.portal.Request", path=path)
proxy = bus.get_object("org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop")
dbus.Interface(proxy, "org.freedesktop.portal.Screenshot").Screenshot("", {
    "interactive": dbus.Boolean(False),
    "handle_token": dbus.String(token),
})
GLib.timeout_add(12000, loop.quit)
loop.run()
if out.get("code") != 0 or not out.get("uri", "").startswith("file:"):
    sys.exit(1)
sys.stdout.write(unquote(urlparse(out["uri"]).path))
`;

function capturePortal() {
  const run = spawnSync('python3', ['-'], { input: PORTAL, encoding: 'utf8', timeout: 15000 });
  const file = (run.stdout || '').trim();
  if (run.status !== 0 || !file) return null;
  try {
    return fs.readFileSync(file);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function captureGrim() {
  const run = spawnSync('grim', ['-'], { timeout: 8000, maxBuffer: 40 * 1024 * 1024 });
  if (run.error || run.status !== 0 || !run.stdout?.length) return null;
  return run.stdout;
}

function capture(run) {
  const image = run ? run() : (capturePortal() || captureGrim());
  if (!Buffer.isBuffer(image) || image.length < 8) {
    const err = new Error('screenshot failed');
    err.status = 503;
    throw err;
  }
  return image;
}

function contentType(image) {
  return image[0] === 0xff && image[1] === 0xd8 ? 'image/jpeg' : 'image/png';
}

module.exports = { capture, contentType };
