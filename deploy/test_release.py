"""Loopback protocol tests for the host script with fake services and a private filesystem."""
import os
from pathlib import Path
import subprocess as sp
import sys
import tarfile
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


class Release(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = root = Path(directory.name).resolve()
        self.previous = root / 'releases' / 'previous'
        self.previous.mkdir(parents=True)
        self.base = '1' * 40
        self.revision = '2' * 40
        (self.previous / 'REVISION').write_text(self.base)
        self.current = root / 'current'
        self.current.symlink_to(self.previous)
        script = (HERE / 'api-release.sh').read_text()
        self.assertIn('root=/opt/spice-jam-test\n', script)
        self.assertNotIn('spice-jam.service', script)
        # The fake process has no SSH or real services. Emulate GNU mv -T on macOS.
        script = script.replace('root=/opt/spice-jam-test', 'root="$PWD"')
        script = '''
readlink() { /usr/bin/readlink "$2"; }
flock() { :; }
sha256sum() { :; }
npm() { :; }
systemd-run() { :; }
systemctl() { echo "$*" >> "$root/actions"; }
mv() { "$PYTHON" -c 'import os,sys; os.replace(*sys.argv[1:])' "$2" "$3"; }
curl() { echo "X-Spice-Revision: $(cat current/REVISION)"; }
''' + script
        self.proc = sp.Popen(['bash', '-c', script, 'preview', self.base, self.revision, '21234'],
                             cwd=root, text=True, stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.PIPE,
                             env={**os.environ, 'PYTHON': sys.executable})
        self.addCleanup(self.close)
        upload = Path(self.proc.stdout.readline().strip())
        if upload.parent != root:
            self.fail(self.proc.stderr.read())
        (upload / 'REVISION').write_text(self.revision)
        with tarfile.open(upload / 'api.tar.gz', 'w:gz') as archive:
            archive.add(upload / 'REVISION', arcname='REVISION')
        self.command('stage', 'staged')

    def close(self):
        if self.proc.poll() is None:
            self.proc.kill()
            self.proc.wait()
        for stream in (self.proc.stdin, self.proc.stdout, self.proc.stderr):
            stream.close()

    def command(self, word, expected=None):
        print(word, file=self.proc.stdin, flush=True)
        if expected:
            self.assertEqual(self.proc.stdout.readline().strip(), expected)

    def finish(self, success):
        self.proc.stdin.close()
        self.assertEqual(self.proc.wait(timeout=10) == 0, success, self.proc.stderr.read())

    def test_discard_never_switches(self):
        self.command('discard', 'done')
        self.finish(True)
        self.assertEqual(self.current.resolve(), self.previous)
        self.assertEqual(list(self.previous.parent.iterdir()), [self.previous])
        self.assertNotIn('restart', (self.root / 'actions').read_text())

    def test_success(self):
        self.command('switch', 'switched')
        self.command('accept', 'done')
        self.finish(True)
        self.assertEqual((self.current / 'REVISION').read_text(), self.revision)

    def test_disconnect_rolls_back(self):
        self.command('switch', 'switched')
        self.finish(False)
        self.assertEqual(self.current.resolve(), self.previous)
        self.assertEqual((self.root / 'actions').read_text().count('restart spice-jam-test.service'), 2)

    def test_another_release_blocks_switch(self):
        newer = self.root / 'releases' / 'newer'
        newer.mkdir()
        (newer / 'REVISION').write_text(self.base)
        self.current.unlink()
        self.current.symlink_to(newer)
        self.command('switch')
        self.finish(False)
        self.assertEqual(self.current.resolve(), newer)
        self.assertNotIn('restart', (self.root / 'actions').read_text())

    def test_rollback_cannot_overwrite_another_release(self):
        self.command('switch', 'switched')
        newer = self.root / 'releases' / 'newer'
        newer.mkdir()
        self.current.unlink()
        self.current.symlink_to(newer)
        self.finish(False)
        self.assertEqual(self.current.resolve(), newer)
        self.assertEqual((self.root / 'actions').read_text().count('restart spice-jam-test.service'), 1)


if __name__ == '__main__':
    unittest.main()
