#!/usr/bin/env python3
"""Spice Jam's local worktree manager and serialized API-only release command."""
import argparse
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import socket
import subprocess as sp
import sys
import tempfile
import time
import urllib.request

HERE = Path(__file__).resolve().parent
API = 'https://api.bananatriangles.com'
LIVE = 'refs/heads/api-live'
GUIDES = ('AGENTS.md', 'CLAUDE.md')
MARKER = 'spice-agent.json'
# Git passes an all-zero previous revision on a freshly added worktree. Link
# only the two guides, without running a script from the checked-out branch.
CHECKOUT = '''#!/bin/sh
# Spice Jam shared instructions
case "$1" in *[!0]*|'') exit 0 ;; esac
common=$(git rev-parse --path-format=absolute --git-common-dir) || exit 0
primary=$(dirname "$common")
[ "$PWD" != "$primary" ] || exit 0
for guide in AGENTS.md CLAUDE.md; do
    if [ -f "$primary/$guide" ] && [ ! -e "$guide" ] && [ ! -L "$guide" ]; then
        ln -s "$primary/$guide" "$guide"
    fi
done
'''


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def git(path, *args):
    return sp.check_output(['git', *args], cwd=path, text=True).rstrip('\n')


def run(path, *args, **kwargs):
    sp.run(args, cwd=path, check=True, **kwargs)


def ancestor(root, old, new):
    code = sp.run(['git', 'merge-base', '--is-ancestor', old, new], cwd=root).returncode
    require(code in (0, 1), 'Cannot check Git ancestry.')
    return code == 0


def public_revision():
    headers = sp.check_output(['curl', '--fail', '--silent', '--show-error', '--head',
                               '--max-time', '20', API + '/seed.js'], text=True)
    revisions = re.findall(r'^x-spice-revision:[ \t]*([0-9a-f]{40})[ \t]*$', headers, re.I | re.M)
    require(len(revisions) == 1, 'Missing or ambiguous API revision. No switch is safe.')
    return revisions[0].lower()


def worktrees(root):
    for entry in git(root, 'worktree', 'list', '--porcelain', '-z').strip('\0').split('\0\0'):
        fields = dict((s.split(' ', 1) + [''])[:2] for s in entry.split('\0'))
        yield Path(fields['worktree']), fields


def link_guides(root, path):
    if path == root:
        return
    for name in GUIDES:
        target, link = root / name, path / name
        if link.is_symlink() and link.resolve() == target:
            continue
        if os.path.lexists(link) or git(path, 'ls-files', '--', name):
            print('Preserving existing', link)
            continue
        link.symlink_to(os.path.relpath(target, path))


def install(root, common):
    require(root == common.parent and HERE.parent == root, 'Install from the primary checkout.')
    require(all((root / name).is_file() and git(root, 'ls-files', '--', name) for name in GUIDES),
            'Expected tracked primary instructions.')
    alias = '!python3 ' + shlex.quote(str(HERE / 'agents.py'))
    current = sp.run(['git', 'config', '--get', 'alias.spice'], cwd=root, capture_output=True, text=True)
    require(current.returncode == 1 or current.stdout.strip() == alias, 'git spice is already defined.')
    git(root, 'config', '--local', 'alias.spice', alias)
    # Only untracked links in older worktrees are ignored. The primary files are tracked.
    exclude = common / 'info' / 'exclude'
    exclude.parent.mkdir(exist_ok=True)
    with exclude.open('a+') as f:
        f.seek(0)
        if '# spice-jam shared guidance' not in f.read():
            f.write('\n# spice-jam shared guidance\n/AGENTS.md\n/CLAUDE.md\n')
    hook = common / 'hooks' / 'post-checkout'
    if not os.path.lexists(hook):
        hook.parent.mkdir(exist_ok=True)
        with hook.open('x') as f:
            f.write(CHECKOUT)
        hook.chmod(0o755)
    elif hook.read_text() != CHECKOUT:
        print('Existing checkout hook preserved. Use git spice start for new worktrees.')
    for path, info in worktrees(root):
        if path.is_dir() and 'bare' not in info and 'prunable' not in info:
            link_guides(root, path)


def marker(path):
    return Path(git(path, 'rev-parse', '--absolute-git-dir')) / MARKER


def start(root, name, base):
    require(re.fullmatch(r'[a-z0-9][a-z0-9-]{0,63}', name), 'Use a short lowercase task name.')
    git(root, 'cat-file', '-e', base + '^{commit}')
    path = root.with_name(root.name + '-' + name)
    branch = 'agent/' + name
    run(root, 'git', 'worktree', 'add', '-b', branch, str(path), base)
    marker(path).write_text(json.dumps(dict(branch=branch, path=str(path), base=base)))
    link_guides(root, path)
    print(f'Work in {path} ({branch}). Commit the task there, then run git spice deploy.')
    return path


@contextlib.contextmanager
def queue(common):
    # A kernel lock is shared by every linked worktree and released even on termination.
    with (common / 'spice-api.lock').open('a') as lock:
        print('Waiting for the API release lock…', flush=True)
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


@contextlib.contextmanager
def candidate(root, base):
    # All build/test artifacts belong exclusively to this temporary checkout.
    with tempfile.TemporaryDirectory(prefix='spice-verify-') as directory:
        path = Path(directory).resolve() / 'candidate'
        run(root, 'git', 'worktree', 'add', '--detach', '--quiet', str(path), base)
        try:
            yield path
        finally:
            run(root, 'git', 'worktree', 'remove', '--force', str(path))


def tracked_live(root, revision):
    git(root, 'cat-file', '-e', revision + '^{commit}')
    old = git(root, 'for-each-ref', '--format=%(objectname)', LIVE)
    if old:
        require(ancestor(root, old, revision),
                'API history diverged from api-live. Reconcile the two commits before deploying.')
    require(all(info.get('branch') != LIVE for _, info in worktrees(root)),
            'api-live must stay free of checkouts.')
    return old or '0' * 40


def verify_public(path, revision):
    require(public_revision() == revision, 'API changed. Re-run to integrate the new version.')
    run(path, 'npm', 'run', 'test:api', timeout=240)
    require(public_revision() == revision, 'API changed during verification.')


def local_checks(path):
    run(path, 'npm', 'test', timeout=300)
    run(path, 'npm', 'run', 'test:operation', timeout=360)
    # Chrome's frame cap can make the timed jump miss the wall on macOS.
    play_env = {**os.environ, 'UNCAPPED': '1'} if sys.platform == 'darwin' else None
    run(path, 'npm', 'run', 'test:play', timeout=360, env=play_env)
    run(path, 'npm', 'run', 'test:caladan', timeout=360)


def wait_for_port(port, expected):
    for _ in range(45):
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{port}/seed.js', timeout=2) as result:
                require(result.headers.get('X-Spice-Revision') == expected, 'Unexpected staging revision.')
                return
        except OSError:
            time.sleep(1)
    raise RuntimeError('API staging process did not start.')


def stage(root, path, base, revision, switch):
    directory = path / 'review' / ('release-' + revision[:12])
    host = git(root, 'config', '--get', 'spice.host')
    identity = git(root, 'config', '--get', 'spice.identity')
    require(re.fullmatch(r'[a-zA-Z0-9_.@][a-zA-Z0-9_.@-]*', host), 'Invalid API SSH host.')
    options = ['-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=15',
               '-oServerAliveInterval=10', '-oServerAliveCountMax=3', '-i', identity]
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    script = (HERE / 'api-release.sh').read_text()
    remote = shlex.join(['bash', '-c', script, 'spice-api', base, revision, str(port)])
    # One SSH session holds the host lock through upload, staging, cutover and verification.
    with sp.Popen(['ssh', *options, '-T', '-oExitOnForwardFailure=yes', '-L',
                   f'127.0.0.1:{port}:127.0.0.1:{port}', host, remote],
                  stdin=sp.PIPE, stdout=sp.PIPE, text=True) as proc:
        def receive():
            line = proc.stdout.readline().strip()
            require(line, 'API release session ended early. Check the active revision.')
            return line

        def send(word):
            print(word, file=proc.stdin, flush=True)

        try:
            upload = receive()
            require(re.fullmatch(r'/opt/spice-jam-test/\.incoming-[a-zA-Z0-9]{10}', upload),
                    'Invalid upload path.')
            run(directory, 'scp', *options, 'api.tar.gz', 'base.sha256', 'release.sha256',
                host + ':' + upload + '/', timeout=180)
            send('stage')
            require(receive() == 'staged', 'Candidate staging failed.')
            wait_for_port(port, revision)
            run(path, 'npm', 'run', 'test:api', env={**os.environ, 'GAME_URL': f'http://127.0.0.1:{port}'},
                timeout=240)
            if switch:
                require(public_revision() == base, 'Another release went live during staging.')
                send('switch')
                require(receive() == 'switched', 'Server refused to switch.')
                verify_public(path, revision)
                send('accept')
            else:
                send('discard')
            require(receive() == 'done', 'Release not confirmed.')
        finally:
            # EOF before accept triggers conditional rollback on the server.
            proc.stdin.close()
            code = proc.wait(timeout=120)
        require(code == 0, 'API release session failed. Check the active revision.')


def release(root, common, feature=None, check=False, started_at=None):
    with queue(common):
        base = public_revision()
        old = tracked_live(root, base)
        if started_at:
            require(ancestor(root, started_at, base), 'Task base is no longer on API. Check for a rollback.')
        print('Current API:', base, flush=True)
        with candidate(root, base) as path:
            if feature and not ancestor(root, feature, base):
                run(path, 'git', 'merge', '--no-edit', '--no-ff', '-m', 'Integrate ' + feature[:12] + ' for API', feature)
            revision = git(path, 'rev-parse', 'HEAD')
            run(path, 'npm', 'ci', '--no-audit', '--no-fund', timeout=180)
            if revision == base:
                verify_public(path, base)
            if revision != base or check:
                local_checks(path)
                require(not re.search('^120000 ', git(path, 'ls-files', '-s'), re.M),
                        'Review symlinks before packaging.')
                run(path, 'npm', 'run', 'package:api', '--', base)
                stage(root, path, base, revision, revision != base)
            require(public_revision() == revision, 'API advanced. Sync before cleanup.')
            git(root, 'update-ref', '-m', 'Verified API release', LIVE, revision, old)
            print('Verified api-live:', revision, flush=True)
        return revision


def clean_reason(root, path, info, live, expected=None):
    if path == root or not path.is_dir() or 'locked' in info or 'prunable' in info:
        return 'primary, missing or locked'
    if 'branch' not in info or (expected and expected != info['HEAD']):
        return 'detached or changed'
    if not ancestor(root, info['HEAD'], live):
        return 'unmerged'
    if git(path, 'status', '--porcelain', '--untracked-files=all'):
        return 'uncommitted work'
    for name in git(path, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard',
                    '--directory').split('\0'):
        if not name:
            continue
        link = path / name
        if name in GUIDES and link.is_symlink() and link.resolve() == root / name:
            continue
        # A routine npm ci must not keep every completed task checkout forever.
        # Only managed checkouts with npm's generated lock qualify for this exception.
        if (name == 'node_modules/' and marker(path).is_file() and not link.is_symlink()
                and (path / 'package-lock.json').is_file() and (link / '.package-lock.json').is_file()):
            continue
        return 'ignored content'
    return None


def retire(root, path, live, head):
    info = dict(worktrees(root)).get(path)
    if not info or not marker(path).exists():
        return
    job = json.loads(marker(path).read_text())
    if str(path) != job['path'] or info.get('branch') != 'refs/heads/' + job['branch']:
        return
    reason = clean_reason(root, path, info, live, head)
    if reason:
        print('Keeping', path, '—', reason)
        return
    run(root, 'git', 'worktree', 'remove', str(path))
    print('Removed verified task checkout. Retained branch', job['branch'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    commands.add_parser('install', help='share the command and guides across this repository')
    commands.add_parser('sync', help='verify the running API release and update api-live')
    commands.add_parser('check', help='test the active build on a private preview without switching')
    commands.add_parser('status', help='show active revision and worktree states')
    commands.add_parser('start', help='create a task branch and linked worktree from API').add_argument('name')
    deploy = commands.add_parser('deploy', help='queue the current task for verified API release')
    deploy.add_argument('--keep', action='store_true', help='retain the completed task checkout')
    deploy.add_argument('--existing', action='store_true', help='submit an existing feature branch')
    args = parser.parse_args()
    here = Path(git('.', 'rev-parse', '--show-toplevel')).resolve()
    common = Path(git(here, 'rev-parse', '--path-format=absolute', '--git-common-dir')).resolve()
    root = common.parent
    require(common.name == '.git', 'Expected a standard non-bare Spice Jam checkout.')
    for key in ('GAME_URL', 'DEV_PREVIEW', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX'):
        os.environ.pop(key, None)
    if args.action == 'install':
        install(root, common)
    elif args.action == 'start':
        start(root, args.name, public_revision())
    elif args.action == 'status':
        live = public_revision()
        print('API', live, 'tracked', git(root, 'for-each-ref', '--format=%(objectname)', LIVE) or 'unset')
        for path, info in worktrees(root):
            print(clean_reason(root, path, info, live) or 'merged and clean', path)
    elif args.action == 'deploy':
        require(here != root, 'Deploy from an isolated feature worktree.')
        branch = git(here, 'branch', '--show-current')
        require(branch and branch not in ('api-live', 'main'), 'Select a feature branch.')
        require(not git(here, 'status', '--porcelain'), 'Commit the task and leave its checkout clean.')
        head = git(here, 'rev-parse', 'HEAD')
        if not args.existing:
            require(marker(here).is_file(), 'Use git spice start, or review the branch and use deploy --existing.')
            job = json.loads(marker(here).read_text())
            require(job['branch'] == branch and job['path'] == str(here) and ancestor(root, job['base'], head),
                    'Task branch or base changed.')
        live = release(root, common, feature=head, started_at=None if args.existing else job['base'])
        if not args.keep and not args.existing:
            os.chdir(root)
            retire(root, here, live, head)
    else:
        release(root, common, check=args.action == 'check')


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, sp.SubprocessError) as error:
        sys.exit(str(error))
