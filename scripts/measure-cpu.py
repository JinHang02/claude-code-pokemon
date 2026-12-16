#!/usr/bin/env python3
"""Measure the CPU the band costs: run `claude --plugin-dir plugin` from the repo root in a 140x45 pty,
sample the %cpu of claude and its descendants every 2 s, optionally drive the mouse, kill everything.

  python3 scripts/measure-cpu.py <label> [--warm 15] [--span 60] [--hover] [--click COL,ROW] [--row 20] [--raw FILE]

--hover  writes an SGR mouse motion at column 70, row --row every 0.5 s during the span.
--raw    saves everything claude printed to FILE, to see what the band showed.
--click  writes an SGR mouse press and release at COL,ROW once, after the warm-up.
It runs on scripts/cpu-fixture.json: the dev store (plugins/store/pokemon_inline-*.json, what `--plugin-dir` uses) is
backed up, swapped for the fixture, and restored byte for byte when the run ends or is interrupted. Never runs past 110 s."""
import argparse, fcntl, glob, hashlib, os, pty, select, signal, struct, subprocess, sys, tempfile, termios, time

ap = argparse.ArgumentParser()
ap.add_argument('label')
ap.add_argument('--warm', type=float, default=15)
ap.add_argument('--span', type=float, default=60)
ap.add_argument('--hover', action='store_true')
ap.add_argument('--click', metavar='COL,ROW')
ap.add_argument('--row', type=int, default=20)
ap.add_argument('--raw')
a = ap.parse_args()
if a.warm + a.span > 100:
    sys.exit('warm + span must be at most 100 s')
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

BACKUP = os.path.join(tempfile.gettempdir(), 'pokemon-inline-store.backup')


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def put(src, dst):
    """Copy src over dst through a temp file beside it, mode 600."""
    tmp = dst + '.cpu-tmp'
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'wb') as f, open(src, 'rb') as g:
        f.write(g.read())
    os.replace(tmp, dst)


def restore(store):
    with open(BACKUP + '.sha256') as f:
        want = f.read().strip()
    if sha(BACKUP) != want:
        sys.exit(f'backup {BACKUP} does not match its recorded sha256; leaving it alone')
    put(BACKUP, store)
    if sha(store) != want:
        sys.exit(f'RESTORE FAILED: {store} differs from the backup {BACKUP}')
    os.remove(BACKUP)
    os.remove(BACKUP + '.sha256')
    return want


stores = glob.glob(os.path.expanduser('~/.claude/plugins/store/pokemon_inline-*.json'))
if len(stores) != 1:
    sys.exit(f'expected exactly one pokemon_inline-*.json store, found {len(stores)}: {stores}')
store = stores[0]
if os.path.exists(BACKUP):
    print(f'leftover backup from a crashed run: restored, sha256 {restore(store)}')
others = [l for l in subprocess.run(['ps', '-axo', 'pid=,command='], capture_output=True, text=True).stdout.splitlines()
          if '--plugin-dir' in l and 'claude' in [os.path.basename(t) for t in l.split()[1:3]]]
if others:
    sys.exit('another claude with --plugin-dir is running, refusing to swap the store:\n' + '\n'.join(others))

original = sha(store)
put(store, BACKUP)
with open(BACKUP + '.sha256', 'w') as f:
    f.write(original)
signal.signal(signal.SIGINT, lambda *_: sys.exit(130))
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
pid = None
try:
    put(os.path.join(root, 'scripts', 'cpu-fixture.json'), store)

    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root)
        os.environ.update(TERM='xterm-256color', COLORTERM='truecolor')
        os.execvp('claude', ['claude', '--plugin-dir', 'plugin'])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', 45, 140, 0, 0))
    os.kill(pid, signal.SIGWINCH)


    def tree(top):
        rows = [l.split() for l in subprocess.run(['ps', '-axo', 'pid=,ppid=,%cpu='], capture_output=True, text=True).stdout.splitlines() if l.strip()]
        kids, cpu = {}, {}
        for p, pp, c in rows:
            kids.setdefault(int(pp), []).append(int(p))
            cpu[int(p)] = float(c)
        todo, seen = [top], []
        while todo:
            p = todo.pop()
            seen.append(p)
            todo += kids.get(p, [])
        return sum(cpu.get(p, 0) for p in seen), seen


    raw = open(a.raw, 'wb') if a.raw else None
    start = time.time()
    sample_from, sample_to = start + a.warm, start + a.warm + a.span
    samples, bytes_at, total = [], [], 0
    next_sample, next_hover, clicked = sample_from, sample_from, not a.click
    while time.time() < min(sample_to, start + 110):
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try:
                data = os.read(fd, 65536)
            except OSError:
                break
            total += len(data)
            if raw:
                raw.write(data)
            if b'\x1b[6n' in data:  # the cursor-position query: answer or the TUI waits
                os.write(fd, b'\x1b[45;1R')
        now = time.time()
        if now >= next_sample:
            samples.append(tree(pid)[0])
            bytes_at.append(total)
            next_sample += 2
        if a.hover and now >= next_hover:
            os.write(fd, f'\x1b[<35;70;{a.row}M'.encode())
            next_hover += 0.5
        if not clicked and now >= sample_from:
            clicked = True
            col, row = a.click.split(',')
            os.write(fd, f'\x1b[<0;{col};{row}M'.encode())
            time.sleep(0.05)
            os.write(fd, f'\x1b[<0;{col};{row}m'.encode())
finally:
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # nothing may stop the restore
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    if pid:
        for p in reversed(tree(pid)[1]):
            try:
                os.kill(p, signal.SIGKILL)
            except ProcessLookupError:
                pass
        os.close(fd)
        os.waitpid(pid, os.WNOHANG)
    print(f'store restored: sha256 {restore(store)} (original {original})')

if not samples:
    sys.exit(f'{a.label}: no samples (claude ended after {total} bytes)')
rate = (bytes_at[-1] - bytes_at[0]) / max(1, 2 * (len(bytes_at) - 1))
print(f'{a.label}: n={len(samples)} mean={sum(samples) / len(samples):.2f}% min={min(samples):.1f} max={max(samples):.1f} out={rate:.0f} B/s')
