# Spice Jam

`Spice Jam` is a Dune-inspired desert survival prototype where players harvest spice, manage worm sign, and evade a massive sandworm.

## Run

Install dependencies, start the local game server, and open the served page:

```bash
npm install
npm start
```

Then visit `http://localhost:3001`.

For auto-restart during development:

```bash
npm run dev
```

The server serves both the static game files and the local Socket.IO multiplayer endpoint. To use a different port, run `PORT=4000 npm start` and open `http://localhost:4000`.

The default bind address is `127.0.0.1`. For LAN testing, explicitly set `HOST=0.0.0.0`.

## Spice race

The first connection starts a five-minute team race. Follow the arrow to spice, hold
E to harvest, then follow it home and press E at your bank. The richest field sits
between the two bases. Both teams get its bearing after 30 seconds. It erupts at
1:15 elapsed and refills at 3:00. The first team to bank any spice from that field
earns five extra points. Dropped and recovered plume spice still counts.

When time runs out, harvesting and pickups close. Couriers have 20 seconds to
deliver what they already carry. The higher bank total wins. After ten seconds of
results, everyone returns to base for the next race. Offline play has no round timer.
The server runs the clock and scoring in `race.js`. The compass and distant plume
live in `client/race-hud.js`.

## Code layout

- `server.js` runs the multiplayer game. `game-rules.js`, `race.js` and `vehicles.js` hold its rules.
- `world.js` is the map and `tuning.js` the gameplay numbers: the server and the page both load them.
- `client/` is everything the browser runs. `main.js` builds the world in order and runs the
  frame loop; each other file is one subject (`worm.js`, `lasgun.js`, `spice.js`, `hud.js`, ...).
  Shared live data is in `state.js`, and tunable numbers are in `config.js`.
- `player-model.js` builds the figure from `head.js`, `arms.js` and `legs.js`; `weapon-models.js` is the guns. `arms.js` poses arms, hands and held weapons; `weapon-pose.js` feeds it the player's and other
  players' actions. Where a hand holds each weapon is in `GRIPS` in `arms.js`.
- A new file in `client/` is served, built and tested without being listed anywhere.
- Modules other than `config.js`, `state.js` and `scratch.js` import each other in circles, so they
  must not use another module's values while loading, only inside functions.

## Map

The desert is 4,000 units across. Its size, the two team bases, and the number of spice
patches and rock outposts are set once in `CONFIG` at the top of `world.js`; the server
and the page both read it. Each team spawns and banks at its own base. The page builds
terrain in tiles around the camera, so the map can grow without a longer load.

## Worm riding

When the worm leaves a breach it moves off slowly for a few seconds. Run to within 34
units and press E to climb on. Look where you want to steer. Press Space or tap
Leap to jump off. Watch for the rock warning when approaching a bank.
A ride lasts up to 50 seconds, the worm will not cross rock, and it dives when the ride
ends. One rider at a time. The server owns the ride (`wormMount`, `wormSteer`,
`wormDismount`); offline play runs the same rules in the page.

## Visuals

Sand ripples, dust, the worm model and the final colour pass live in `client/fx.js`. They are
rendering only and read game state without changing it. Desktop browsers render through
a glow and grading pass when half-float targets are available. Add `?post=0` to the
URL to turn that pass off. Phones skip it.

The game uses WebGL 2 with Three.js r188 and three-mesh-bvh 0.10.1. Both are pinned
as development dependencies. The client loads the checked-in files under `vendor/`
so production can still use `npm ci --omit=dev`. After changing either dependency,
run `npm run vendor:three` and include the generated modules and licenses in the release.

## Checks

```bash
npm ci
npm run vendor:three -- --check
npm test
npx playwright install chromium
npm run test:browser
npm run test:play
```

The browser check starts a disposable local server and uses keyboard movement to
reach the starter field, harvest and return to the bank. It also checks rendering,
movement after reconnection and mobile startup. On macOS it uses installed Google
Chrome. Elsewhere it uses Playwright Chromium. Set `CHROME_PATH` to override the browser
executable. Set `REVIEW_OUTPUT` to save screenshots and a JSON result.

The play check covers climbing, holstering, weapon switching, worm riding and flight in solo
play, then connects two players and checks what one sees of the other. It prints the frame
rate. Set `UNCAPPED=1` to lift the display's limit and see how much room is left.

## Multiplayer rules

The server owns spice positions/yields, harvest timing, movement limits, damage,
projectile ammunition, and weapon cooldowns. Clients submit actions and render the
result. The deterministic terrain/placement model lives in `world.js`.

Local training NPCs have no shared authoritative health state: their kills award spice
in offline play only. Multiplayer atomic damage requires a validated hit on a shielded
player; local training explosions remain visual. PvP drops, patch harvesting, banking,
and worm interactions remain shared.

The Raptor Scout has health, kept by the server (`vehicles.js`). Weapons do the same
damage to its hull as to a player, and a pilot aboard is not hurt while the hull holds.
Flying into rock damages it by closing speed, and two craft that touch while either is
flying destroy each other. A destroyed craft takes its pilot with it and is back on its
pad 30 seconds later. The numbers are in `tuning.js`.

See [Vultr deployment](deploy/README.md) for the service layout and rollback procedure.
