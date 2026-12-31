"""Exercise the queue against throwaway Git repositories, never the real host."""
from pathlib import Path
import shutil
import subprocess as sp
import sys
import tempfile
import unittest
from unittest.mock import patch

import agents as a


class Workflows(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = root = Path(directory.name).resolve() / 'project'
        self.common = root / '.git'
        root.mkdir()
        a.git(root, 'init', '-q', '-b', 'main')
        a.git(root, 'config', 'user.email', 'test@localhost')
        a.git(root, 'config', 'user.name', 'Test')
        (root / 'AGENTS.md').write_text('one source')
        (root / 'CLAUDE.md').write_text('@AGENTS.md')
        (root / '.gitignore').write_text('.env\nreview/\nnode_modules/\n')
        (root / 'deploy').mkdir()
        shutil.copy(a.HERE / 'agents.py', root / 'deploy')
        self.base = self.commit(root, 'initial')
        self.actual = self.base
        # Older API commits predate the instructions.
        a.git(root, 'switch', '--detach', '-q')
        a.git(root, 'rm', '-q', *a.GUIDES)
        self.actual = self.base = self.commit(root, 'api')
        a.git(root, 'switch', '-q', 'main')
        with patch.object(a, 'HERE', root / 'deploy'):
            a.install(root, self.common)

    def commit(self, path, message):
        a.git(path, 'add', '-A')
        a.git(path, 'commit', '-qm', message)
        return a.git(path, 'rev-parse', 'HEAD')

    def task(self, name):
        path = a.start(self.root, name, self.base)
        (path / name).write_text(name)
        return path, self.commit(path, name)

    def submit(self, head, fail=False):
        def stage(root, path, base, revision, switch):
            self.assertTrue(switch)
            self.assertEqual(base, self.actual)
            self.assertTrue(a.ancestor(root, base, revision))
            if fail:
                raise RuntimeError('staging failed')
            self.actual = revision

        real_run = a.run

        def local(path, *cmd, **kwargs):
            if cmd[0] != 'npm':
                real_run(path, *cmd, **kwargs)

        with patch.object(a, 'stage', stage), patch.object(a, 'public_revision', lambda: self.actual), \
                patch.object(a, 'run', local):
            return a.release(self.root, self.common, head)

    def test_manual_worktree_also_gets_the_guides(self):
        existing = self.root.parent / 'manual'
        a.git(self.root, 'worktree', 'add', '--detach', '--quiet', str(existing), self.base)
        for name in a.GUIDES:
            self.assertTrue((existing / name).samefile(self.root / name))
        self.assertEqual(a.git(existing, 'status', '--porcelain'), '')

    def test_managed_dependencies_and_private_files(self):
        path, _ = self.task('deps')
        (path / 'package-lock.json').write_text('{}')
        head = self.commit(path, 'locked dependencies')
        modules = path / 'node_modules'
        modules.mkdir()
        (modules / 'sample').write_text('installed dependency')
        a.retire(self.root, path, head, head)
        self.assertTrue(path.exists())
        (modules / '.package-lock.json').write_text('{}')
        (path / '.env').write_text('private')
        a.retire(self.root, path, head, head)
        self.assertTrue(path.exists())
        (path / '.env').unlink()
        a.retire(self.root, path, head, head)
        self.assertFalse(path.exists())

    def test_changed_history_blocks_integration(self):
        path, head = self.task('pending')
        a.git(self.root, 'update-ref', a.LIVE, head)
        with self.assertRaisesRegex(RuntimeError, 'diverged'):
            self.submit(head)
        self.assertTrue(path.exists())

    def test_macos_uncaps_only_the_gameplay_suite(self):
        with patch.object(a.sys, 'platform', 'darwin'), patch.object(a, 'run') as run:
            a.local_checks(self.root)
        calls = run.call_args_list
        self.assertEqual([c.args[-1] for c in calls],
                         ['test', 'test:operation', 'test:play', 'test:caladan'])
        self.assertEqual(calls[2].kwargs['env']['UNCAPPED'], '1')
        for index in (0, 1, 3):
            self.assertNotIn('env', calls[index].kwargs)

    def test_two_tasks_and_noop_retry(self):
        first, one = self.task('one')
        second, two = self.task('two')
        self.assertIn('deploy', a.git(second, 'spice', '--help'))
        for path in first, second:
            self.assertEqual(a.git(path, 'status', '--porcelain'), '')
            for guide in a.GUIDES:
                self.assertTrue((path / guide).samefile(self.root / guide))
        self.submit(one)
        combined = self.submit(two)
        self.assertTrue(a.ancestor(self.root, one, combined))
        self.assertTrue(a.ancestor(self.root, two, combined))
        self.assertEqual(self.submit(two), combined)
        self.assertEqual(a.git(self.root, 'rev-parse', 'api-live'), combined)
        a.retire(self.root, first, combined, one)
        self.assertFalse(first.exists())
        self.assertEqual(a.git(self.root, 'rev-parse', 'agent/one'), one)
        self.assertTrue(second.exists())

    def test_failed_candidate_and_conflicting_tasks(self):
        first, one = self.task('one')
        second, _ = self.task('two')
        (second / 'one').write_text('conflict')
        two = self.commit(second, 'conflict')
        with self.assertRaisesRegex(RuntimeError, 'staging failed'):
            self.submit(one, fail=True)
        self.assertFalse(a.git(self.root, 'for-each-ref', a.LIVE))
        live = self.submit(one)
        with self.assertRaises(sp.CalledProcessError):
            self.submit(two)
        self.assertEqual(a.git(self.root, 'rev-parse', 'api-live'), live)
        self.assertEqual(a.git(second, 'status', '--porcelain'), '')
        self.assertEqual(len(list(a.worktrees(self.root))), 3)

    def test_cleanup_preserves_work(self):
        path, head = self.task('guard')
        a.retire(self.root, path, self.base, head)
        self.assertTrue(path.exists())
        for name in ['.env', 'draft', 'guard']:
            (path / name).write_text('pending')
            a.retire(self.root, path, head, head)
            self.assertTrue(path.exists())
            (path / name).unlink()
        a.git(path, 'restore', 'guard')
        a.git(self.root, 'worktree', 'lock', str(path))
        a.retire(self.root, path, head, head)
        self.assertTrue(path.exists())
        a.git(self.root, 'worktree', 'unlock', str(path))
        (path / 'extra').write_text('late change')
        later = self.commit(path, 'late change')
        a.retire(self.root, path, later, head)
        self.assertTrue(path.exists())

    def test_exclusive_release_lock(self):
        code = ('from pathlib import Path; import agents; '
                'ctx = agents.queue(Path(' + repr(str(self.common)) + ')); '
                'ctx.__enter__(); print("acquired")')
        with a.queue(self.common):
            child = sp.Popen([sys.executable, '-B', '-c', code], cwd=a.HERE, stdout=sp.PIPE, text=True)
            self.assertIn('Waiting', child.stdout.readline())
            with self.assertRaises(sp.TimeoutExpired):
                child.wait(timeout=.2)
        self.assertIn('acquired', child.communicate(timeout=5)[0])
        self.assertEqual(child.returncode, 0)


if __name__ == '__main__':
    unittest.main()
