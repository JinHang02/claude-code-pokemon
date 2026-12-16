"""The dev-store swap shared by scripts/measure-cpu.py and e2e/relay.py: back up the dev store
(plugins/store/pokemon_inline-*.json, what `claude --plugin-dir` uses), put scripts/cpu-fixture.json in its place,
restore it byte for byte afterwards. Every check lives here, once."""
import glob, hashlib, json, os, signal, subprocess, sys, time

FIXTURE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scripts', 'cpu-fixture.json')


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


BACKUP = SHA_FILE = None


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


def swap_in(fixture=None):
    """Checks, backs up the dev store and returns (store, original sha). The caller then put()s `fixture` in and
    must call restore(store) when done. Exits, touching nothing, when anything looks wrong."""
    global BACKUP, SHA_FILE
    fixture = fixture or FIXTURE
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
    is_fixture = party_ids(store) == party_ids(fixture)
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
    return store, original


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


def kill_all(pid, fd):
    """Kill the pty child's whole group and tree, close the pty and reap the child; never raises."""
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
