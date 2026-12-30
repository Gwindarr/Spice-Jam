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

Each release contains `server.js`, `game-rules.js`, `city-collision.js`, `vehicles.js`, `raptor-weapons.js`, `worms.js`, `worm-rules.js`, `race.js`, `static-files.js`, `world.js`, `tuning.js`, `storm.js`,
`index.html`, the package files, `client/`, `vendor/`, and `assets/`.
Install locked runtime dependencies in the release with `npm ci --omit=dev` before
switching the symlink. Keep releases root-owned and readable by the service user.
Do not include `.git`, credentials, review evidence, or development dependencies.

Validate a new release on a separate loopback port before changing `current`, then
restart only `spice-jam.service`. Check the public page and Socket.IO handshake.

```bash
systemctl status spice-jam --no-pager
journalctl -u spice-jam -n 50 --no-pager
curl -I https://api.bananatriangles.com/
```

To roll back, point `current` at a previously verified release and restart the service.
Game state is in memory; restarting clears players, scores, and the current map.
The old `/opt/vibejam2026` checkout and its untracked assets are retained for reference.
Its former PM2 process should stay stopped to avoid competing for port 3001.
