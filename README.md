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

- `server.js` runs the multiplayer game. `game-rules.js`, `race.js`, `vehicles.js` and `raptor-weapons.js` hold its rules.
- The page and server share the geography in `world.js` and `client/atlas.js` and the gameplay values in `tuning.js`.
- `client/` is everything the browser runs. `main.js` builds the world in order and runs the
  frame loop; each other file is one subject (`worm.js`, `lasgun.js`, `spice.js`, `hud.js`, ...).
  Shared live data is in `state.js`, and tunable numbers are in `config.js`.
- `player-model.js` builds the figure from `head.js`, `arms.js` and `legs.js`; `weapon-models.js` is the guns. `arms.js` poses arms, hands and held weapons; `weapon-pose.js` feeds it the player's and other
  players' actions. Where a hand holds each weapon is in `GRIPS` in `arms.js`.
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
Jump toward a cliff from below to catch it. The Harkonnen use their lift
belt instead.

On a narrow rock tip, press a direction and tap **Space** together to jump
without a run-up. While hanging, turn toward your landing and tap **Space**
to push off. You can also jump during the vault over the lip. The camera
looks down as you cross a crest so you can see the drop.

The new terrain types affect gameplay. For this prototype, exposed rock and
the salt crust use the existing solid-ground rules for noise, thumpers and worm
rides. Eight extra spice fields favour open sand outside the basin.

The 33 × 33 control points in `client/atlas.js` sit 250 m apart. The terrain
sampler blends neighbouring rules at world coordinates. A bounded cache holds
seeded outcrop descriptions. The client builds and releases meshes around the
camera through `client/terrain.js`, while the server uses the same functions
for ground and surface checks. The inner rock formations and spice nodes still
load at startup. The prototype keeps the single shared worm and race clock.

## Caladan (solo prototype)

Open [Caladan](http://127.0.0.1:3001/?solo&caladan) to launch directly, or start at
[Arrakeen's landing field](http://127.0.0.1:3001/?solo&port) and press **E**.
The Atlas also has a **Spaceport** pin. The surface shortcut starts you in
a thopter. Travel from the Arrakis Heighliner starts you in a Guild Lighter
in Caladan orbit. The desert simulation waits for you during the visit.

Pick the Raptor or [Dragonfly](http://127.0.0.1:3001/?solo&caladan&dragonfly)
before launch. You can switch from the pause screen to restart with the other
thopter. The Raptor boosts to 95 m/s with a 150-point hull. Its wings lift and
lower the body as it hovers. The four-wing Dragonfly boosts to 78 m/s with a
110-point hull. It turns more tightly, climbs faster, brakes harder and holds
position when you release the controls.

Aim with the mouse and hold **W** to fly through the arch straight ahead.
**A/D** strafe, **S** reverses, **Shift** boosts and **Space/C** change height.
Hard impacts damage the hull. A head-on collision at full boost can destroy
the craft and return you to Court Shoals after 2.5 seconds. Engine smoke
appears at 75% hull. At 50% the smoke darkens and sparks fly. At 25% both
engines catch fire. The effects leave steering and throttle unchanged. A loss
report shows the last hit and remaining hull through respawn. It distinguishes
impacts from storm damage.

Press **E** to dive over water or step out on land. The Drowned Court is just
ahead of the arrival point. **E** recalls your thopter at your current position.
**T** switches between light rain and a storm, **X** resets to the arrival point and **R** returns to
your departure spot on Arrakis. On touchscreens drag to steer and use the buttons.

In the Raptor, **G** cuts the engines in any weather. Build speed first, then
glide without burning fuel. Pitch down to gain speed, or trade speed for a
short climb. **G** restores power, as does touching down. Boost burns fuel
faster than cruise. An empty tank leaves reserve power for a slow flight home.
Land at the spaceport to refuel. Diving and recalling the Raptor keeps the
same fuel level.

Caladan starts under low cloud with light rain and mist along the cliffs.
Look for the amber beacons around the landing pad and the lit castle windows
on the approach. During a [storm](http://127.0.0.1:3001/?solo&caladan&storm), sustained
powered flight above 30 m/s builds wing strain. At 100%, the thopter takes
damage. Hover or glide to unload the wings. The storm wind can sustain the
Raptor's glide. Steer into the crosswind to hold a line.

The castle is to the left of the arch. Climb above the round landing pad and
press **E** to land, or start on foot at [Caladan Spaceport](http://127.0.0.1:3001/?solo&caladan&harbour).
Walk across the causeway to the castle courtyard or press **E** beside the Guild
Lighter to board.

### Fly between the Heighliners

1. From Caladan Spaceport, hold **Space + Shift** to burn straight up. The
   Lighter levels off at 1,444 m opposite the bay. Release and press **Space**
   again to fly higher. **E** faces the bay if you turned during ascent.
2. Hold **W** to enter the marked bay. Over the magnetic deck, press **E**
   for passage to the Arrakis Heighliner. You arrive on the landing ring.
3. On Arrakis, **W** takes you out of the bay. To travel back to Caladan,
   press **E** while hovering in the hold, or disembark from a landed
   Lighter and press **E** near the Navigator.
4. On arrival at Caladan, hold **W** to fly out toward the spaceport.
   When the pad is below you, hold **C** to descend. Below 150 m, press
   **E** to dock. Use **R** for a quick return to your original departure point.

### Boats and pirate patrols

Choose **Patrol boat** before launch or [start at sea](http://127.0.0.1:3001/?solo&caladan&boat).
**B** also boards a boat from the spaceport or while swimming in deep water.
Steer with **A/D**, use **W/S** for forward and reverse, and hold **Shift**
to boost. **E** lets you dive off the boat away from supply stops. The archipelago
extends 9.2 km from the centre. A spaceport marker guides you back from the outer islands.

Choose **Launch at West Sound** with the boat selected or [start on the west coast](http://127.0.0.1:3001/?solo&caladan&coast).
Head between the two rock stacks into a winding 7.35 km channel. Choose either
side of the islands at the forks or slip out to open sea. Boost into the swells
to jump. Set your direction before the crest because the hull carries its
momentum until it touches down. **T** brings rougher water. **X** restarts
at West Sound when launched there. The inner waters stay sheltered.

Pick a **Target** and launch **Pirate pursuit** in either thopter or the boat.
Each chase starts by a raided freighter in the trade lanes. Recover its
cargo to reopen that shipping lane. The status panel shows how far the pirate
has left to go before escaping.

- The [skiff](http://127.0.0.1:3001/?solo&caladan&boat&patrol=skiff) weaves between rock stacks in East Narrows and accelerates when hit.
- The [armoured corsair](http://127.0.0.1:3001/?solo&caladan&patrol=corsair) follows the cliffs of North Sound. Its cannon hits hardest and reloads fastest.
- The [air raider](http://127.0.0.1:3001/?solo&caladan&patrol=air) changes altitude over West Spires. It flies low enough for a boat to intercept.

On a boat or during a pursuit, the mouse aims independently of **A/D** steering.
The arrow shows your course. Hold the **right mouse button** to keep looking
off to one side or hold **Q** to centre the camera. In a thopter, use **Space/C**
to climb or descend during the chase. On touch, slide **▲** sideways to steer
and drag **Guns** to aim while firing.

When the brackets turn red, change course, altitude or duck behind an island.
The pirate aims at your predicted position. Within 200 m, line the sight up
with the diamond until it turns green. Fire short bursts with **left click**
or **F** to avoid overheating. Smoke hides the diamond and prevents the pirate
from lining up a new shot. Flank the smoke or keep firing by eye.

Once the engines stop, move within 55 m with a clear path and press **E** to
recover the cargo. On a boat the crates appear on your aft deck. **X** retries
the pursuit. Press **E** after recovery or outside pickup range to leave the
mission where you are.

Reopened lanes bring supply ships back to free roam. Follow the **Supply ship**
marker, slow below 12 m/s within 78 m and press **E** to repair your hull and
refuel a Raptor. To start there again, choose that **Target** in the launch
menu and select **Launch at** the region. Route unlocks and best interception
times stay in this browser. They apply only to Caladan.

The flight zone is bounded. The castle interior is closed. The prototype does
not transfer players, vehicles or items between servers.

## Arrakeen (solo)

The walled city stands on levelled rock at the southern foot of the Shield Wall. Open the
atlas and pick **Arrakeen** to start outside the main gate. The avenue runs north to the
Residency, the bazaar street crosses it, and the east gate leads to the landing field,
where a Raptor Scout waits beside a parked lighter. Stairs inside the main gate climb to
the top of the wall, and house walls can be climbed like rock.

`client/arrakeen.js` holds the layout, in metres from the city's centre, and
`client/city-kit.js` builds and merges the shapes and their collision. `world.js` levels
the ground wherever a terrain's `city` is set. Only solo play sets it: before the city can
go online, the server needs to know about its buildings for height limits and line of sight.

## Fabric glider (solo)

Start at **Shield Wall 01** in the [solo atlas](http://127.0.0.1:3001/?solo&atlas&seed=abcdef).
Face the gap and hold **Space** (touch **Jump**) through takeoff. Release
when the wing opens. You can also tap Jump again in midair. If you use a
lift belt, use the second tap so holding Jump can still power the belt.
**G** remains a shortcut at a drop.

Coast for about three seconds, then hold **D** for about a second and a
half to bank right down the pass. **A** banks left. With no movement input
you can look around freely. Hold **W** to turn toward your view.

- **C** dives for speed. Release to coast.
- **S** trades speed for lift. Hold it near the ground to flare for landing.
- On touch, steer with the stick, hold **Dive** to descend quickly and pull
  the stick back to flare.
- **Space** or **Fold** closes the open wing. Tap Jump again to reopen.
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
ends. One rider at a time, standing where they climbed on, anywhere
from head to tail. The worm is about 456 units long and 63 across (`wormBody*` in `tuning.js`). Against a moving target the worm usually lunges: its warning circle runs ahead of the
runner until just before it comes up (`wormChase*` in `tuning.js`); otherwise it settles on
a spot early and rises there. The server owns the ride (`wormMount`, `wormSteer`,
`wormDismount`); offline play runs the same rules in the page.

## Controls across modes

One rule for everything ridden or flown: the view points where you go, up and down included.

| | On foot | Climbing | Wing | Raptor Scout | Worm |
|---|---|---|---|---|---|
| View | turns you | looks | with W held: steers, dives and flares | steers; under way it also climbs and dives | steers |
| W / S | walk | up / down | follow the view / brake | speed / slow | faster / slower |
| Shift | run | | | jet | spur |
| Space | jump | leap off | fold | straight up | leap off, hold to glide |
| C | crouch | | dive | straight down | |
| E | use | | | in / out (landed) | on / off |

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
npm run test:arrakeen
npm run test:caladan
npm run test:traversal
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

The traversal check walks over a spire at 30, 60 and 120 FPS and checks
camera clearance, footing, and jumps from the tip, wall and vault. It also
checks the Raptor hull, canopy, engines, moving deck and flyover clearance at 20, 60 and 144 FPS,
and that the Dragonfly and Guild Lighter are solid exactly where they are drawn.

The play check covers climbing, holstering, weapon switching, worm riding and flight in solo
play, then checks multiplayer interactions, including a pilot taking off with another
player on the roof and a third watching. It prints the frame rate. Set `UNCAPPED=1`
to lift the display's limit and see how much room is left.

## Multiplayer rules

The server owns spice positions/yields, harvest timing, movement limits, damage,
projectile ammunition, and weapon cooldowns. Clients submit actions and render the
result. The deterministic terrain/placement model lives in `world.js`.

Local training NPCs have no shared authoritative health state: their kills award spice
in offline play only. Multiplayer atomic damage requires a validated hit on a shielded
player; local training explosions remain visual. PvP drops, patch harvesting, banking,
and worm interactions remain shared.

The Raptor Scout can climb to 450 m elevation. Hold **Space** on the approach
to clear the Shield Wall. The same ceiling applies on both sides of the ridge.

Each base also has a lighter, more agile Dragonfly Thopter with a steady hover
and a Guild Lighter, which can reach orbit and dock in the Heighliner (`client/space.js`). Hold
**Space + Shift** to climb to space. Up there the ship's nose goes wherever you
look, even at rest: look at the planet and press **W** to fly home. Its belly jets
burn only while climbing or settling, its main engines only while **W** or **Shift**
is held. No weapons work inside the Heighliner.

Every craft is solid exactly where it is drawn. Jump onto a parked Raptor, Dragonfly
or Guild Lighter to walk on its hull, canopy or engine pods.
With hand climbing, jump against a side and hold **W** to pull yourself up.
A vertical takeoff lifts anyone standing on top. You can move or jump freely,
but hard acceleration can slide you off the back. You keep some of the craft's
momentum when you leave the roof, and normal fall damage applies.
Moving wings and landing gear do not provide footing. Combat uses a separate hitbox.

The Raptor Scout has health, kept by the server (`vehicles.js`). Weapons do the same
damage to its hull as to a player, and a pilot aboard is not hurt while the hull holds.
Flying into rock damages it by closing speed, and two craft that touch while either is
flying destroy each other. The worm swallows a craft, and its pilot, that is on sand or
less than 90 units above it; a craft on its pad is left alone. A destroyed craft takes
its pilot with it and is back on its pad 30 seconds later. The numbers are in `tuning.js`.

Its pilot has two weapons, checked by `raptor-weapons.js` and drawn by
`client/raptor-weapons.js`. **Click** fires the nose guns: darts that take time to arrive,
turn only a little from the nose and jam if fired for too long. About a second of steady hits kills someone on
foot, though shields stop them. **Q** drops a thumper; the ring on the sand shows where it may
land, wider the higher the craft is. It breaks on rock. Landing on the team's own pad loads
another. Darts that hit sand make a noise there that grows with sustained fire, so strafing
draws the worm to the target, and firing makes a low craft louder.

See [Vultr deployment](deploy/README.md) for the service layout and rollback procedure.
