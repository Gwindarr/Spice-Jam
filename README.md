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
- The page and server share the geography in `world.js` and `client/atlas.js` and the gameplay values in `tuning.js`.
- `client/` is everything the browser runs. `main.js` builds the world in order and runs the
  frame loop; each other file is one subject (`worm.js`, `lasgun.js`, `spice.js`, `hud.js`, ...).
  Shared live data is in `state.js`, and tunable numbers are in `config.js`.
- A new file in `client/` is served, built and tested without being listed anywhere.
- Modules other than `config.js`, `state.js` and `scratch.js` import each other in circles, so they
  must not use another module's values while loading, only inside functions.

## Regional atlas

For a solo tour, open [the atlas](http://127.0.0.1:3001/?solo&atlas&seed=abcdef)
on the default local server. Press **M** or tap **Atlas** to reopen it. Pick a
numbered survey point or click the relief map, then choose **Explore here**.
After boarding a craft or riding a worm, dismount to move to another point.

Under **Paint regions**, choose a terrain type and drag on the map outside the
dashed square. **Undo stroke** reverts a stroke. **Apply & explore** rebuilds
the terrain and saves the painted chart and seed in the address bar. Bookmark
that URL to revisit the geography. **Restore original** followed by **Apply &
explore** restores the default chart. Closing without applying discards edits.
The chart does not save player progress. Online play ignores custom charts.

The 8 × 8 km sector is an original layout inspired by Frank Herbert’s
[cartographic notes in Dune](https://cdn4.libris.ro/userdocspdf/1356/Dune%20-%20Frank%20Herbert.pdf#page=4).
We compressed the distances and kept the original 4 × 4 km race in the centre.

| Region | How it plays |
| --- | --- |
| Inner basin | Two starting mesas, the original spice fields and the contested plume |
| Shield Wall | Stepped cliffs rise roughly 300 m above a northbound pass. Survey point 01 finds a ledge overlooking the gap. |
| Great Bled | Low open sand with scattered rocky refuges |
| Great Flat | A pale salt pan with a fractured surface |
| Habbanya Erg | Long, high dunes with steep sheltered faces |

On the Shield Wall, walking stops at steep edges. With hand climbing, face
the drop and hold **C + W** to lower yourself. On touch, ease the stick
forward. Release movement to hang, watch **Grip**, and rest on shelves to
recover. **W** climbs up, **S** climbs down and **Space** leaps away.
Jump toward a cliff from below to catch it. You can look around freely
while hanging or climbing. The Harkonnen use their lift belt instead.

The new terrain types affect gameplay. For this prototype, exposed rock and
the salt crust use the existing solid-ground rules for noise, thumpers and worm
rides. Eight extra spice fields favour open sand outside the basin.

The 33 × 33 control points in `client/atlas.js` sit 250 m apart. The terrain
sampler blends neighbouring rules at world coordinates. A bounded cache holds
seeded outcrop descriptions. The client builds and releases meshes around the
camera through `client/terrain.js`, while the server uses the same functions
for ground and surface checks. The inner rock formations and spice nodes still
load at startup. The prototype keeps the single shared worm and race clock.

## Shield Wall sietch (solo)

At **Shield Wall 01**, turn around from the launch ledge and walk through
the lit arch. Just before the closed inner doors, turn right into the side
passage, then right again to descend the stairs. The lower entrance opens
onto a small cliff shelf 84 m below the upper one.

To find the way up from the pass, look for stacked stones on the ledges.
With hand climbing, jump toward the rock, hold **W** to climb and rest
on the narrow shelf before the second ascent. On seed `abcdef`, approach
the foot of the climb from **X −347, Z −3114** facing west.

## Fabric glider (solo)

Start at **Shield Wall 01** in the [solo atlas](http://127.0.0.1:3001/?solo&atlas&seed=abcdef).
Face the gap and jump. Press **Space** (touch **Jump**) again in midair to
unfold the wing from the roll on your back. Pressing Jump during flight
leaves the wing open.
When facing a steep drop you can also hold Jump through takeoff or use **G**.
Holding Jump on rolling ground keeps the wing packed, even if the ground
falls away mid-jump. With a lift belt, holding Jump powers the belt, so
use the second tap to glide.

For a direct route down the pass, coast for three seconds and hold **D**
for about a second and a half to bank right. **A** banks left. With no
movement input you can look around freely. Hold **W** to turn toward your view.

For **ridge lift**, launch from Shield Wall 01 facing the rising sand across
the gap. Release the movement keys and coast. On seed `abcdef`, you can
climb over the opposite crest without steering. The wing holds its heading
unless you steer. The **Ridge lift** bar shows the strength of the updraft.
The signed number shows your vertical speed. A positive number means you
are climbing, even when **AGL** falls as the terrain rises beneath you.

Lift fades above the ridge, near the ground and over the open desert.
Diving or braking reduces how much of the updraft you catch.

- **C** dives for speed. Release to coast.
- **S** trades speed for lift. Hold it near the ground to flare for landing.
- On touch, steer with the stick, hold **Dive** to descend quickly and pull
  the stick back to flare.
- **Right-click** (touch **Cancel**) to close the wing. Press **Space**
  or tap **Jump** in midair to reopen it.
  Allow room for the cloth to fill. A late opening can still hurt.

The AGL meter shows height above the ground. The wing packs itself on
touchdown and frees both hands.

## Worm riding

When the worm leaves a breach it moves off slowly for a few seconds. Run to within 34
units and press E to climb on. Look where you want to steer. Press Space or tap
Leap to jump off. In solo play, hold **Space** or **Leap** to glide off
the worm, or tap Jump a second time during the leap. **G** and the touch
**Glide** button launch directly. Build up speed first for more lift.
Watch for the rock warning when approaching a bank.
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
npm run test:atlas
npm run test:play
```

The browser check starts a disposable local server and uses keyboard movement to
reach the starter field, harvest and return to the bank. It also checks rendering,
movement after reconnection and mobile startup. On macOS it uses installed Google
Chrome. Elsewhere it uses Playwright Chromium. Set `CHROME_PATH` to override the browser
executable. Set `REVIEW_OUTPUT` to save screenshots and a JSON result.

The atlas check tests gliding and climbing at 20, 60 and 144 FPS, crosses a region
boundary at jet speed, compares browser and server heights, and tests painting,
undo, link reload, reset and touch controls.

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

See [Vultr deployment](deploy/README.md) for the service layout and rollback procedure.
