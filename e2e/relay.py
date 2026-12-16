#!/usr/bin/env python3
"""Serve e2e/index.html (xterm.js) and relay it to `claude --plugin-dir plugin` running in a pty, so a browser test can
click the real band. pty bytes go to the page as Server-Sent Events (base64 chunks, replayed from the start for a late
page); the page's keystrokes and mouse bytes come back by POST /in. Binds 127.0.0.1 only; stops after 10 minutes.

  python3 e2e/relay.py [--port 52700] [--cols 140 --rows 45]

It runs on scripts/cpu-fixture.json through scripts/fixture_store.py, the same swap (backup, checks, byte-for-byte
restore) that scripts/measure-cpu.py uses on the dev store. Needs `cd e2e && npm ci` once."""
import argparse, base64, fcntl, os, pty, signal, struct, sys, termios, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
sys.path.insert(0, os.path.join(root, 'scripts'))
import fixture_store as fs

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=52700)
ap.add_argument('--cols', type=int, default=140)
ap.add_argument('--rows', type=int, default=45)
a = ap.parse_args()
XTERM = os.path.join(here, 'node_modules', '@xterm', 'xterm')
FILES = {  # the only files served
    '/': (os.path.join(here, 'index.html'), 'text/html'),
    '/xterm.js': (os.path.join(XTERM, 'lib', 'xterm.js'), 'text/javascript'),
    '/xterm.css': (os.path.join(XTERM, 'css', 'xterm.css'), 'text/css'),
}
if not os.path.exists(FILES['/xterm.js'][0]):
    sys.exit('run `npm ci` in e2e/ first')

chunks, cond, done = [], threading.Condition(), threading.Event()
fd = None


def pump():
    while True:
        try:
            data = os.read(fd, 65536)
        except OSError:
            data = b''
        with cond:
            if data:
                chunks.append(base64.b64encode(data))
            else:
                done.set()
            cond.notify_all()
        if not data:
            return


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == '/out':
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            i = 0
            try:
                while True:
                    with cond:
                        cond.wait_for(lambda: i < len(chunks) or done.is_set(), timeout=15)
                        batch, i = chunks[i:], len(chunks)
                    for c in batch:
                        self.wfile.write(b'data: ' + c + b'\n\n')
                    if not batch:
                        self.wfile.write(b': keepalive\n\n' if not done.is_set() else b'event: end\ndata: \n\n')
                    self.wfile.flush()
                    if done.is_set() and not batch:
                        return
            except OSError:
                return
        f = FILES.get(self.path)
        if not f:
            return self.send_error(404)
        body = open(f[0], 'rb').read()
        self.send_response(200)
        self.send_header('Content-Type', f[1] + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != '/in':
            return self.send_error(404)
        n = int(self.headers.get('Content-Length') or 0)
        if n > 65536:
            return self.send_error(413)
        os.write(fd, self.rfile.read(n))  # xterm's onData string, as UTF-8
        self.send_response(204)
        self.end_headers()


store, original = fs.swap_in()
pid = None
signal.signal(signal.SIGINT, lambda *_: sys.exit(130))
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
try:
    fs.put(fs.FIXTURE, store)
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root)
        os.environ.update(TERM='xterm-256color', COLORTERM='truecolor')
        os.execvp('claude', ['claude', '--plugin-dir', 'plugin'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', a.rows, a.cols, 0, 0))
    os.kill(pid, signal.SIGWINCH)
    threading.Thread(target=pump, daemon=True).start()
    server = ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f'http://127.0.0.1:{a.port}  (claude pid {pid}; stops in 10 min or when claude exits; Ctrl-C to stop now)', flush=True)
    end = time.time() + 600
    while time.time() < end and not done.is_set():
        time.sleep(0.25)
finally:
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # nothing may stop the restore
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    if pid:
        fs.kill_all(pid, fd)
    print(f'store restored: sha256 {fs.restore(store)} (original {original})')
