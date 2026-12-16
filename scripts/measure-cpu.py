#!/usr/bin/env python3
"""Measure the CPU the band costs: run `claude --plugin-dir plugin` from the repo root in a 140x45 pty,
sample the %cpu of claude and its descendants every 2 s, optionally drive the mouse, kill everything.

  python3 scripts/measure-cpu.py <label> [--warm 15] [--span 60] [--hover] [--click COL,ROW] [--row 20] [--raw FILE]

--hover  writes an SGR mouse motion at column 70, row --row every 0.5 s during the span.
--raw    saves everything claude printed to FILE, to see what the band showed.
--click  writes an SGR mouse press and release at COL,ROW once, after the warm-up.
It plays on your real save, so answer nothing: it only moves the mouse. Never runs past 110 s."""
import argparse, fcntl, os, pty, select, signal, struct, subprocess, sys, termios, time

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
try:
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
    for p in reversed(tree(pid)[1]):
        try:
            os.kill(p, signal.SIGKILL)
        except ProcessLookupError:
            pass
    os.waitpid(pid, 0)

if not samples:
    sys.exit(f'{a.label}: no samples (claude ended after {total} bytes)')
rate = (bytes_at[-1] - bytes_at[0]) / max(1, 2 * (len(bytes_at) - 1))
print(f'{a.label}: n={len(samples)} mean={sum(samples) / len(samples):.2f}% min={min(samples):.1f} max={max(samples):.1f} out={rate:.0f} B/s')
