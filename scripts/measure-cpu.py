#!/usr/bin/env python3
"""Measure the CPU the band costs: run `claude --plugin-dir plugin` from the repo root in a 140x45 pty,
sample the %cpu of claude and its descendants every 2 s, optionally drive the mouse, kill everything.

  python3 scripts/measure-cpu.py <label> [--warm 15] [--span 60] [--hover] [--hover-ms 500] [--click COL,ROW] [--row 20]
                                 [--raw FILE]

--hover  writes an SGR mouse motion at column 70 or 71 (alternating), row --row, every --hover-ms during the span
         (a hand on a real mouse reports a move per cell crossed: tens a second).
--raw    saves everything claude printed to FILE, to see what the band showed.
--click  writes an SGR mouse press and release at COL,ROW once, after the warm-up (1 s later with --hover, once the
         moves have woken the band).
--open-menu ROW  during the warm-up, from 5 s in, wakes the band (a move on --row) and clicks row ROW at columns
         swept across it until a party menu shows ("What will you do"), so the span measures the menu open.
It runs on scripts/cpu-fixture.json: the dev store (plugins/store/pokemon_inline-*.json, what `--plugin-dir` uses) is
backed up, swapped for the fixture, and restored byte for byte when the run ends or is interrupted. Never runs past 110 s."""
import argparse, fcntl, glob, hashlib, json, os, pty, select, signal, struct, subprocess, sys, termios, time

ap = argparse.ArgumentParser()
ap.add_argument('label')
ap.add_argument('--warm', type=float, default=15)
ap.add_argument('--span', type=float, default=60)
ap.add_argument('--hover', action='store_true')
ap.add_argument('--hover-ms', type=float, default=500)
ap.add_argument('--click', metavar='COL,ROW')
ap.add_argument('--row', type=int, default=20)
ap.add_argument('--raw')
ap.add_argument('--open-menu', type=int, metavar='ROW')
a = ap.parse_args()
if a.warm + a.span > 100:
    sys.exit('warm + span must be at most 100 s')
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FIXTURE = os.path.join(root, 'scripts', 'cpu-fixture.json')


def sha(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


def put(src, dst):
    """Copy src over dst through a fresh temp file beside it, mode 600."""
    tmp = dst + '.cpu-tmp'
    if os.path.lexists(tmp):
        os.remove(tmp)
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600), 'wb') as f, open(src, 'rb') as g:
        f.write(g.read())
    os.replace(tmp, dst)


def party_ids(path):
    try:
        with open(path) as f:
            return {m.get('id') for m in json.load(f)['save']['party']}
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return None


def restore(store):
    with open(SHA_FILE) as f:
        want = f.read().strip()
    if sha(BACKUP) != want:
        sys.exit(f'backup {BACKUP} does not match its recorded sha256; leaving everything alone')
    put(BACKUP, store)
    if sha(store) != want:
        sys.exit(f'RESTORE FAILED: {store} differs from the backup {BACKUP}')
    os.remove(BACKUP)
    os.remove(SHA_FILE)
    return want


stores = glob.glob(os.path.expanduser('~/.claude/plugins/store/pokemon_inline-*.json'))
if len(stores) != 1:
    sys.exit(f'expected exactly one pokemon_inline-*.json store, found {len(stores)}: {stores}')
store = stores[0]
# Beside the store, under names the pokemon_inline-*.json glob misses; a temp dir can be cleared under a crashed run.
BACKUP, SHA_FILE = store + '.cpu-backup', store + '.cpu-backup.sha256'
others = [l for l in subprocess.run(['ps', '-axo', 'pid=,command='], capture_output=True, text=True).stdout.splitlines()
          if '--plugin-dir' in l and 'claude' in [os.path.basename(t) for t in l.split()[1:3]]]
if others:
    sys.exit('another claude with --plugin-dir is running, refusing to swap the store:\n' + '\n'.join(others))

# The store holds the fixture when its party is the fixture's (the plugin rewrites the file, so its bytes drift).
is_fixture = party_ids(store) == party_ids(FIXTURE)
if os.path.exists(BACKUP) != os.path.exists(SHA_FILE):
    sys.exit(f'{BACKUP} and {SHA_FILE} must exist together; one is left from a crashed run. Touching nothing: sort it out by hand.')
if os.path.exists(BACKUP):
    if not is_fixture:
        sys.exit(f'a backup {BACKUP} exists but the store is not the fixture; touching nothing: check which is the real save.')
    print(f'leftover backup from a crashed run: restored, sha256 {restore(store)}')
elif is_fixture:
    sys.exit(f'the store {store} holds the fixture and there is no backup; the real save is gone from here, touching nothing.')

put(store, BACKUP)
original = sha(BACKUP)  # of the copy, which is what restore compares with
with open(SHA_FILE + '.tmp', 'w') as f:
    f.write(original)
os.replace(SHA_FILE + '.tmp', SHA_FILE)
signal.signal(signal.SIGINT, lambda *_: sys.exit(130))
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
pid = None
try:
    put(FIXTURE, store)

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
    click_at, every, moves = sample_from + (1 if a.hover else 0), max(0.01, a.hover_ms / 1000), 0
    opened, tail, next_try, sweep = None, b'', start + 5, 0
    while time.time() < min(sample_to, start + 110):
        r, _, _ = select.select([fd], [], [], min(0.1, every))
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
            tail = (tail + data)[-8192:]
        now = time.time()
        if a.open_menu and opened is None:
            if b'What will you do' in tail:
                opened = now - start
            elif next_try <= now < sample_from:
                col = 2 + (sweep * 3) % 137
                os.write(fd, f'\x1b[<35;{70 + sweep % 2};{a.row}M'.encode())  # a move on a strip wakes the band
                time.sleep(0.15)
                os.write(fd, f'\x1b[<0;{col};{a.open_menu}M'.encode())
                time.sleep(0.05)
                os.write(fd, f'\x1b[<0;{col};{a.open_menu}m'.encode())
                sweep, next_try = sweep + 1, now + 0.4
        if now >= next_sample:
            samples.append(tree(pid)[0])
            bytes_at.append(total)
            next_sample += 2
        if a.hover and now >= next_hover:
            # A pointer that stays in one cell reports no move: alternate columns 70 and 71, as a hand on the mouse does.
            os.write(fd, f'\x1b[<35;{70 + moves % 2};{a.row}M'.encode())
            moves += 1
            next_hover = max(next_hover + every, now)  # never a burst to catch up after a slow read
        if not clicked and now >= click_at:
            clicked = True
            col, row = a.click.split(',')
            os.write(fd, f'\x1b[<0;{col};{row}M'.encode())
            time.sleep(0.05)
            os.write(fd, f'\x1b[<0;{col};{row}m'.encode())
finally:
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # nothing may stop the restore
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    if pid:
        try:
            doomed = tree(pid)[1]  # before the group dies: a detached helper is reparented to init afterwards
        except Exception:
            doomed = [pid]
        kills = [lambda: os.killpg(pid, signal.SIGKILL)] + [lambda p=p: os.kill(p, signal.SIGKILL) for p in doomed]
        for kill in kills:  # the pty child leads its own session; nothing here may stop the restore
            try:
                kill()
            except OSError:
                pass
        try:
            os.close(fd)
        except OSError:
            pass
        for _ in range(60):  # reap the child, but never wait for it forever
            try:
                if os.waitpid(pid, os.WNOHANG)[0]:
                    break
            except ChildProcessError:
                break
            time.sleep(0.05)
    print(f'store restored: sha256 {restore(store)} (original {original})')

if not samples:
    sys.exit(f'{a.label}: no samples (claude ended after {total} bytes)')
rate = (bytes_at[-1] - bytes_at[0]) / max(1, 2 * (len(bytes_at) - 1))
menu = '' if not a.open_menu else f' menu-opened-at={opened:.1f}s' if opened is not None else ' MENU NEVER OPENED'
print(f'{a.label}: n={len(samples)} mean={sum(samples) / len(samples):.2f}% min={min(samples):.1f} max={max(samples):.1f} out={rate:.0f} B/s' + (f' moves={moves}' if a.hover else '') + menu)
