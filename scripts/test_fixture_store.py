"""python3 -m unittest scripts/test_fixture_store.py  (runs on a temp HOME and a fake store; never touches ~/.claude)"""
import json, os, sys, tempfile, unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixture_store as fs


def save(ids):
    return json.dumps({'save': {'party': [{'id': i} for i in ids]}}).encode()


class SwapTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        d = os.path.join(self.home.name, '.claude', 'plugins', 'store')
        os.makedirs(d)
        self.store = os.path.join(d, 'pokemon_inline-test.json')
        self.real = save(['real'])
        with open(self.store, 'wb') as f:
            f.write(self.real)
        for p in (mock.patch.dict(os.environ, {'HOME': self.home.name}),
                  mock.patch.object(fs, 'FIXTURE', os.path.join(self.home.name, 'fixture.json')),
                  mock.patch.object(fs.subprocess, 'run', return_value=mock.Mock(stdout=''))):  # no other claude running
            p.start()
            self.addCleanup(p.stop)
        with open(fs.FIXTURE, 'wb') as f:
            f.write(save(['fixture']))

    def read(self):
        with open(self.store, 'rb') as f:
            return f.read()

    def test_swap_then_restore_is_byte_for_byte(self):
        store, original = fs.swap_in()
        self.assertEqual(store, self.store)
        fs.put(fs.FIXTURE, store)
        self.assertEqual(self.read(), save(['fixture']))
        self.assertEqual(fs.restore(store), original)
        self.assertEqual(self.read(), self.real)
        self.assertFalse(os.path.exists(fs.BACKUP) or os.path.exists(fs.SHA_FILE))

    def test_swap_with_another_fixture_restores_byte_for_byte(self):
        other = os.path.join(self.home.name, 'other.json')
        with open(other, 'wb') as f:
            f.write(save(['other']))
        store, original = fs.swap_in(other)
        fs.put(other, store)
        self.assertEqual(self.read(), save(['other']))
        self.assertEqual(fs.restore(store), original)
        self.assertEqual(self.read(), self.real)

    def test_leftover_backup_from_a_crash_is_restored(self):
        store, _ = fs.swap_in()
        fs.put(fs.FIXTURE, store)  # ... and the run crashed here
        store, original = fs.swap_in()  # the next run restores, then backs up again
        self.assertEqual(self.read(), self.real)
        fs.restore(store)
        self.assertEqual(self.read(), self.real)

    def test_refuses_when_store_is_fixture_with_no_backup(self):
        fs.put(fs.FIXTURE, self.store)
        with self.assertRaises(SystemExit):
            fs.swap_in()
        self.assertEqual(self.read(), save(['fixture']))


if __name__ == '__main__':
    unittest.main()
