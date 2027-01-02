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

## Solo missions

Press **Esc** to hide the gameplay HUD and free the mouse for a screenshot.
Click the game to resume. **Admin → Play as** switches sides and restarts
the objective where you are. After a win or loss, **R** replays the mission
from the selected faction’s base. An explicit map seed carries over.

On the API test site or localhost, choose **Admin → Test activities** and
select **Fremen mission** or **Harkonnen mission**. The mission waits until
you approach your first objective. Use **E** beside your aircraft to board,
hold **Space** to gain altitude and follow the compass.

| Start | First objective | Counterattack |
| --- | --- | --- |
| [Fremen at Sietch Safra](http://localhost:3001/?solo&mission&team=fremen) | Fly the Dragonfly east or cross the ridge on foot. Defend the West Watch generators. | Destroy the harvester or plant a thumper on the sand beside it and escape the breach. |
| [Harkonnen at Arrakeen](http://localhost:3001/?solo&mission&team=harkonnen) | Climb above the city in the Raptor and fly west to protect the harvester. | Scout the two ridges and knock out the generators outside East Well and West Watch. |

At West Watch, two shielded Harkonnen scouts can turn on your aircraft.
At the harvester, watch for moving sand to the south and Fremen gliders
coming off the northern cliffs. Flying within 16 metres of a hidden fighter
flushes them out. A glint on a raised launcher gives you 2.5 seconds to
interrupt the shot. Raiders move after firing. On foot, crouch to approach
quietly. If a raider hears you, sees you or takes a hit, expect a sidestep,
a knife at close range or rifle fire across open ground. Once a raider
spots you, one other fighter can swing around your flank while the rest
keep firing at the harvester. Break sight behind the crawler or a ridge
and move quietly away from where they last saw you.

Four direct rocket hits destroy the harvester. Aircraft missiles and the
Harkonnen Hammer ignore friendly objectives and targets behind terrain
when acquiring a lock. Direct fire and explosions can still damage allies.

Eliminate the attackers or hold for 75 seconds. East Well is beyond the
Shield Wall. An outpost goes dark when its generators fall.
The rock shelter remains. The Fremen need both outposts intact and earn 10 spice
for winning. The Harkonnen need the harvester intact and earn 12 spice.
Dying returns you to your own base while the fight continues. After the result,
press **R** or tap the result on mobile to replay, or carry on exploring.

Use [Sandbox](http://localhost:3001/?solo&sandbox) for the original training
grounds and free flight. [Multiplayer](http://localhost:3001/) has its own bases and
team scores.

## Spice race

Off by default: multiplayer has no rounds or timer, and the richest field erupts
1:15 after someone joins an empty server, then every 2:45. Run the server with
`SPICE_RACE=1` to bring the race back. The rest of this section describes it.

The first connection then starts a five-minute team race. Follow the arrow to spice, hold
E to harvest, then follow it home and press E at your bank. The richest field sits
between the two bases. Both teams get its bearing after 30 seconds. It erupts at
1:15 elapsed and refills at 3:00. The first team to bank any spice from that field
earns five extra points. Dropped and recovered plume spice still counts.

When time runs out, harvesting and pickups close. Couriers have 20 seconds to
deliver what they already carry. The higher bank total wins. After ten seconds of
results, everyone returns to base for the next race. Offline play has no round timer.
The server runs the clock and scoring in `server/race.js`. The compass and distant plume
live in `client/missions/race-hud.js`.

## Code layout

Keep private rules and network handlers in `server/`. The browser can request every module in `shared/`, including the player-name filter, terrain data and simulation rules. Keep credentials and private session data out of that directory.

- `server.js` runs the multiplayer game. `server/game-rules.js`, `server/race.js`, `server/vehicles.js`, `server/raptor-weapons.js`, `server/worms.js` and `server/worm-rules.js` hold its rules. Start it with `WORMS=4` (1 to 16, default 1) for several worms.
- The page and server share the geography in `shared/world.js` and `shared/atlas.js` and the gameplay values in `shared/tuning.js`.
- `client/` is everything the browser runs. `main.js` builds the world in order and runs the
  frame loop. Feature modules handle individual systems.
- `client/world/` contains the planet boundaries, seed helpers and collision queries. Its `arrakis/`, `caladan/` and `space/` directories contain the locations and travel systems.
- `client/multiplayer/` contains the Socket.IO connection, remote player models and combat effects, player identity helpers and the synchronized world clock.
- `client/missions/` groups spice objectives, the race HUD, patrols, solo encounters and the Caladan convoy. Both runtimes load `shared/patrol.js`.
- `client/vehicles/` contains flight, aircraft systems and the harvester display. The browser and server both use `shared/thopter-hitboxes.js` and `shared/thopter-kit.js`.
- `client/worms/` handles worm behavior, breaches, riding, sand funnels, noise and thumpers.
  Online, `worm-fleet.js` keeps one record per worm the server reports, each with its own body,
  breach visuals and reins, and draws them all. The single-worm values the HUD, camera and riding
  code read (`worm`, `state.wormNet*`, `state.wormTarget`) follow the worm that matters to this
  player: the one they ride, else the one attacking or nearest them. Solo play has one worm.
  Shared live data is in `state.js`, and tunable numbers are in `config.js`.
- `client/player/death.js` simulates falling bodies. `client/weapons/lasgun-death.js` turns a body to ash,
  `client/effects/blood.js` marks a knife cut, and `client/weapons/blast.js` handles area damage.
- `client/player/` owns controls, camera, movement, climbing, gliding and spawning.
  At startup, `main.js` supplies each system with its dependencies before spawning the player.
  Keep imports from `main.js` out of player, worm, weapon and audio modules and `world/collision.js`. `client/core/viewport.js` owns camera
  creation and resizing the renderer and effects.
  `player-model.js` builds the figure from `head.js`, `arms.js` and `legs.js`. The `GRIPS`
  table in `arms.js` defines where the hands hold each weapon. `animation.js` runs the same
  stride, climbing, holster and joint sequence for local and remote players on both planets.
  `weapon-pose.js` handles aim, recoil, reloads and knife timing, including the immediate
  pose needed to place a shot before recoil.
- `client/weapons/` groups handheld combat, trigger input and targeting. `weapon-models.js`
  builds the guns and `muzzle.js` checks clearance from the chest to the muzzle.
  Aircraft weapons remain separate.
- `client/audio/` contains the sound bank (`bank.js`), surface footsteps and directional worm audio. Recordings live in `assets/audio/`.
- The server, release package and public route test include nested files under `client/`. Update explicit file paths in `test/api.cjs` when moving modules.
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

The 12 × 12 km sector is an original layout inspired by Frank Herbert’s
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
rides. Eight spice fields lie outside the basin in the original 8 km sector.
Another twelve fill the new 2 km border. Old chart links keep their painted
terrain in the centre and generate the surrounding desert automatically.

The 49 × 49 control points in `shared/atlas.js` sit 250 m apart. The terrain
sampler blends neighbouring rules at world coordinates. A bounded cache holds
seeded outcrop descriptions. The client builds and releases meshes around the
camera through `client/world/arrakis/terrain.js`, while the server uses the same functions
for ground and surface checks. The inner rock formations and spice nodes still
load at startup. The prototype keeps the single shared worm and race clock.

## Arrakeen

The walled city stands on levelled rock at the southern foot of the Shield Wall.
Fly toward the **Arrakeen outfitter** marker in solo or multiplayer. In solo play, you can
also open the atlas and pick **Arrakeen** to start outside the main gate. The avenue runs north to the
Residency, the bazaar street crosses it, and the east gate leads to the landing field,
where a Raptor Scout waits beside a parked lighter. Stairs inside the main gate climb to
the top of the wall, and house walls can be climbed like rock.

`shared/arrakeen.js` holds the layout, in metres from the city's centre, and
`shared/city-kit.js` builds and merges the shapes and their collision. `shared/world.js` levels
the ground wherever a terrain's `city` is set. The server uses the same solid geometry
for building height limits and line of sight in `server/city-collision.js`.

## Guild travel to Caladan

Board a Guild Lighter with **E** at either team's base. Fly up to the Heighliner
and follow the beacon through its side bay. In the hold, press **E** and select
**5 · Caladan** to take the Lighter into Caladan orbit. Alternatively, land,
walk to the Navigator and choose the same destination to arrive on foot at
the harbour. Your team, health, equipment and cargo travel with you.

The Raptor sits west of the gold ring, with a Lighter to the east and a
Dragonfly at Smugglers' Cove. Go to the eastern rim of the quay or swim to a
patrol boat and press **E** to board. Use **W/S** for throttle and **A/D** to
steer. Press **E** to leave it. In the water, swim up to the quay, face it and
hold **Space** to climb out. At the harbour's gold ring or in the orbital
hold, press **E** and choose **1 · Arrakis** to return.

The multiplayer server checks both ports, tracks the aircraft and boats,
and uses the same island and dock heights as the renderer. Run
`npm run test:passage` for the multiplayer round trip and `npm run test:voyage` for
the solo controls and island checks. A quick reload keeps your position on the
deck or at the harbour. After 30 seconds with nobody connected, boats return
to their moorings and empty aircraft return to their pads. Aircraft carrying
cargo stay where they landed.

On API and localhost, **Admin → Test activities → Caladan** starts you on foot
at [Caladan Spaceport](http://127.0.0.1:3001/?solo&planet=caladan).
At [Smugglers' Cove](http://127.0.0.1:3001/?solo&planet=caladan&at=hideout),
take the steps from the pier to the moored skiff. From the water, swim up
either end of the steps beside the amber lamps to get back onto the landing.

## Caladan flight prototype

The [standalone flight test](http://127.0.0.1:3001/?solo&caladan) is available
by direct link on API and localhost. It has its own launch screen and controls.

Pick the Raptor or [Dragonfly](http://127.0.0.1:3001/?solo&caladan&dragonfly)
before launch. You can switch from the pause screen to restart with the other
thopter. Both use the Arrakis controls, chase camera and flight performance
for a standard pad launch. With a full tank the Raptor boosts to about 96 m/s and the Dragonfly
to 88 m/s. The Raptor has a 150-point hull. The Dragonfly turns more tightly,
climbs faster and has a lighter 110-point hull on Caladan.

In free flight, pursuit and convoy escort, steer with the mouse and hold **W**
to fly where you look. **A/D** strafe, **Shift** boosts even from a hover and
**Space/C** change height. **S** brakes. Hold it past a stop to descend.
On Caladan, hold the **right mouse button** to aim without changing course.
Release it to return to your original view. On touch, drag to steer, push the
flight stick past the ring to boost, and pull back to brake and land.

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
short climb. **G** restores power, as does touching down. Both thopters burn
fuel faster under boost and descend when the tank runs dry. Land at the
spaceport to refuel. Diving and recalling a thopter keeps the same fuel level.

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
   Lighter levels off at 1,439 m opposite the side bay. Release and press **Space**
   again to fly higher. **E** faces the bay if you turned during ascent.
2. Hold **W** to enter the marked bay. Over the magnetic deck, press **E**
   for passage to the Arrakis Heighliner. You arrive on the deck facing the bay.
3. On Arrakis, **W** takes you out of the bay. Choosing Caladan from the
   Navigator’s menu now takes you to the main game's third-person world.
   **R** is a quick return only while the standalone test is active.

### Convoy escort

Select **Convoy escort** at launch, or start in [a Raptor](http://127.0.0.1:3001/?solo&caladan&convoy)
or [a patrol boat](http://127.0.0.1:3001/?solo&caladan&boat&convoy). The Dragonfly can fly escort too.
Get the freighters Tern and Gull through the amber buoys in North Sound.
Each can take two hits and sinks on the third. Saving one ship counts as a partial rescue.

- In a thopter, ease off **W** to stay near the ships. In the boat, hold **W**
  to match convoy speed and steer with **A/D**. **Shift** boosts either craft.
- Aim at the green diamond and fire with **Click** or **F**. Five hits sink a skiff.
  If it has already launched, shoot the torpedo itself. One hit stops it.
- Press **V** or tap **Pulse** to destroy all torpedoes within 180 m. The pulse
  recharges in 14 seconds. Time it to stop both sides of a pincer attack.
- **X** starts a fresh escort. **E** returns to free roam where you are.
  The run takes about 70 seconds and requires no unlocks or saved progress.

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

### Smugglers' Cove

A hidden anchorage in the South Spires, 6.5 km from the spaceport. Choose **Start at
Smugglers' Cove** before launch or [start there on foot](http://127.0.0.1:3001/?solo&caladan&hideout).
A ring of crags encloses a lagoon. Boats enter round either end of the rock that screens
the one sea gap on the southern side. Thopters drop in over the cliffs and land on the
deck with **E**. From the deck, **B** takes the boat from the pier and **E** calls your
thopter. **X** returns you to the deck. `shared/caladan/cove.js` holds the layout.

Pick a **Target** and launch **Pirate pursuit** in either thopter or the boat.
Each chase starts by a raided freighter in the trade lanes. Recover its
cargo to reopen that shipping lane. The status panel shows how far the pirate
has left to go before escaping.

- The [skiff](http://127.0.0.1:3001/?solo&caladan&boat&patrol=skiff) weaves between rock stacks in East Narrows and accelerates when hit.
- The [armoured corsair](http://127.0.0.1:3001/?solo&caladan&patrol=corsair) follows the cliffs of North Sound. Its cannon hits hardest and reloads fastest.
- The [air raider](http://127.0.0.1:3001/?solo&caladan&patrol=air) changes altitude over West Spires. It flies low enough for a boat to intercept.

On a boat, the mouse aims independently of **A/D** steering.
The arrow shows your course. Hold the **right mouse button** to keep looking
off to one side or hold **Q** to centre the camera. On touch, slide **▲** sideways to steer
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
refuel either thopter. To start there again, choose that **Target** in the launch
menu and select **Launch at** the region. Route unlocks and best interception
times stay in this browser. They apply only to Caladan.

The flight zone is bounded. The castle interior is closed. The prototype does
not transfer players, vehicles or items between servers.

## Shield Wall sietch (solo)

The sietch is hidden: nothing in the game points to it. At **Shield Wall 01**,
turn around from the launch ledge and walk up to the rock face behind you.
A hairline seam in the stone marks the door seal. From within a few metres,
press **E** to slide it aside; it shuts again once you have gone.

Inside, the hall leads to:

- **Lookout and wind trap**: the doorway in the hall's left wall, near the back.
  A stair climbs to a room with a slit over the pass.
- **Quarters**: before the closed inner doors, turn right into the side passage
  and go straight on at its end. Four cells open off a short spine.
- **Water cache**: carry on past the cells and down the stair to the basin.
- **Lower entrance**: from the side passage, turn right again to descend the
  stairs. A second door seal opens onto a small cliff shelf 84 m below the upper one.

To find the way up from the pass, look for stacked stones on the ledges.
With hand climbing, jump toward the rock, hold **W** to climb and rest
on the narrow shelf before the second ascent. On seed `abcdef`, approach
the foot of the climb from **X −347, Z −3114** facing west.

## Fremen glider

Start at **Shield Wall 01** in the [solo atlas](http://127.0.0.1:3001/?solo&atlas&seed=abcdef).
Face the gap and hold **Space** (touch **Jump**) through takeoff. Release
when the wing opens. You can also tap Jump again in midair. Only Fremen
carry the wing: a Harkonnen has the lift belt instead and cannot glide.
**G** remains a shortcut at a drop.

Coast for about three seconds, then hold **D** for about a second and a
half to bank right down the pass. **A** banks left. With no movement input
you can look around freely. Hold **W** to turn toward your view.

For **ridge lift**, launch from Shield Wall 01 facing the rising sand across
the gap. Release the movement keys and coast. On seed `abcdef`, you can
climb over the opposite crest without steering. The **Ridge lift** bar shows
the strength of the updraft, and the signed number shows your vertical speed.
Lift fades above the ridge, near the ground and over the open desert.
Diving or braking reduces how much of the updraft you catch.

- **C** dives for speed. Release to coast.
- **S** trades speed for lift. Hold it near the ground to flare for landing.
- On touch, steer with the stick, hold **Dive** to descend quickly and pull
  the stick back to flare.
- **Space** or **Fold** closes the open wing. Tap Jump again to reopen.
  Allow room for the cloth to fill. A late opening can still hurt.

The AGL meter shows height above the ground. The wing folds away on
touchdown and frees both hands. Stowed, it is a slim folded frame worn flat on the back,
and only someone who can glide wears one.

## Sandcomb harvester (prototype)

The Sandcomb works the spice fields in every match and in solo play.
The solo mission targets a separate stationary harvester at the spice cut.
The server runs it online, so everyone sees the same machine in the same place.

- It rolls at 5 m/s to the nearest live field it can reach over sand, rakes it for
  22 seconds and clears it. Spice blows and the starter fields by each base are left alone.
- Six fields fill its hoppers (the sight glasses on the hoppers show the level). Full
  hoppers wait 40 seconds and are then emptied. That stands in for a lift that does not exist yet.
- You can walk up the stern ramp and stand anywhere on it. It carries you, and the deck
  counts as off the sand.
- Rolling is noisy and raking is very noisy, so it draws the worm when players are within
  about 420 m. A worm that surfaces under it takes it; another arrives at its start point
  45 seconds later. Solo play does not have the worm taking it yet.
- The admin panel shows what it is doing. In solo play you can go to it or bring it to you.
- `HARVESTER_AT="x,z,heading"` on the server starts it at a chosen spot, for tests.

The rules are in `shared/harvester.js` (shared), the model in `assets/sandcomb.js`, and the
on-screen side in `client/vehicles/harvester.js`.

## Storm

A storm never starts by itself. In solo play the Admin panel has **Call storm**, **Jump to peak** and **Clear**. Online, any player on a server running with `SANDBOX_EVENTS=1` can use **Admin → Multiplayer events** to control storms, call or clear patrols and summon a worm on sand.

- The storm is a round cell of blowing sand, turning slowly, that travels down the prevailing wind (north-west to south-east) and off the map in about three and a half minutes. It is wider than the map, so from the ground its edge is a wall from horizon to horizon with no way round; from orbit it is a spiral disc. **Call storm** sends it across the middle of the map; **Jump to peak** puts its middle over you. A line at the top of the screen says which way it lies and how far off its wall is.
- Inside it you can see about 70 m. On foot in the open you lose health, and die in about 14 seconds at its thickest. Shelter is the lee of a rock formation or cliff, a wall close upwind of you, the sietch, Arrakeen, or the Heighliner. An ordinary dune is no shelter.
- The landmark rock formations come in eight shapes and many sizes: wall, horseshoe, mesa, outcrop, spires, arch, pinnacle and stacks. The first four are solid and shelter anyone close in their lee (a wall lies across the wind; a horseshoe opens downwind and is calm inside). The wind goes straight through the other four. `shared/world.js` picks each landmark's shape from its seed, so the server and every page agree.
- A pilot takes no damage, but the craft is pushed downwind and buffeted. The storm is full strength up to 240 m and gone by 440 m, so it can be flown over.
- `shared/storm.js` is shared by the server and the page: it answers "how strong is the storm at this point now" for a travelling cell and for a ring that closes on a point. The ring is not used in play yet.

## Worm riding

When the worm leaves a breach it moves off slowly for a few seconds. Run to within 34
units and press E to climb on. Look where you want to steer. Press Space or tap
Leap to jump off. In solo play, hold **Space** or **Leap** to glide off
the worm, or tap Jump a second time during the leap. **G** and the touch
**Glide** button launch directly. Build up speed first for more lift.
Watch for the rock warning when approaching a bank.
A ride lasts while the worm has energy (`wormEnergy*` in `shared/tuning.js`: 90 seconds to start, more for
each spice patch it eats, less when spurred), the worm will not cross rock, and it dives when the ride
ends. One rider per worm, standing where they climbed on, anywhere
from head to tail. The worm is about 456 units long and 63 across (`wormBody*` in `shared/tuning.js`). Against a moving target the worm usually lunges: its warning circle runs ahead of the
runner until just before it comes up (`wormChase*` in `shared/tuning.js`); otherwise it settles on
a spot early and rises there. The server owns the ride (`wormMount`, `wormSteer`,
`wormDismount`); offline play runs the same rules in the page.

The sand starts flowing inward during the warning. A standard worm pulls from 90 world
units out and strikes within 36. Both radii scale with its size. Sprint away early and
jump while moving to clear the fastest sand. A jump over the mouth can still get you
swallowed. Rock and the decks of vehicles are out of the current.

## Controls across modes

One rule for everything ridden or flown: the view points where you go, up and down included.

| | On foot | Climbing | Wing | Raptor Scout / Dragonfly | Worm |
|---|---|---|---|---|---|
| View | turns you | looks | with W held: steers, dives and flares | steers; under way it also climbs and dives | steers |
| W / S | walk | up / down | follow the view / brake | speed / slow | faster / slower |
| Shift | run | | | jet | spur |
| Space | jump | leap off | fold | straight up | leap off, hold to glide |
| C | crouch | | dive | straight down | |
| Ctrl | hold to crouch, double-tap to roll forward | | | straight down | |
| V | hold to hide on sand as Fremen | | | | |
| E | use | | | in / out (landed) | on / off |

On foot, steer a jump with the movement keys. A forward roll follows the view
and lets you turn a little with **A/D**. Hold **W + Shift** to run out of it.

For cover, stand still on sand with the shield off and hold **V**. It crouches automatically, so release **Ctrl** first. The cloak
takes just over a second to settle. It hides you from distant guards for up
to 15 seconds. Moving or releasing **V** ends it, followed by a 10-second
cooldown. Nearby guards still see you. The cloak gives no damage protection
against weapons, explosions, vehicles or worms.

## Visuals

Sand ripples, dust, the worm model and the final colour pass live in `client/effects/fx.js`. They are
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
npm run test:voyage
npm run test:traversal
npm run test:play
npm run test:death
npm run test:operation
npm run test:worms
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
and that both Dragonflies and the Guild Lighter are solid exactly where they are drawn.

The operation check boards and launches both aircraft, verifies each respawn,
then exercises the raid, missile hits, worm damage and both mission outcomes.

The play check covers climbing, holstering, weapon switching, worm riding and flight in solo
play, then checks multiplayer interactions, including a pilot taking off with another
player on the roof and a third watching. It prints the frame rate. Set `UNCAPPED=1`
to lift the display's limit and see how much room is left.

The worms check starts a server with four worms. It checks the page keeps one worm per server
worm at the right size, brings up the worm of the player's own range with a thumper while the
others stay down, rides it, checks a second page sees the rider on that worm, and prints the
frame time with none, one and four worms on screen at desktop and phone sizes. Set `WORM_SHOTS`
to a folder to keep screenshots.

## Multiplayer rules

The server owns spice positions/yields, harvest timing, movement limits, damage,
projectile ammunition, and weapon cooldowns. Clients submit actions and render the
result. The deterministic terrain/placement model lives in `shared/world.js`.

Local training NPCs have no shared authoritative health state: their kills award spice
in offline play only. Multiplayer atomic damage requires a validated hit on a shielded
player or vehicle. The server rolls once and broadcasts the outcome and blast sizes.
Local training explosions leave networked players and vehicles unharmed.

The Raptor Scout can climb to 450 m elevation. Hold **Space** on the approach
to clear the Shield Wall. The same ceiling applies on both sides of the ridge.

Each base also has two Dragonflies and a Guild Lighter. The Lighter can reach orbit
and dock in the Heighliner (`client/world/space/space.js`). Hold
**Space + Shift** to climb to space. Up there the ship's nose goes wherever you
look, even at rest: look at the planet and press **W** to fly home. Its belly jets
burn only while climbing or settling, its main engines only while **W** or **Shift**
is held. No weapons work inside the Heighliner.

The Heighliner is a closed hull three kilometres long, hanging over the middle of the
map. The only way in is one lit bay in its port flank (the side facing the Fremen
base); the beacon points at it. Fly in level, brake with **S** and settle with **C**
on a berth in the cargo hold. The hold carries House frigates racked three high;
ramps lead up to gantries along both sides and a bridge across the aisle. At the
stern end stands the Navigator's sealed tank: press **E** beside it to fold space.
The hull, the ships, the cargo and the tank are all solid, and you can land on the roof.
Walking out of the bay mouth is a long fall.

Every craft is solid exactly where it is drawn. Jump onto a parked Raptor, Dragonfly
or Guild Lighter to walk on its hull, canopy or engine pods.
With hand climbing, jump against a side and hold **W** to pull yourself up.
A vertical takeoff lifts anyone standing on top. You can move or jump freely,
but hard acceleration can slide you off the back. You keep some of the craft's
momentum when you leave the roof, and normal fall damage applies.
Moving wings and landing gear do not provide footing. Combat uses a separate hitbox.

The server tracks each aircraft's health (`server/vehicles.js`). The hull protects its pilot
until it breaks. Hull hits flash and scorch the armor. Engines trail smoke at
65% hull or less and catch fire below 30%. These effects and the blast on destruction
are visual only (`client/effects/craft-fx.js`).
Flying into rock damages it by closing speed, and two craft that touch while either is
flying destroy each other. The worm swallows a craft, and its pilot, that is on sand or
less than 90 units above it; a craft on its pad is left alone. A destroyed craft takes
its pilot with it and is back on its pad 30 seconds later. The numbers are in `shared/tuning.js`.

### Thopter combat and outfitting

At the outer end of each flight line, look for the **Dragonfly Solo** with swept
ivory wings, blue glass and a short V-tail. The **Dragonfly Midsize** beside it
has a raised cabin and four broad, orange-banded wings. The flight HUD names
your aircraft above the ammo count. The Solo accelerates and turns fastest. It has a
shorter range, lighter armor and room for just the pilot and their personal bag.
The Midsize can take two passengers or a 20-spice hold. The Raptor
has a third bay and the longest range.

| Guns only, full fuel | Solo | Dragonfly | Raptor |
|---|---:|---:|---:|
| Cruise | 66 m/s | 52 m/s | 58 m/s |
| Boost | 118 m/s | 94 m/s | 108 m/s |
| Hull | 108 | 135 | 180 |
| Mass | 850 kg | 1,250 kg | 1,750 kg |
| Strafe | 38 m/s | 33 m/s | 14 m/s |
| Cargo kit | None | 20 spice | 30 spice |
| Gun rounds | 128 | 192 | 192 |
| Tank | 55 kg | 110 kg | 160 kg |

#### Harkonnen patrol

In the sandbox and multiplayer race, after 25 seconds of Fremen flight
outside the bases and Arrakeen landing field,
two black and red Solo scouts split high and low. You have six seconds before
they can open fire. The arrow points to the nearer scout. Red chevrons show hull
strength. Both scouts arrive with shields up, including when called from the
Shield Wall. Look for a cyan **SHIELD** label and a charge bar. The lead lowers its field after 7 seconds and the wingman after 9.5 seconds.

Scouts bank away for 1.25 seconds after a hit, even when the shield absorbs it.
They raise their fields again for up to 2.4 seconds when hit with enough charge
in reserve or when they recharge to 60%. Watch for a field coming back up
while you're holding a beam on target.

Strafe across their three-round bursts, shoot down both scouts or boost clear.
Landing stops the attacks. The patrol also holds fire within 170 m of either base
and 180 m of the landing field. Harkonnen players and Guild Lighters are safe. The scouts leave after losing contact for 16 seconds or
after 75 seconds on station. You can pursue and destroy retreating scouts.
They leave play once clear of all players and recent hits. Another patrol
can form after a seven-minute cooldown.

Online, scouts also sweep for Fremen on foot after 90 to 150 seconds of walking
on open sand away from the bases. The same cooldown applies to the whole server.

In **solo** play, fly out as Fremen, press **Esc**, then choose **Admin → Call
patrol** and click the game to resume. **Clear patrol** ends the encounter.
In multiplayer the server runs one patrol shared by everyone in the round.

#### Vehicle shields

Both Dragonflies, the Raptor and the Guild Lighter have a Holtzman field.
Press **X** or tap the **Shield** meter to toggle it as pilot. The field starts
off and drops when the pilot exits. Each craft has its own charge.

- A full field runs for 12 seconds. Bullets, darts, cannon fire, mines and
  rockets cannot drain it or damage the hull while it's up. Personal shields
  also block conventional fire, including rocket splash. Crashes, wrecks,
  hull fires and worms remain dangerous.
- A raised field transmits 10% of the normal rocket impulse. A broadside missile
  nudges a hovering Solo about 2.3 m and a loaded Raptor about 1 m. Heavier
  loads reduce the shove. Parked aircraft rock on their skids and stay in place.
- Lower the field to recharge. Charging starts after 0.6 seconds, or 2.5 seconds
  after depletion. A full recharge takes 16 seconds. You need 25% to raise it.
- Lower your aircraft's field before firing a mounted lasgun.

#### Lasgun feedback

An active personal or vehicle shield cuts the beam on contact. The shooter must
release and fire again after 0.8 seconds. Each contact gets one roll, shared by
all players. The gameplay odds are set in `shared/tuning.js`.

| Outcome | Chance |
|---|---:|
| Shield holds, no blast or hull damage | 40% |
| Blast at the shield only | 30% |
| Blast at the gunner only | 15% |
| Blasts at both ends | 15% |

Even at maximum range, the gunner has a **30% chance of backfire**. Each blast
has its own yield, with a lethal radius from about 9 to 70 m. Damage falls to
zero at twice that radius. Distance includes altitude. Overlapping blasts deal
the higher damage once. At close range even a shield-only blast can kill you.

A flash marks each detonation. The fireball rises into a mushroom cloud, and a
low blast kicks up sand across the dunes. The boom and camera jolt arrive with
the pressure wave, about a second later at 390 m. Damage is immediate. A
double detonation plays one boom, from the stronger blast at your position.

#### Crysknife ambushes

Successive swings alternate between a diagonal cut, a rising backhand, a
straight thrust and an overhead cut. Every stroke has the same reach, timing
and damage rules. Other players see the same motion.

Approach an unshielded ground patrol quietly from behind. Crouching helps.
When the knife HUD reads **Backstab · 3×**, aim at the bot and strike. A hit
within 45° of its back deals 75 damage. It cannot also roll a critical hit.
An alert bot takes the normal 25 damage, with a 12% chance of 38.

Each bot sees up to 36 m in a 120° forward cone. Rocks and terrain block
its view. Noise can give you away from any direction, and taking a hit
alerts the bot immediately. Once alerted, it keeps track of you within
10 m in the open, even behind it. Break contact and stay quiet for 10 seconds
to get another opening.

Backstabs apply only to bots. Against an unshielded player, a valid knife
hit from any direction deals 25 damage. Each strike against an active personal
shield has a one-in-three chance to deal 15 health damage. A block deals zero.
Neither outcome uses shield charge or delays recharge. This also applies to
raiders attacking the player. The server rolls once per valid PvP hit.

#### Fighting aircraft on foot

Press **5** for your faction's shoulder launcher. Click to fire or hold the
touch aim stick and release. Deposit spice or respawn to refill. In solo,
**Admin → Play as** switches faction and **Heal and refill** restores ammo.

| Weapon | Rounds | Time between shots | Unshielded person | Active field | Hull |
|---|---:|---:|---:|---:|---:|
| Rifle (**4**) | 32 | 0.265 s | 45 | 0 | 8 |
| Fremen Lance (**5**) | 4 | 1.35 s | 76 | 0 | 72 |
| Harkonnen Hammer (**5**) | 3 | 2.2 s | 92 | 0 | 100 |

- The Lance flies straight at 270 m/s. Aim at **LEAD** to intercept a moving
  aircraft. The marker estimates its current course. A turn can spoil the shot.
- The Hammer flies at 152 m/s. Wait for **LOCK** to track an aircraft, or fire
  without a lock for a straight shot. Sharp turns can break tracking.
- Aim at a thopter with **4** or **5** to see hull, armament, loaded mass
  and shield state. With **5**, amber diamonds mark exposed engines. A direct
  shoulder rocket on a Dragonfly's engine bay or a Raptor's much smaller exhaust
  destroys an unshielded aircraft. A shot from the front can hit armor first.
  The Hammer tracks a sighted weak point until the target breaks lock.
- Rifle rounds and blast splash never score engine kills from full hull.
  Blast damage falls to zero at 10 m for the Lance and 18 m for the Hammer.
  Only lasguns risk atomic feedback.
- Rifle and aircraft cannon rounds drop with distance. A crysknife or maula
  dart can hurt someone on foot but cannot damage aircraft armor or drain its field.

#### Flight and weapons

Look to steer, use **A/D** to strafe without
turning away from the target, **Shift** to boost, **S** to brake, and **Space/C** to rise or dive.
Release the controls to hold altitude. Holding **S** past a stop begins a descent after 0.85 seconds.
On touchscreens, hold **Up** to launch, push the stick past the forward edge of its ring
to boost, and pull it back to slow down and land.

All three thopters have twin nose guns. Take off and hold **left click**
or the **Guns** button to fire. The guns turn a little to follow the sight and jam if
they overheat. Darts take time to arrive. Against an unshielded hull, six hits bring down a Solo,
eight a Dragonfly and ten a Raptor. Seven hits kill someone on foot, though shields stop the
darts. Strafing the sand can draw the worm to the target. Firing also makes a low craft louder.

Land on the circular field east of Arrakeen to refit for free. Tap a preset or use its number key.
The header shows your current hull, mass and strafe speed. Each preset shows
mass and boost at full load. **7** toggles the Raptor's thumper independently.
**9** and **0** fit a complete Raptor package in one step. The Raptor starts with missiles, the Dragonfly with a lasgun and the Solo with guns alone.
Press **F**, right click, or tap the secondary weapon button to fire. Hold for a sustained lasgun beam.
A lethal lasgun hit on an unshielded character burns the silhouette away to
windblown ash. The handheld lasgun has the same effect.

| Key | Loadout | Solo | Dragonfly | Raptor | Use |
|---|---|---:|---:|---:|---|
| 1 | Guided missiles | 3 | 6 | 6 | Watch for LOCK. Sharp turns can break tracking. |
| 2 | Lasgun | 27 | 54 | 54 | Hold to sustain the beam. Watch for shields. |
| 3 | Proximity mines | 2 | 5 | 5 | Drop a trap behind you. It arms after 0.9 s and lasts 40 s. |
| 4 | Guns only | 118 m/s | 94 m/s | 108 m/s | Fastest boost and best range at full fuel. |
| 5 | Cargo | — | 20 spice | 30 spice | Bank the hold by landing on any home thopter pad. |
| 6 | Transport | — | 3 seats | 4 seats | Seats include the pilot. Take teammates along in multiplayer. |
| 7 | Thumper rack | — | — | 1 | Toggle the canister. Uses one bay. |
| 8 | Cannon | 10 | 20 | 20 | Each round deals 62 damage to an exposed hull. |
| 9 | Prospector | — | — | 20 spice | Cargo hold and thumper. |
| 0 | Ambush | — | — | 5 mines | Mine layer and thumper. |

**Cargo.** Harvest on foot, then press **E** to board. Your bag transfers to the hold
until it fills. Get out and collect more while the cargo stays with the craft. Carry
the load home before changing kits. A destroyed craft spills its cargo for recovery.
The first plume delivery can earn the usual race bonus.

**Transport.** The pilot boards first. Teammates press **E** beside the parked
transport to ride. They can look around and leave with **E** after landing. Everyone
gets out when the pilot does. A destroyed aircraft takes everyone aboard with it.

**Optional thumper.** A Raptor starts with an empty rack. Press **7** at Arrakeen
to add or remove one 65 kg canister. It takes a bay, leaving room for 20 spice or
two passengers. Hold **Q** or the touch thumper button to replace the gunsight with
the predicted landing ring. Release to drop. The ring widens with altitude and turns
red over rock, which breaks the thumper. A drop frees the bay. Refit at Arrakeen
to carry another.

Land at a home thopter pad or the Arrakeen field to refuel and reload. A home pad
keeps the chosen weapon and leaves the thumper rack as it is. Boost uses fuel fastest. An empty tank forces a descent.
Get out after landing to return the stranded craft to its pad.

For solo testing, **Admin → Board thopter** lets you pick a craft while on foot or parked.
**Admin → All weapons** lets you switch kits in flight.
**Admin → Arrakeen field** takes you to the outfitter. The shared rules and balance
values live in `shared/thopter-kit.js`.

### Flight balance

The outfitter estimates boost speed and cruise fuel use at full load, relative to
the same airframe with guns alone. The simulation recalculates performance as you
spend ammunition, burn fuel, board passengers and transfer spice.

These are gameplay estimates. The Solo weighs 850 kg, the Dragonfly 1,250 kg and
the Raptor 1,750 kg, including the pilot, gun belts and a full tank. Each passenger adds 95 kg,
plus the weight of their bag. Each spice unit weighs 10 kg. One gun round weighs
0.14 kg. The Solo uses 1.4 times as much of its tank per second at the same
relative power. Continuous guns-only boost lasts about 66 seconds on the Solo
and 93 seconds on the larger craft.

For mass ratio `r = current kg / reference kg`, acceleration, turn rate and strafe speed scale with
`1/r`. The lift power factor is `L = r^1.5`. External hardware adds drag, giving a
drag factor `D` of 1 for a clean craft or 1.12 for cargo panniers. At cruise, fuel
use scales with `0.55L + 0.45D`. At boost the split is 34/66. Hover uses lift alone.
With drag power proportional to speed cubed, the speed multiplier at fixed power is
`cbrt((1 - 0.34L) / (0.66D))`. A full Raptor cargo hold and its mounting hardware
add 338 kg, bringing boost down to about 98 m/s and raising cruise burn by 22%.

The Guild Lighter remains unarmed. See `server/raptor-weapons.js` for the server checks
and `client/vehicles/raptor-weapons.js` for aiming and effects.

See [Vultr deployment](deploy/README.md) for the service layout and rollback procedure.
