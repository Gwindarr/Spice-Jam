// Aircraft at each base, boarding, flight and the pilot's prompt.
// The page supplies input and world queries. Online, the server decides who is aboard.
import * as THREE from "three";
import { updateVehicleShield } from "./vehicle-shield.js";
import { createRaptorScout } from "../../assets/raptor-scout.js";
import { createDragonflyThopter } from "../../assets/dragonfly-thopter.js";
import { createGuildLighter } from "../../assets/guild-lighter.js";
import { FLIGHT, pilotView, flightMotion, advanceFlight, finishFlight } from "./flight-motion.js";
import { CALADAN, onCaladan } from "../world/planets.js";

export { FLIGHT };

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

export function createFlight(deps) {
  const {
    scene, camera, player, pads,
    groundAt,          // (x, z) -> height of dunes and rock mesas
    raycast,           // (origin, direction, maxDistance) -> { point, distance } against rock, or null
    pushOut,           // (delta, velocity) -> moves the player out of rock they overlap
    worldHalf,
    onSand,            // (x, z) -> true where the ground is sand, not rock
    online, localId, emit, sendMove, remotePlayers,
    normalOf,          // (raycast hit, out) -> the rock face's normal
    onDamaged,         // () -> the craft the player is flying was hit
    onDestroyed,       // (position, craft, wasOurs, cause) -> a craft blew up; wasOurs: the player was flying it
    blocked,           // () -> true when the player cannot board or fly (dead, riding, climbing)
    onBoard, onExit,
  } = deps;

  const style = document.createElement("style");
  style.textContent = `
    #flightPrompt { position: fixed; left: 50%; bottom: 164px; transform: translateX(-50%); z-index: 22;
      padding: 9px 18px; border-radius: 999px; background: rgba(10, 6, 0, 0.78);
      border: 1px solid rgba(255, 205, 120, 0.48); color: #ffe1a6; font-size: 13px; letter-spacing: 0.05em;
      text-transform: uppercase; pointer-events: none; opacity: 0; transition: opacity 120ms linear;
      white-space: nowrap; max-width: 94vw; overflow: hidden; text-overflow: ellipsis; }
    #flightPrompt.show { opacity: 1; }
    body:not(.spice-mobile-ui) #flightPrompt.flying { bottom: 20px; left: 300px; transform: none;
      max-width: calc(100vw - 320px); font-size: 12px; letter-spacing: 0.03em; } /* clear of the craft and the meters */`;
  document.head.appendChild(style);
  const promptEl = document.createElement("div");
  promptEl.id = "flightPrompt";
  document.body.appendChild(promptEl);

  const origin = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const side = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const sweep = new THREE.Vector3();
  const velocity = player.userData.velocity;

  function makeCraft(pad) {
    const modelType = pad.model;
    const frame = ThopterKit.frames[modelType];
    const createModel = modelType === "lighter" ? createGuildLighter
      : modelType === "raptor" ? createRaptorScout : createDragonflyThopter;
    const model = createModel(THREE, { mode: "landed", shadows: deps.shadows !== false, solo: modelType === "dragonfly-solo", patrol: pad.patrol });
    const weapons = GameWorld.craftWeapons(modelType);
    model.group.scale.setScalar(FLIGHT.scale * frame.size);
    scene.add(model.group);
    return {
      pad,
      id: pad.id,
      modelType,
      frame,
      label: modelType === "dragonfly" ? "Dragonfly Midsize" : frame.label,
      skidOffset: FLIGHT.skidOffset * frame.size,
      model,
      x: pad.x,
      y: null,
      z: pad.z,
      yaw: pad.yaw,
      occupant: null,
      mode: "landed",
      bank: 0,
      pitch: 0,
      climbInput: 0,
      reentry: 0,
      spacePitch: 0,
      power: 0,
      health: frame.hp,
      down: false,
      downFor: 0,
      ...weapons,
      ...ThopterKit.supplies(modelType),
      shield: ThopterKit.newShield(), fieldOn: false,
      thumper: false,
    };
  }
  const crafts = pads.map(makeCraft);
  const patrol = HarkonnenPatrol.ships().map(ship => {
    const craft = makeCraft({ model: "dragonfly-solo", id: ship.id, patrol: true, x: 0, z: 0, yaw: 0 });
    craft.model.group.visible = false;
    return Object.assign(craft, ship);
  });
  const combatants = [...crafts, ...patrol];
  const outfitters = [];

  let pilot = null;        // the craft the local player is aboard
  let passenger = false;
  let pending = "";        // "board" or "exit" while waiting for the server's answer
  let motion = flightMotion(0);
  let exitLock = 0;
  let notice = "";
  let noticeTime = 0;
  let crashWait = 0;       // seconds before another crash can count
  const groundN = new THREE.Vector3();
  // Which way the ground faces under a point. Rock tops and decks count as level.
  function groundNormal(x, z, floor) {
    if (Math.abs(floor - groundAt(x, z, floor)) > 0.5) return groundN.set(0, 1, 0);
    const e = 2;
    return groundN.set(groundAt(x - e, z, floor) - groundAt(x + e, z, floor), 2 * e, groundAt(x, z - e, floor) - groundAt(x, z + e, floor)).normalize();
  }
  let lastStrikeAt = 0;
  const api = {
    crafts, combatants, patrol, pads, solids: crafts.slice(), nearestFree,
    cam: 0, // 0..1, eases the camera out to a chase view
    space: 0, // 0..1, how far the piloted lighter is into space
    get piloting() { return Boolean(pilot); },
    get isLighter() { return pilot?.modelType === "lighter"; },
    get modelType() { return pilot ? pilot.modelType : null; },
    get pilot() { return pilot; },
    get passenger() { return passenger; },
    get gunner() { return pilot?.armed && !passenger ? pilot : null; },
    get mode() { return pilot ? pilot.mode : null; },
    get speed() {
      return pilot?.kick && !passenger ? Math.hypot(velocity.x, velocity.z) : Math.hypot(motion.speed, motion.strafe);
    },
    get workshop() { return Boolean(api.gunner && pilot.mode === "landed" && ThopterKit.atField(player.position)); },
    get onPad() { return api.workshop || Boolean(pilot?.armed && pilot.mode === "landed" && ThopterKit.padAt(player.position, pads, online() ? deps.team() : null)); },
  };

  // Highest ground, rock, or Heighliner magnetic deck surface at or below y.
  function floorAt(x, y, z) {
    const deck = typeof GameWorld !== "undefined" && GameWorld.heighlinerDeckHeight
      ? GameWorld.heighlinerDeckHeight(x, z)
      : -Infinity;
    // Above the hold's ceiling the deck is out of reach: there the hull's roof is the floor.
    if (deck > -Infinity && Number.isFinite(y) && y >= deck - 6 && y <= deck + GameWorld.HEIGHLINER.holdHeight) return deck;
    const ground = groundAt(x, z, y);
    const from = Number.isFinite(y) ? y + 2.5 : ground + 400;
    origin.set(x, from, z);
    const hit = raycast(origin, DOWN, Math.max(4, from - ground));
    return hit && hit.point.y > ground ? hit.point.y : ground;
  }

  function seat(craft) {
    const y = craft.y ?? floorAt(craft.x, Infinity, craft.z);
    craft.model.group.position.set(craft.x, y + craft.skidOffset, craft.z);
    craft.model.group.rotation.y = craft.yaw;
  }

  function say(text, seconds = 2.2) {
    notice = text;
    noticeTime = seconds;
  }

  function nearestFree() {
    let best = null;
    let bestDistance = FLIGHT.boardRange;
    for (const craft of crafts) {
      if (craft.down) continue;
      if (craft.occupant && !(craft.weapon === "transport" && craft.mode === "landed" &&
          remotePlayers.get(craft.occupant)?.data.team === deps.team() &&
          craft.passengers.length < ThopterKit.bays(craft.modelType, craft.thumper))) continue;
      const g = craft.model.group.position;
      const d = Math.hypot(player.position.x - g.x, player.position.z - g.z);
      if (d <= bestDistance && Math.abs(player.position.y - (g.y - craft.skidOffset)) < 7) {
        best = craft;
        bestDistance = d;
      }
    }
    return best;
  }

  function takeSeat(craft, riding = false) {
    pilot = craft;
    passenger = riding;
    if (!riding) {
      craft.occupant = "local";
      craft.mode = "landed";
    }
    craft.bank = 0;
    craft.pitch = 0;
    if (!riding) craft.kick = null;
    exitLock = 0.35;
    const g = craft.model.group.position;
    craft.yaw = craft.model.group.rotation.y;
    motion = flightMotion(craft.yaw);
    player.visible = false;
    player.userData.raptorContact = false;
    player.userData.raptorSupport = null;
    velocity.set(0, 0, 0);
    player.position.set(g.x, g.y - craft.skidOffset, g.z);
    player.rotation.y = craft.yaw;
    camera.rotation.set(pilotView, craft.yaw + Math.PI, 0); // look along the nose
    onBoard?.();
  }

  // Puts the player back on their feet beside the craft. home: the craft returns to its pad.
  function leaveSeat({ home = false, exit } = {}) {
    const craft = pilot;
    if (!craft) return;
    pilot = null;
    pending = "";
    motion.speed = motion.strafe = motion.vy = 0;
    player.visible = true;
    const here = player.position;
    if (passenger) {
      if (exit) here.copy(exit);
    } else if (home) {
      if (!online()) deps.spill(craft);
      Object.assign(craft, ThopterKit.supplies(craft.modelType), { shield: ThopterKit.newShield(), x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw });
    } else {
      Object.assign(craft, { x: here.x, y: here.y, z: here.z });
      // Step out beside a skid, on whichever side is level enough to stand on.
      // In a Guild hold, step out on the Navigator side of the hull.
      const across = onCaladan(here.x, here.z) ? Math.cos(craft.yaw) : -Math.sin(craft.yaw);
      const first = GameWorld.isOnHeighlinerDeck(here.x, here.y, here.z) && across > 0 ? -1 : 1;
      for (const side of [first, -first]) {
        const angle = craft.yaw + (side * Math.PI) / 2;
        const x = here.x + Math.sin(angle) * FLIGHT.stepOut;
        const z = here.z + Math.cos(angle) * FLIGHT.stepOut;
        const y = floorAt(x, here.y + 1.5, z);
        if (Math.abs(y - here.y) < 2.5 || side === -first) {
          player.position.set(x, Math.abs(y - here.y) < 2.5 ? y : here.y, z);
          break;
        }
      }
    }
    velocity.set(0, 0, 0);
    player.userData.grounded = true;
    player.userData.jumpBuffer = 0;
    player.rotation.y = craft.yaw;
    if (!passenger) {
      if (craft.shield.active) ThopterKit.toggleShield(craft.shield);
      craft.bags = 0;
      craft.occupant = null;
      craft.kick = null;
      craft.mode = "landed";
      seat(craft);
    }
    passenger = false;
    onExit?.();
  }

  function requestBoard(craft) {
    if (online()) {
      pending = "board";
      emit("boardRaptor", { id: craft.id });
    } else {
      takeSeat(craft);
    }
  }

  function requestExit() {
    if (!pilot || pilot.mode !== "landed") { say("Land to get out"); return; }
    if (online()) {
      pending = "exit";
      sendMove(); // the server must know we have landed before it is asked
      emit("exitRaptor");
    } else {
      leaveSeat({ home: pilot.fuel === 0 });
    }
  }

  // Cancel only the component of blast velocity driving the hull into a wall.
  function stopKickAtWall(kick, direction) {
    if (!kick) return;
    const intoWall = Math.max(0, direction.x * kick.vx + direction.z * kick.vz);
    kick.vx -= direction.x * intoWall;
    kick.vz -= direction.z * intoWall;
  }

  // One step of flight. Returns what the page needs for surface, noise and networking.
  function fly(delta, input) {
    const craft = pilot;
    const pos = player.position;
    if (passenger) {
      pos.copy(craft.model.group.position);
      pos.y -= craft.skidOffset;
      player.rotation.y = craft.model.group.rotation.y;
      player.userData.grounded = craft.mode === "landed";
      return { airborne: !player.userData.grounded, noise: 0 };
    }
    player.userData.jumpBuffer = 0;
    let floor = floorAt(pos.x, pos.y, pos.z);
    advanceFlight(motion, craft, input, camera.rotation, delta, pos.y, floor);
    if (craft.mode === "landed") pos.y = floor;
    if (motion.fire && craft.mode === "landed" && input.active && noticeTime <= 0
        && (input.climb > 0 || input.forward > 0.2 || input.jet)) say("On fire · It will not fly · Get out", 2);
    api.space = motion.space;
    const { lighter, cruiseSpd } = motion;
    let { step, lateral } = motion;
    // Atmospheric re-entry glow when diving back into Arrakis atmosphere
    craft.reentry = (lighter && motion.vy < -16 && pos.y > 460 && pos.y < 1060)
      ? THREE.MathUtils.clamp((-motion.vy - 16) / 36, 0, 1) * (1 - Math.abs(pos.y - 760) / 300)
      : 0;

    // The hull is a box. Slide it sideways out of rock, then stop its nose short of rock ahead.
    heading.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw));
    side.set(heading.z, 0, -heading.x);
    const kick = ThopterKit.stepKick(craft, delta);
    let vertical = motion.vy * delta;
    let touching = craft.mode === "landed";
    if (craft.mode !== "landed") {
      // Project blast travel into the same swept hull tests as pilot input.
      // A turn changes the aircraft's axes, never the direction of the shove.
      if (kick) {
        step += heading.x * kick.dx + heading.z * kick.dz;
        lateral += side.x * kick.dx + side.z * kick.dz;
        vertical += kick.dy;
      }
      const size = craft.frame.size;
      const half = FLIGHT.hullHalfWidth * size;
      const reach = FLIGHT.noseReach * size;
      let shove = 0; // along side: positive when rock presses on the other flank
      for (const along of [-8, 0, 8]) {
        for (const up of [2.5, 5.5]) {
          for (const flank of [1, -1]) {
            origin.copy(pos).addScaledVector(heading, along * size);
            origin.y += up * size;
            probe.copy(side).multiplyScalar(flank);
            const hit = raycast(origin, probe, half + Math.max(0, flank * lateral));
            if (!hit) continue;
            if (flank * lateral > 0) {
              lateral = flank * Math.max(0, hit.distance - half);
              stopKickAtWall(kick, probe);
            }
            if (hit.distance >= half) continue;
            const depth = (half - hit.distance) * -flank;
            if (Math.abs(depth) > Math.abs(shove)) shove = depth;
          }
        }
      }
      if (shove) {
        pos.addScaledVector(side, THREE.MathUtils.clamp(shove, -45 * delta, 45 * delta));
        motion.speed = THREE.MathUtils.damp(motion.speed, Math.min(motion.speed, cruiseSpd * 0.5), 4, delta);
      }
      if (step !== 0) {
        const sign = Math.sign(step);
        sweep.copy(heading).multiplyScalar(sign);
        let clear = Infinity;
        let closing = 0;
        let flankHit = false;
        for (const across of [-(half - 0.5), 0, half - 0.5]) {
          for (const up of [2.5, 4, 6.5]) {
            origin.copy(pos).addScaledVector(side, across);
            origin.y += up * size;
            const hit = raycast(origin, sweep, reach + Math.abs(step));
            if (hit && hit.distance < clear) {
              clear = hit.distance;
              flankHit = across !== 0;
              // Closing speed: a glancing touch counts for less than a head-on one.
              const closingSpeed = kick ? Math.abs(step) / Math.max(delta, 1e-4) : motion.speed;
              closing = closingSpeed * Math.min(1, Math.max(0, -sweep.dot(normalOf(hit, probe))) + 0.15);
            }
          }
        }
        if (clear < Infinity) {
          // A wing clipping a corner can turn away. Check the body's path a hull
          // length beyond the first contact to distinguish that from a direct crash.
          if (flankHit && !lighter && crashWait <= 0 && closing > GameTuning.raptorCrashSafeSpeed) {
            const blockedAhead = [2.5, 4, 6.5].some(up => {
              origin.copy(pos);
              origin.y += up * size;
              return raycast(origin, sweep, clear + 2 * FLIGHT.hullHalfLength * size);
            });
            if (!blockedAhead) closing *= 0.65;
          }
          if (crashWait <= 0 && crashDamage(closing) > 0) {
            crashWait = 0.6;
            if (online()) emit("raptorCrash", { speed: closing });
            else damageLocal(craft, crashDamage(closing));
          }
          step = sign * Math.max(0, Math.min(Math.abs(step), clear - reach));
          if (sign > 0) motion.speed = lighter ? THREE.MathUtils.damp(motion.speed, 0, 6, delta) : Math.min(motion.speed, step / Math.max(1e-4, delta));
          stopKickAtWall(kick, sweep);
        }
      }
    }
    if (onCaladan(pos.x, pos.z)) {
      pos.x += heading.x * step + side.x * lateral;
      pos.z += heading.z * step + side.z * lateral;
      const out = Math.hypot(pos.x - CALADAN.x, pos.z - CALADAN.z) / (CALADAN.radius - 12);
      if (out > 1) pos.set(CALADAN.x + (pos.x - CALADAN.x) / out, pos.y, CALADAN.z + (pos.z - CALADAN.z) / out);
    } else {
      pos.x = THREE.MathUtils.clamp(pos.x + heading.x * step + side.x * lateral, -worldHalf, worldHalf);
      pos.z = THREE.MathUtils.clamp(pos.z + heading.z * step + side.z * lateral, -worldHalf, worldHalf);
    }

    if (craft.mode !== "landed") {
      // Rock overhead (flying under an arch) stops the climb.
      if (vertical > 0) {
        origin.set(pos.x, pos.y + 1, pos.z);
        if (raycast(origin, UP, 8 * craft.frame.size + vertical)) {
          vertical = 0;
          motion.vy = Math.min(motion.vy, 0);
          if (kick) kick.vy = Math.min(kick.vy, 0);
        }
      }
      pos.y += vertical;
      velocity.copy(heading).multiplyScalar(step).addScaledVector(side, lateral);
      velocity.y = vertical;
      velocity.divideScalar(Math.max(delta, 1e-4));
      pushOut(delta, velocity);

      floor = floorAt(pos.x, pos.y, pos.z);
      // A fixed elevation lets the pilot climb before reaching a cliff
      // and stay level as the ground falls away on the far side.
      const ceiling = lighter ? FLIGHT.lighterHardCeiling : GameTuning.raptorMaxElevation;
      if (pos.y > ceiling) {
        pos.y = ceiling;
        motion.vy = Math.min(motion.vy, 0);
        if (kick) kick.vy = Math.min(kick.vy, 0);
        vertical = Math.min(vertical, 0);
      }
      if (pos.y <= floor + 0.05) {
        // The ground is as hard as rock: count how fast the craft was closing on its surface.
        if (!lighter) {
          const normal = groundNormal(pos.x, pos.z, floor);
          const closing = Math.max(0, -velocity.dot(normal));
          if (crashWait <= 0 && crashDamage(closing) > 0) {
            crashWait = 0.6;
            motion.speed *= 0.5;
            if (online()) emit("raptorCrash", { speed: closing });
            else damageLocal(craft, crashDamage(closing));
          }
          // A cliff face stops the craft. It is not carried up the wall.
          if (normal.y < GameTuning.raptorCliffSlope) {
            const flat = Math.hypot(normal.x, normal.z) || 1;
            const into = (velocity.x * normal.x + velocity.z * normal.z) / flat * delta;
            if (into < 0) {
              pos.x -= normal.x / flat * into;
              pos.z -= normal.z / flat * into;
              motion.speed = Math.min(motion.speed, 6);
              floor = floorAt(pos.x, pos.y, pos.z);
            }
          }
        }
        pos.y = Math.max(pos.y, floor);
        touching = pos.y <= floor + 0.05;
        if (kick) kick.vy = Math.max(kick.vy, 0);
        vertical = Math.max(vertical, 0);
      }
    }
    // A blast still lifting the craft is not a touchdown, and landing ends the shove.
    finishFlight(motion, craft, delta, touching && vertical <= 0.5 * delta);
    if (craft.mode === "landed" && kick) kick.vx = kick.vy = kick.vz = 0;
    const altitude = Math.max(0, pos.y - floor);

    const inv = craft.mode !== "landed" && delta > 0 ? 1 / delta : 0;
    velocity.set((heading.x * step + side.x * lateral) * inv, vertical * inv, (heading.z * step + side.z * lateral) * inv);
    player.userData.grounded = craft.mode === "landed";
    player.rotation.y = craft.yaw;
    const flying = craft.mode !== "landed";
    craft.x = pos.x;
    craft.y = pos.y;
    craft.z = pos.z;
    craft.model.group.position.set(pos.x, pos.y + craft.skidOffset, pos.z);
    craft.model.group.rotation.y = craft.yaw;
    return {
      airborne: altitude > GameTuning.raptorWormReach, // out of the worm's reach
      noise: flying ? FLIGHT.noisePerSecond * delta : 0,
    };
  }

  // Move other pilots' craft before resolving footsteps. On boarding, wait
  // for the first seated pose so the craft never snaps to the pilot's feet.
  function syncRemoteCrafts() {
    for (const craft of crafts) {
      if (craft.down || !craft.occupant) continue;
      for (const id of craft.passengers || []) {
        const rider = remotePlayers.get(id);
        if (rider) rider.mesh.visible = false;
      }
      if (craft === pilot && !passenger) continue;
      const rp = remotePlayers.get(craft.occupant);
      if (!rp?.data.vehicle) continue;
      const m = rp.mesh.position;
      craft.model.group.position.set(m.x, m.y + craft.skidOffset, m.z);
      craft.model.group.rotation.y = rp.mesh.rotation.y;
      craft.yaw = rp.mesh.rotation.y;
      craft.mode = rp.data.vehicleMode || craft.mode;
      rp.mesh.visible = false;
    }
  }

  // Every frame: the interact key, wing animation and the prompt.
  function update(delta, input) {
    const pressed = input.interact;
    exitLock = Math.max(0, exitLock - delta);
    crashWait = Math.max(0, crashWait - delta);
    noticeTime = Math.max(0, noticeTime - delta);
    api.cam = THREE.MathUtils.damp(api.cam, pilot ? 1 : 0, pilot?.armed ? 5.5 : 2.5, delta);

    let prompt = "";
    const wasPiloting = Boolean(pilot);
    if (pilot && pressed && exitLock <= 0 && !pending) requestExit();
    if (pilot) {
      if (passenger) {
        prompt = pilot.mode === "landed" ? "Passenger · E to disembark" : "Passenger · Look around · Exit after landing";
      } else if (pilot.armed) {
        if (!online() && pilot.weapon === "cargo" && pilot.mode === "landed") deps.loadCargo(pilot);
        if (!online()) pilot.bags = deps.bag();
        if (!online() && api.onPad) {
          ThopterKit.service(pilot);
        }
        if (!pilot.fuel) {
          prompt = pilot.mode === "landed" ? "Tank empty · E exit and return craft to base" : "Tank empty · Gliding down";
        } else if (deps.touch) {
          prompt = pilot.mode === "landed" ? "Hold Up to launch · E to exit"
            : Math.round(api.speed) + " m/s · " + (pilot.fuel <= 20 ? "Low fuel · Return to pad"
              : "Push past ring to boost · Pull back to land");
        } else if (pilot.mode === "landed") {
          prompt = pilot.label + (api.onPad ? " · Refueled and armed" : " · Return to pad to resupply") + " · Space take off · E exit";
        } else {
          const fuel = pilot.fuel <= 20 ? "Low fuel · Return to pad · " : "";
          const secondary = ThopterKit.weapons[pilot.weapon].capacity ? " · F " + ThopterKit.weapons[pilot.weapon].name : "";
          prompt = fuel + Math.round(api.speed) + " m/s · Click guns" + secondary + (pilot.thumper ? " · Hold Q to aim drop" : "") +
            " · W fly · A/D strafe · Shift boost · S brake · Space/C rise/dive";
        }
      } else {
        prompt = pilot.mode === "landed"
          ? pilot.label + " · Space or W take off · E get out"
          : Math.round(motion.speed) + " m/s · W speed · S slow · " + (api.space > 0.5 ? "Look where you want to fly" : "Look up / down to climb / dive") + " · Space / C straight up / down · Space+Shift orbital burn";
        if (pilot.health < pilot.frame.hp) prompt += " · Hull " + Math.ceil(pilot.health / pilot.frame.hp * 100) + "%";
      }
    } else if (!wasPiloting && !pending && !blocked()) {
      const craft = nearestFree();
      if (craft) {
        prompt = craft.occupant ? "E · Ride in the " + craft.label + " as a passenger"
          : craft.weapon === "cargo" ? "E · Board " + craft.label + " and load spice · Hold " + craft.cargo + "/" + ThopterKit.hold(craft.modelType, craft.thumper)
          : `Press E to board the ${craft.label}`;
        if (pressed) requestBoard(craft);
      }
    }
    if (noticeTime > 0) prompt = notice;

    for (const [, rp] of remotePlayers) {
      if (!rp.data.vehicle) rp.mesh.visible = !rp.lost && !rp.mesh.userData.deathBody?.gone;
    }
    for (const craft of crafts) {
      // Solo play: a destroyed craft comes back on its pad by itself.
      if (craft.down && !online() && (craft.downFor -= delta) <= 0) {
        Object.assign(craft, ThopterKit.supplies(craft.modelType), { shield: ThopterKit.newShield(), x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw, health: craft.frame.hp });
        setDown(craft, false);
      }
      if (craft.down) continue;
      // Remote positions already include the pilot's displacement. Animate the roll once here.
      if (craft !== pilot || passenger) ThopterKit.stepKick(craft, delta);
      ThopterKit.stepShield(craft.shield, delta);
      if (craft === pilot && craft.fieldOn !== craft.shield.active) {
        deps.onShield?.(craft.shield.active);
        if (craft.shield.active && craft.weapon === "lasgun") say("Shield raised · Lasgun locked", 1.5);
        else if (!craft.shield.active) say(craft.shield.charge ? "Shield down" : "Shield depleted", 1.2);
      }
      craft.fieldOn = craft.shield.active;
      updateVehicleShield(craft, delta);
      const burning = ThopterKit.onFire(craft);
      if (craft === pilot && !passenger && burning && !craft.wasBurning) say("On fire · Land and get out", 4);
      craft.wasBurning = burning;
      if (burning && !online()) burnLocal(craft, ThopterKit.fireDamage(craft, delta));
      if (craft === pilot) continue;
      if (!craft.occupant) {
        craft.mode = "landed";
        if (craft.y === null) seat(craft); // rock under a pad may not exist yet on the first frames
      }
    }

    for (const craft of crafts) {
      const g = craft.model.group.position;
      if (craft.down || (!craft.occupant && camera.position.distanceToSquared(g) > 700 * 700)) continue;
      const floor = craft.occupant ? floorAt(g.x, g.y, g.z) : g.y - craft.skidOffset;
      craft.model.update(delta, {
        mode: craft.mode,
        bank: (craft === pilot ? craft.bank : 0) + (craft.kick?.bank ?? 0),
        pitch: (craft === pilot ? craft.pitch : 0) + (craft.kick?.pitch ?? 0),
        climb: craft === pilot ? craft.climbInput : 0,
        power: craft === pilot ? craft.power : undefined, // others: judged from their mode
        reentry: craft === pilot ? craft.reentry : 0,
        altitude: (Math.max(0, g.y - craft.skidOffset - floor) + craft.skidOffset) / craft.model.group.scale.y, // in the model's own units
      });
    }

    if (prompt) promptEl.textContent = prompt;
    promptEl.classList.toggle("show", Boolean(prompt));
    promptEl.classList.toggle("flying", Boolean(pilot));
  }

  function applyStores(data) {
    const craft = crafts.find(c => c.id === data.id);
    if (!craft?.armed || !ThopterKit.choices.includes(data.weapon)) return;
    const { weapon, ammo, payload, fuel } = data;
    Object.assign(craft, { weapon, ammo, payload, fuel, cargo: data.cargo || 0, bags: data.bags || 0, thumper: Boolean(data.thumper) });
    if (fuel === 100 && ammo === craft.frame.rounds) Object.assign(craft, { heat: 0, jammed: false });
  }

  // The server's list of craft: where each one is and who is aboard.
  function applyState(list) {
    if (!Array.isArray(list)) return;
    const me = localId();
    for (const data of list) {
      const craft = crafts.find((c) => c.id === data?.id);
      if (!craft || !Number.isFinite(data.x) || !Number.isFinite(data.z)) continue;
      const occupant = typeof data.occupant === "string" ? data.occupant : null;
      if (craft === pilot && data.health < craft.health) onDamaged?.();
      if (Number.isFinite(data.health)) craft.health = data.health;
      if (data.shield) craft.shield = { ...data.shield };
      applyStores(data);
      craft.passengers = data.passengers || [];
      if (data.down && !craft.down) {
        const ours = craft === pilot;
        if (ours) leaveSeat();
        craft.occupant = null;
        setDown(craft, true, ours, data.downCause);
        continue;
      }
      if (craft.down && data.down) continue;
      if (craft === pilot && passenger) {
        if (craft.passengers.includes(me)) continue;
        leaveSeat();
      }
      if (craft === pilot) {
        if (occupant === me) continue;
        leaveSeat({ home: occupant === null && data.y === null }); // the server took us out
      }
      if (occupant === me) continue; // our own boarding is confirmed by raptorBoarded
      craft.occupant = occupant;
      if (occupant) {
        if (typeof data.mode === "string") craft.mode = data.mode;
      } else {
        Object.assign(craft, { x: data.x, y: Number.isFinite(data.y) ? data.y : null, z: data.z, yaw: Number(data.yaw) || 0 });
        if (craft.down) setDown(craft, false);
        seat(craft);
      }
    }
  }

  // ── Damage ──
  function crashDamage(closing) {
    if (!(closing > GameTuning.raptorCrashSafeSpeed)) return 0;
    return (Math.min(closing, 140) - GameTuning.raptorCrashSafeSpeed) * GameTuning.raptorCrashDamagePerSpeed;
  }

  // Shows or hides a craft as destroyed. A craft that has just gone down blows up where it is.
  function setDown(craft, down, ours = false, cause) {
    if (down && !craft.down) {
      craft.shield.active = false;
      onDestroyed?.(craft.model.group.position, craft, ours, cause);
    }
    craft.down = down;
    craft.kick = null;
    craft.downFor = down ? GameTuning.raptorRespawnSeconds : 0;
    craft.model.group.visible = !down;
    if (!down) seat(craft);
  }

  // Solo play has no server, so the page keeps the craft's health itself.
  // Fire eats the hull directly: no shield stops it.
  function burnLocal(craft, amount) {
    craft.health = Math.max(0, craft.health - amount);
    if (craft.health > 0) return;
    const ours = craft === pilot;
    if (ours) leaveSeat();
    setDown(craft, true, ours, "fire");
  }

  function damageLocal(craft, amount, cause) {
    if (craft.down || !(amount > 0)) return;
    const hit = ThopterKit.shieldHit(craft, amount, cause);
    if (hit.detonate) {
      deps.detonate(craft.model.group.position);
      return;
    }
    if (!hit.damage) return;
    if (craft === pilot) onDamaged?.();
    craft.health = Math.max(0, craft.health - hit.damage);
    if (craft.health > 0) return;
    const ours = craft === pilot;
    if (ours) leaveSeat();
    setDown(craft, true, ours, cause);
  }

  // Where the segment from start to end enters a craft's hull box (grown by pad), nearest first.
  function hitTest(start, end, pad = 0, shooter = pilot) {
    let best = null;
    const machine = deps.getHarvester?.();
    const distanceToHull = machine?.target()?.intersect(start, end.clone().sub(start).normalize(), start.distanceTo(end), pad);
    if (distanceToHull != null) best = { craft: machine.craft, distance: distanceToHull };
    for (const craft of combatants) {
      if (craft.down || craft === shooter) continue;
      const g = craft.model.group.position;
      const yaw = craft.model.group.rotation.y;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const size = craft.frame.size;
      const half = [FLIGHT.hullHalfWidth * size + pad, FLIGHT.hullHeight * size / 2 + pad, FLIGHT.hullHalfLength * size + pad];
      const centreY = g.y - craft.skidOffset + FLIGHT.hullHeight * size / 2;
      // Both ends in the hull's own axes: across, up, along.
      const local = (p) => [(p.x - g.x) * cos - (p.z - g.z) * sin, p.y - centreY, (p.x - g.x) * sin + (p.z - g.z) * cos];
      const a = local(start), b = local(end);
      let enter = 0, leave = 1;
      for (let i = 0; i < 3 && enter <= leave; i += 1) {
        const d = b[i] - a[i];
        if (Math.abs(d) < 1e-9) {
          if (Math.abs(a[i]) > half[i]) enter = 2;
          continue;
        }
        const t1 = (-half[i] - a[i]) / d, t2 = (half[i] - a[i]) / d;
        enter = Math.max(enter, Math.min(t1, t2));
        leave = Math.min(leave, Math.max(t1, t2));
      }
      if (enter > leave) continue;
      const distance = enter * start.distanceTo(end);
      if (!best || distance < best.distance) best = { craft, distance };
    }
    return best;
  }

  // The point on a craft's hull nearest to from (at chest height), for the knife. Writes it to out.
  function nearestHull(from, out) {
    let best = null, bestDistance = Infinity;
    for (const craft of crafts) {
      if (craft.down || craft === pilot) continue;
      const g = craft.model.group.position;
      const yaw = craft.model.group.rotation.y;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const size = craft.frame.size;
      const across = THREE.MathUtils.clamp((from.x - g.x) * cos - (from.z - g.z) * sin, -FLIGHT.hullHalfWidth * size, FLIGHT.hullHalfWidth * size);
      const along = THREE.MathUtils.clamp((from.x - g.x) * sin + (from.z - g.z) * cos, -FLIGHT.hullHalfLength * size, FLIGHT.hullHalfLength * size);
      const floor = g.y - craft.skidOffset;
      probe.set(g.x + cos * across + sin * along, THREE.MathUtils.clamp(from.y + 2, floor, floor + FLIGHT.hullHeight * size), g.z - sin * across + cos * along);
      const d = probe.distanceTo(from);
      if (d < bestDistance) { best = craft; bestDistance = d; out.copy(probe); }
    }
    return best;
  }

  // A weapon hit a craft. Online the server decides the damage; solo, soloDamage is applied here.
  function strike(craft, attackType, soloDamage) {
    if (!online() && craft.id === "sandcomb") return craft.damage(soloDamage);
    if (!online()) { damageLocal(craft, soloDamage, attackType); return; }
    const now = performance.now();
    if (attackType === "lasgun" && !craft.shield.active && now - lastStrikeAt < 50) return; // the beam reports 20 times a second
    lastStrikeAt = now;
    sendMove(); // the server checks where we are and which way we face
    emit("hitRaptor", { id: craft.id, attackType });
  }

  const REFUSALS = {
    down: "It is destroyed",
    taken: "Someone else is flying it",
    full: "Passenger seats are full",
    far: "Too far from the craft",
  };

  function addPad(pad) {
    const parked = crafts.find(c => c.id === pad.id);
    if (parked) return parked;
    pads.push(pad);
    const craft = makeCraft(pad);
    crafts.push(craft);
    api.solids.push(craft);
    combatants.push(craft);
    for (const equip of outfitters) equip(craft);
    seat(craft);
    return craft;
  }

  Object.assign(api, {
    addPad,
    // A planet can load after the weapons systems were created.
    onCraftReady(equip) {
      combatants.forEach(equip);
      outfitters.push(equip);
    },
    // A fold moves the existing hull. Retain damage, fuel and ownership.
    foldLighter({ x, y, z, yaw, mode }) {
      if (pilot?.modelType !== "lighter" || passenger) return;
      Object.assign(pilot, { x, y, z, yaw, reentry: 0, power: 0, climbInput: 0, spacePitch: 0 });
      seat(pilot);
      takeSeat(pilot);
      pilot.mode = mode;
      api.cam = 1;
      noticeTime = 0;
    },
    // Come out of a fold in the Lighter: on the Arrakis Heighliner's deck, or hovering `at`
    // a berth elsewhere.
    arriveByLighter(at) {
      if (online()) return;
      const ship = GameWorld.HEIGHLINER;
      const pad = { id: "guild-passage", model: "lighter", x: at ? at.x : ship.x, z: at ? at.z : ship.z + ship.bay.z,
        yaw: at ? at.yaw : ship.bay.side * Math.PI / 2 };
      let craft = (pilot?.modelType === "lighter" && pilot) || crafts.find(c => c.modelType === "lighter" && !c.down &&
        GameWorld.isOnHeighlinerDeck(c.x, c.y, c.z)) || crafts.find(c => c.id === pad.id);
      if (pilot && pilot !== craft) leaveSeat();
      if (!craft) craft = addPad(pad);
      Object.assign(craft, { x: pad.x, y: at ? at.y : ship.deckY, z: pad.z, yaw: pad.yaw, health: craft.frame.hp,
        reentry: 0, power: 0, climbInput: 0, spacePitch: 0 });
      setDown(craft, false);
      takeSeat(craft);
      if (at) craft.mode = "hover";
      api.cam = 1;
      noticeTime = 0;
    },
    fly,
    syncRemoteCrafts,
    update,
    applyState,
    applyStores,
    applyImpulse(id, impulse) {
      const c = combatants.find(c => c.id === id);
      if (c && !c.down && !c.stationary) ThopterKit.addKick(c, impulse);
    },
    toggleShield() {
      if (!pilot || passenger) return;
      const s = pilot.shield;
      if (!s.active && !ThopterKit.shieldReady(s)) {
        say(s.charge < .25 ? "Shield recharging · Needs 25%" : "Shield cycling", .75);
        if (!online()) return;
      }
      if (online()) emit("vehicleShield", {});
      else ThopterKit.toggleShield(s);
    },
    blast(points) {
      if (online()) return;
      for (const craft of combatants) {
        if (!craft.down) damageLocal(craft, ThopterKit.reactionDamage(craft.model.group.position, points), "atomic_holtzman");
      }
    },
    patrolDestroyed(craft, cause) { setDown(craft, true, false, cause); },
    hitTest,
    nearestHull,
    strike,
    say,
    // Solo admin shortcut. Clear momentum so a boosted aircraft stays put on arrival.
    landAtField() {
      if (online() || !pilot?.armed) return;
      // Pilots can park several airframes here while comparing kits. Leave the
      // north side open for the fixed lighter and its loading ramp.
      const { x, y, z } = ThopterKit.field;
      const spots = [[0, 0], [34, 38], [-36, 0], [-36, 38], [0, 48], [62, 6], [-54, -36]];
      const free = spots.find(([dx, dz]) => crafts.every(c => c === pilot || c.down ||
        Math.hypot(c.x - x - dx, c.z - z - dz) >= 32));
      if (!free) return say("Arrakeen landing field is full");
      noticeTime = 0;
      pilot.kick = null;
      motion = flightMotion(pilot.yaw);
      Object.assign(pilot, { x: x + free[0], y, z: z + free[1], mode: "landed", pitch: 0, bank: 0 });
      player.position.copy(pilot);
      velocity.set(0, 0, 0);
      seat(pilot);
    },
    // The worm took the pilot: the craft goes down its throat with them.
    swallowed() {
      const craft = pilot;
      if (!craft) return;
      leaveSeat();
      setDown(craft, true);
    },
    // Solo play: the worm came up at point and swallows empty craft on the sand around it.
    wormStrike(point, radius) {
      if (online()) return; // the server decides
      for (const craft of api.solids) {
        if (craft.down || craft === pilot || craft.y === null) continue;
        if (Math.hypot(craft.x - point.x, craft.z - point.z) > radius || !onSand(craft.x, craft.z)) continue;
        if (craft.y > groundAt(craft.x, craft.z) + GameTuning.raptorWormReach) continue;
        if (craft.stationary) craft.consumed = true;
        setDown(craft, true);
      }
    },
    // Dying, or anything else that ends the flight at once. The craft goes back to its pad.
    forceExit() { if (pilot) leaveSeat({ home: true }); },
    boarded(id, riding = false) {
      pending = "";
      const craft = crafts.find((c) => c.id === id);
      if (craft && !pilot) takeSeat(craft, riding);
    },
    rejected(reason) {
      pending = "";
      if (REFUSALS[reason]) say(REFUSALS[reason]);
    },
    exited(exit) { if (pilot) leaveSeat({ exit }); },
    exitRejected() {
      pending = "";
      say("Cannot get out here");
    },
  });
  crafts.forEach(seat);
  return api;
}
