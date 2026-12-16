#!/usr/bin/env python3
"""Serve e2e/index.html (xterm.js) and relay it to `claude --plugin-dir plugin` running in a pty, so a browser test can
click the real band. pty bytes go to the page as Server-Sent Events (base64 chunks, replayed from the start for a late
page); the page's keystrokes and mouse bytes come back by POST /in. Binds 127.0.0.1 only; /out and /in need the
random token in the printed URL and the 127.0.0.1:PORT Host header (a web page or local user can't type into claude);
stops after 10 minutes.

  python3 e2e/relay.py [--port 52700] [--cols 140 --rows 45] [--fixture PATH]

It runs on e2e/fixture.json (a full Bag and PC box) through scripts/fixture_store.py, the same swap (backup, checks, byte-for-byte
restore) that scripts/measure-cpu.py uses on the dev store. Needs `cd e2e && npm ci` once."""
import argparse, base64, fcntl, hmac, os, pty, secrets, signal, struct, sys, termios, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
sys.path.insert(0, os.path.join(root, 'scripts'))
import fixture_store as fs

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=52700)
ap.add_argument('--cols', type=int, default=140)
ap.add_argument('--rows', type=int, default=45)
ap.add_argument('--fixture', default=os.path.join(here, 'fixture.json'))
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
lock = threading.Lock()  # a POST never writes to fd once it is closed (its number may be reused)
fd = None
tok = secrets.token_urlsafe(16)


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

    def allowed(self):
        t = parse_qs(urlsplit(self.path).query).get('t', [''])[0]
        ok = hmac.compare_digest(t, tok) and self.headers.get('Host') == f'127.0.0.1:{a.port}'
        if not ok:
            self.send_error(403)
        return ok

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == '/out':
            if not self.allowed():
                return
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
        f = FILES.get(path)
        if not f:
            return self.send_error(404)
        body = open(f[0], 'rb').read()
        self.send_response(200)
        self.send_header('Content-Type', f[1] + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if urlsplit(self.path).path != '/in':
            return self.send_error(404)
        if not self.allowed():
            return
        n = int(self.headers.get('Content-Length') or 0)
        if n > 65536:
            return self.send_error(413)
        body = self.rfile.read(n)
        with lock:
            if done.is_set():
                return self.send_error(410)
            os.write(fd, body)  # xterm's onData string, as UTF-8
        self.send_response(204)
        self.end_headers()


a.fixture = os.path.abspath(a.fixture)
store, original = fs.swap_in(a.fixture)
pid = server = None
signal.signal(signal.SIGINT, lambda *_: sys.exit(130))
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
signal.signal(signal.SIGHUP, lambda *_: sys.exit(129))
try:
    fs.put(a.fixture, store)
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root)
        os.environ.update(TERM='xterm-256color', COLORTERM='truecolor')
        os.execvp('claude', ['claude', '--plugin-dir', 'plugin'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', a.rows, a.cols, 0, 0))
    os.kill(pid, signal.SIGWINCH)
    threading.Thread(target=pump, daemon=True).start()
    server = ThreadingHTTPServer(('127.0.0.1', a.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print(f'http://127.0.0.1:{a.port}/?t={tok}  (claude pid {pid}; stops in 10 min or when claude exits; Ctrl-C to stop now)', flush=True)
    end = time.time() + 600
    while time.time() < end and not done.is_set():
        time.sleep(0.25)
finally:
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # nothing may stop the restore
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    with lock:
        done.set()
    if server:
        threading.Thread(target=server.shutdown).start()
    if pid:
        fs.kill_all(pid, fd)
    print(f'store restored: sha256 {fs.restore(store)} (original {original})')
