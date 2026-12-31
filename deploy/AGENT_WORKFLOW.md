# Working in parallel on Spice Jam

Run `git spice start combat` from any checkout. Replace `combat` with a unique task name.
The command creates the sibling directory `spice-jam-combat` and branch `agent/combat` from
the revision serving [API](https://api.bananatriangles.com/seed.js). Work in that directory
and commit the task. Run `git spice deploy` there when ready to release.

Each agent can keep working while another releases. The deploy command waits for its turn.
Keep the process running until it reports the verified revision. There is no background daemon.
The command only releases to API. Public Spice still needs separate approval.

## What the queue does

1. Capture the submitted commit. Lock the release queue in the shared Git directory, read
   the live revision again and merge the submission in a disposable checkout. The working
   branches stay untouched. If the commit is already live, verify it and skip the restart.
2. Install dependencies and run the unit, mission, gameplay and Caladan tests. On macOS,
   the gameplay test uses `UNCAPPED=1` to keep Chrome's frame limit from throwing off the
   timed climbing check. Package the committed runtime and check its manifests.
3. Lock the API host, verify the active files and start a private candidate. Run the
   browser checks against that candidate through an SSH tunnel. Check the live revision,
   files and release link again before switching only the test service.
4. Verify the public API with the candidate's browser tests. On failure or a dropped
   session before acceptance, restore the previous release if the candidate is still active.
   Record success on the local `api-live` branch. Leave this branch free of checkouts.
5. Remove the submitted task checkout only if the queue created it, it still has the
   submitted commit and branch, and it has no edits, untracked files, ignored content or
   worktree lock. The shared guide links and an npm-generated `node_modules/` in a
   managed task are exempt. Branches are retained. Use
   `git spice deploy --keep` to keep the directory too.

## Exceptions

- `git spice status` lists the public and recorded revisions and checkout states.
- `git spice sync` verifies the current public build and fast-forwards `api-live`.
- `git spice check` exercises packaging, private staging and verification of the existing
  API revision, then discards the preview. It never switches services.
- For an older feature checkout, first review `git log api-live..HEAD`. Use
  `git spice deploy --existing` only if the entire branch is ready. It retains the checkout.
- On a conflict, merge the current API commit into the task branch, resolve and test it,
  commit the resolution, then resubmit. For a missing revision, fetch the relevant history.
  If the public history diverged from `api-live`, investigate the rollback before proceeding.
  A manual deployment bypasses the locks. Use the queue for every API switch.

## Installation on another development machine

Keep the primary checkout on the branch containing this tooling. From that checkout run
`python3 deploy/agents.py install`. This registers a repository-local alias, links existing
worktrees to the primary guides and installs a local post-checkout hook for new worktrees
if the hook is free. Existing instruction files and hooks are preserved. Only the primary
`AGENTS.md` needs editing. `CLAUDE.md` imports it.

Configure the API SSH destination and identity path in local Git settings `spice.host` and
`spice.identity`. Use the existing Tailscale connection and a known host key. The workflow
requires Python 3.9+, Git, curl, OpenSSH, Node, npm and the browser used by the game tests.
Run `git spice sync` to initialize the integration branch. These settings and the queue
are local to this clone. The host lock also protects switches by other installed clones.

Run the offline workflow tests with `python3 -B -m unittest discover -s deploy -p 'test_*.py'`.
