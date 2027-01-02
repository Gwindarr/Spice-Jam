# Vultr deployment

One Vultr server runs two copies of the game behind Caddy:

| Address | Purpose | Service | Port | Releases |
|---|---|---|---|---|
| `https://spice.bananatriangles.com` | where people play | `spice-jam` | 3001 | `/opt/spice-jam/` |
| `https://api.bananatriangles.com` | live test of the next release | `spice-jam-test` | 3003 | `/opt/spice-jam-test/` |

Each copy serves its own page and its own Socket.IO, so players on one never meet players
on the other. A release goes to the test copy first; once it has been played there, the
same release folder is copied to `/opt/spice-jam/releases/` and `current` is switched.

Port 3002 belongs to another project on the same server. The certificate covers every
`bananatriangles.com` subdomain, and both DNS records go through Cloudflare to this server.
The Caddy sites for the two addresses differ only in the port they proxy to.

Each page connects back to whatever address served it, and other sites cannot open a game
connection. The `spice-jam` systemd service runs as the dedicated `spice-jam` user, using
`/opt/node-v22/bin/node`. Releases live in `/opt/spice-jam/releases/`; the
`/opt/spice-jam/current` symlink selects the active release. The service has a read-only
filesystem view and cannot access home directories. Its definition is in
[`spice-jam.service`](spice-jam.service); the test copy's is
[`spice-jam-test.service`](spice-jam-test.service).

## Test on API first

1. Identify the commit currently running on API from the `X-Spice-Revision` header
   on `https://api.bananatriangles.com/seed.js`. For an older release without
   that header, match the deployed source files to a commit before switching.
2. Merge the active API work and the feature changes. Test the combined checkout with
   `npm test`, `npm run test:operation`, `npm run test:play` and `npm run test:caladan`.
3. Run `npm run package:api -- <active-commit>` from a clean checkout. It checks
   ancestry and creates `review/release-<revision>/` containing the runtime archive,
   the base revision and two SHA-256 manifests. The archive includes the entry points,
   `server/`, `shared/`, `client/`, `vendor/`, `assets/` and the package manifest and lockfile.
4. On the test host, compare the live files in `/opt/spice-jam-test/current`
   with `base.sha256` using `sha256sum -c`. Stop on any difference and merge
   those changes first. Extract `api.tar.gz` into a new release directory,
   verify `release.sha256` there and install with `npm ci --omit=dev`.
   Keep releases root-owned and readable by the service user.
5. Start the candidate on a separate loopback port with the test service’s `WORMS=4`. Use an SSH forward to
   test it with `GAME_URL=http://127.0.0.1:<port> npm run test:api`. Recheck
   the previous release is still active before switching the test symlink.
   Restart only `spice-jam-test.service`.
6. Run `npm run test:api` with no overrides. It checks the public server revision,
   client files, missions, team switching, pause screen, vehicle armor, explosions
   and multiplayer snapshot. Record the revision and result before calling it live.

## API event controls

The test service reads `STORM_ADMIN_KEY` from the optional root-only file
`/etc/spice-jam-test-events.env`. Keep it outside the release and use the same
environment file on the isolated candidate. Without the key, requests fail closed.
Enter the key in Admin → Multiplayer events. The tab remembers it for the session.
Never put the key in a URL or commit it.

## Promotion

After approval on API, promote the same verified release directory to
`/opt/spice-jam/releases/`. Only this step changes the Spice site and restarts
`spice-jam.service`. Check the public page and Socket.IO handshake after switching.

To roll back, point `current` at a previously verified release and restart the service.
Game state is in memory; restarting clears players, scores, and the current map.
The old `/opt/vibejam2026` checkout and its untracked assets are retained for reference.
Its former PM2 process should stay stopped to avoid competing for port 3001.
