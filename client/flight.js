// Raptor Scout ornithopters: the craft parked at each base, boarding, flight and the pilot's
// prompt. The page supplies input and world queries; online, the server decides who is aboard.
import * as THREE from "three";
import { createRaptorScout } from "../assets/raptor-scout.js";
import { createDragonflyThopter } from "../assets/dragonfly-thopter.js";
import { createGuildLighter } from "../assets/guild-lighter.js";

export const FLIGHT = {
  scale: 2.5,           // the model is built at human size; players here are about 5 units tall
  skidOffset: 1.58 * 2.5, // the model's origin sits this far above the bottom of its skids
  boardRange: 15,
  stepOut: 8.5,         // how far to the side the pilot gets out
  cruiseSpeed: 48,
  jetSpeed: 95,
  climbSpeed: 22,
  sinkSpeed: 18,
  hullHalfWidth: GameTuning.raptorHullHalfWidth,   // the hull as a box: solid to walk into, and what weapons hit
  hullHalfLength: GameTuning.raptorHullHalfLength,
  hullHeight: GameTuning.raptorHullHeight,
  lighterCruiseSpeed: 76,
  lighterJetSpeed: 164,
  lighterClimbSpeed: 68,
  lighterOrbitalClimbSpeed: 112,
  lighterSinkSpeed: 58,
  lighterHardCeiling: 2380, // orbital ceiling (server allows 2400)
  spaceFrom: 450,           // the lighter gains full control of its pitch between these heights
  spaceFull: 800,
  spaceNoseMax: 1.45,       // almost straight up or down
  noisePerSecond: 1.0,  // beating wings carry through the sand
  noseReach: 15,        // how far ahead of the cockpit the hull keeps clear of rock
  levelView: -0.28,     // camera pitch at which the craft flies level: the view the game starts with
  noseDeadZone: 0.07,   // looking this close to level holds height
  noseMax: 0.6,         // steepest climb or dive the view can ask for, in radians
};

const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const wrap = (angle) => ((angle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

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
    onDestroyed,       // (position, craft, wasOurs) -> a craft blew up; wasOurs: the player was flying it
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
  const velocity = player.userData.velocity;

  const crafts = pads.map((pad) => {
    const modelType = pad.model === "lighter" ? "lighter" : (pad.model === "dragonfly" ? "dragonfly" : "raptor");
    const createModel = modelType === "lighter"
      ? createGuildLighter
      : (modelType === "dragonfly" ? createDragonflyThopter : createRaptorScout);
    const model = createModel(THREE, { mode: "landed", shadows: deps.shadows !== false });
    model.group.scale.setScalar(FLIGHT.scale);
    scene.add(model.group);
    return {
      pad,
      id: pad.id,
      modelType,
      label: modelType === "lighter"
        ? "Guild Lighter"
        : (modelType === "dragonfly" ? "Dragonfly Thopter" : "Raptor Scout"),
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
      health: GameTuning.raptorHealth,
      down: false,
      downFor: 0,
      armed: modelType === "raptor", // only the Raptor carries guns and a thumper
      thumper: modelType === "raptor",
    };
  });

  let pilot = null;        // the craft the local player is flying
  let pending = "";        // "board" or "exit" while waiting for the server's answer
  let speed = 0;
  let vy = 0;
  let nose = 0; // how far the view has the nose up (+) or down (-), in radians
  let exitLock = 0;
  let interactWasDown = false;
  let notice = "";
  let noticeTime = 0;
  let crashWait = 0;       // seconds before another crash can count
  let lastStrikeAt = 0;
  const blast = createBlast();
  const api = {
    crafts,
    cam: 0, // 0..1, eases the camera out to a chase view
    space: 0, // 0..1, how far the piloted lighter is into space
    get piloting() { return Boolean(pilot); },
    get isLighter() { return pilot?.modelType === "lighter"; },
    get modelType() { return pilot ? pilot.modelType : null; },
    get pilot() { return pilot; },
    get mode() { return pilot ? pilot.mode : null; },
    get speed() { return speed; },
  };

  // Highest ground, rock, or Heighliner magnetic deck surface at or below y.
  function floorAt(x, y, z) {
    const deck = typeof GameWorld !== "undefined" && GameWorld.heighlinerDeckHeight
      ? GameWorld.heighlinerDeckHeight(x, z)
      : -Infinity;
    if (deck > -Infinity && Number.isFinite(y) && y >= deck - 6) return deck;
    const ground = groundAt(x, z);
    const from = Number.isFinite(y) ? y + 2.5 : ground + 400;
    origin.set(x, from, z);
    const hit = raycast(origin, DOWN, Math.max(4, from - ground));
    return hit && hit.point.y > ground ? hit.point.y : ground;
  }

  function seat(craft) {
    const y = craft.y ?? floorAt(craft.x, Infinity, craft.z);
    craft.model.group.position.set(craft.x, y + FLIGHT.skidOffset, craft.z);
    craft.model.group.rotation.y = craft.yaw;
  }

  // A craft is solid: walking into its hull slides the player around it.
  function blockPlayer(craft) {
    if (craft.down) return;
    const g = craft.model.group.position;
    const pos = player.position;
    if (pos.y > g.y - FLIGHT.skidOffset + FLIGHT.hullHeight) return;
    const yaw = craft.model.group.rotation.y;
    const dx = pos.x - g.x;
    const dz = pos.z - g.z;
    const along = (dx * Math.sin(yaw)) + (dz * Math.cos(yaw));
    const across = (dx * Math.cos(yaw)) - (dz * Math.sin(yaw));
    const halfL = craft.modelType === "lighter" ? 14.5 : FLIGHT.hullHalfLength;
    const halfW = craft.modelType === "lighter" ? 7.2 : FLIGHT.hullHalfWidth;
    const overAlong = halfL - Math.abs(along);
    const overAcross = halfW - Math.abs(across);
    if (overAlong <= 0 || overAcross <= 0) return;
    // Push out through the nearer side.
    if (overAcross < overAlong) {
      const push = Math.sign(across || 1) * overAcross;
      pos.x += Math.cos(yaw) * push;
      pos.z -= Math.sin(yaw) * push;
    } else {
      const push = Math.sign(along || 1) * overAlong;
      pos.x += Math.sin(yaw) * push;
      pos.z += Math.cos(yaw) * push;
    }
  }

  function say(text, seconds = 2.2) {
    notice = text;
    noticeTime = seconds;
  }

  function nearestFree() {
    let best = null;
    let bestDistance = FLIGHT.boardRange;
    for (const craft of crafts) {
      if (craft.occupant || craft.down) continue;
      const g = craft.model.group.position;
      const d = Math.hypot(player.position.x - g.x, player.position.z - g.z);
      if (d <= bestDistance && Math.abs(player.position.y - (g.y - FLIGHT.skidOffset)) < 7) {
        best = craft;
        bestDistance = d;
      }
    }
    return best;
  }

  function takeSeat(craft) {
    pilot = craft;
    craft.occupant = "local";
    craft.mode = "landed";
    craft.bank = 0;
    craft.pitch = 0;
    speed = 0;
    vy = 0;
    exitLock = 0.35;
    const g = craft.model.group.position;
    craft.yaw = craft.model.group.rotation.y;
    player.visible = false;
    velocity.set(0, 0, 0);
    player.position.set(g.x, g.y - FLIGHT.skidOffset, g.z);
    player.rotation.y = craft.yaw;
    camera.rotation.set(-0.12, craft.yaw + Math.PI, 0); // look along the nose
    onBoard?.();
  }

  // Puts the player back on their feet beside the craft. home: the craft returns to its pad.
  function leaveSeat({ home = false } = {}) {
    const craft = pilot;
    if (!craft) return;
    pilot = null;
    pending = "";
    craft.occupant = null;
    craft.mode = "landed";
    speed = 0;
    vy = 0;
    player.visible = true;
    const here = player.position;
    if (home) {
      Object.assign(craft, { x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw, thumper: craft.armed });
    } else {
      Object.assign(craft, { x: here.x, y: here.y, z: here.z });
      // Step out beside a skid, on whichever side is level enough to stand on.
      for (const side of [1, -1]) {
        const angle = craft.yaw + (side * Math.PI) / 2;
        const x = here.x + Math.sin(angle) * FLIGHT.stepOut;
        const z = here.z + Math.cos(angle) * FLIGHT.stepOut;
        const y = floorAt(x, here.y + 1.5, z);
        if (Math.abs(y - here.y) < 2.5 || side === -1) {
          player.position.set(x, Math.abs(y - here.y) < 2.5 ? y : here.y, z);
          break;
        }
      }
    }
    velocity.set(0, 0, 0);
    player.userData.grounded = true;
    player.userData.jumpBuffer = 0;
    player.rotation.y = craft.yaw;
    seat(craft);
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
      leaveSeat();
    }
  }

  // One step of flight. Returns what the page needs for surface, noise and networking.
  function fly(delta, input) {
    const craft = pilot;
    const pos = player.position;
    const active = input.active;
    const landed = craft.mode === "landed";
    player.userData.jumpBuffer = 0;
    if (landed) nose = api.space = 0;

    // The nose follows where the camera looks; A/D add a little extra turn.
    camera.getWorldDirection(heading);
    heading.y = 0;
    if (heading.lengthSq() < 1e-4) heading.set(0, 0, -1);
    heading.normalize();
    const previousYaw = craft.yaw;
    const agile = craft.modelType === "dragonfly";
    const lighter = craft.modelType === "lighter";
    if (active && !landed) {
      craft.yaw += wrap(Math.atan2(heading.x, heading.z) - craft.yaw) * (1 - Math.exp(-(agile ? 4.4 : (lighter ? 2.6 : 3.2)) * delta));
      craft.yaw += input.turn * (agile ? 1.15 : (lighter ? 0.78 : 0.9)) * delta;
    } else if (active) {
      craft.yaw += input.turn * (agile ? 1.0 : 0.8) * delta;
    }
    const yawRate = wrap(craft.yaw - previousYaw) / Math.max(delta, 1e-4);

    // S brakes the Lighter even while W or boost is held. C controls descent.
    const brake = active && lighter && input.brake;
    const jet = active && !landed && input.jet && !brake;
    const forward = active && input.forward > 0.2 && !brake;
    const back = brake || (active && input.forward < -0.2);
    const cruiseSpd = lighter ? FLIGHT.lighterCruiseSpeed : FLIGHT.cruiseSpeed;
    const jetSpd = lighter ? FLIGHT.lighterJetSpeed : FLIGHT.jetSpeed;
    let targetSpeed = 0;
    if (!landed) {
      if (jet) targetSpeed = back ? cruiseSpd : jetSpd;
      else if (forward) targetSpeed = cruiseSpd * Math.min(1, input.forward);
    }
    speed = THREE.MathUtils.damp(speed, targetSpeed, back ? 3.2 : (jet ? 2.0 : 2.6), delta);

    // Up and down. Pulling back at a standstill also descends, so a touch stick can land.
    let climb = active ? input.climb : 0;
    if (back && !brake && !jet && Math.abs(speed) < 3) climb = Math.min(climb, -1);
    craft.climbInput = climb;
    craft.power = jet ? 1 : forward ? 0.45 : 0;
    let floor = floorAt(pos.x, pos.y, pos.z);
    let altitude = pos.y - floor;
    if (landed) {
      if (active && (input.climb > 0 || forward)) {
        craft.mode = "hover";
        vy = lighter ? 18 : 9;
      } else {
        vy = 0;
        pos.y = floor;
      }
    }
    if (craft.mode !== "landed") {
      // Under way, the nose follows the view up and down: look up to climb, down to dive.
      // Space and C still move the craft straight up and down, and are all there is at a hover.
      // In space the lighter's nose goes wherever the pilot looks, even at rest, so it can be
      // pointed at the planet and flown home.
      const space = lighter ? THREE.MathUtils.smoothstep(pos.y, FLIGHT.spaceFrom, FLIGHT.spaceFull) : 0;
      const look = camera.rotation.x - THREE.MathUtils.lerp(FLIGHT.levelView, 0, space);
      const steepest = THREE.MathUtils.lerp(FLIGHT.noseMax, FLIGHT.spaceNoseMax, space);
      const deadZone = FLIGHT.noseDeadZone * (1 - space);
      const viewNose = active
        ? THREE.MathUtils.clamp(Math.sign(look) * Math.max(0, Math.abs(look) - deadZone), -steepest, steepest) : nose;
      nose = climb === 0 && active && speed > 3 ? viewNose : 0;
      craft.spacePitch = active ? viewNose : craft.pitch;
      api.space = space;
      const climbSpd = lighter ? (jet ? FLIGHT.lighterOrbitalClimbSpeed : FLIGHT.lighterClimbSpeed) : FLIGHT.climbSpeed;
      const sinkSpd = lighter ? FLIGHT.lighterSinkSpeed : FLIGHT.sinkSpeed;
      const targetVy = climb > 0 ? climbSpd : climb < 0 ? -sinkSpd
        : nose !== 0 ? speed * Math.sin(nose)
        : space > 0 || (altitude < 6 && speed < 3) ? 0 : -0.6;
      vy = THREE.MathUtils.damp(vy, targetVy, agile ? 4.6 : (lighter ? 2.8 : 3.5), delta);
      // A little lift while cruising low, so the craft rides over dune crests.
      if (climb === 0 && nose >= 0 && speed > 6 && altitude < 8) vy = Math.max(vy, 1.5);
    }
    // Atmospheric re-entry glow when diving back into Arrakis atmosphere
    craft.reentry = (lighter && vy < -16 && pos.y > 460 && pos.y < 1060)
      ? THREE.MathUtils.clamp((-vy - 16) / 36, 0, 1) * (1 - Math.abs(pos.y - 760) / 300)
      : 0;

    // The hull is a box. Slide it sideways out of rock, then stop its nose short of rock ahead.
    heading.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw));
    side.set(heading.z, 0, -heading.x);
    let step = speed * Math.cos(nose) * delta; // a steep climb or dive covers less ground
    if (craft.mode !== "landed") {
      const half = FLIGHT.hullHalfWidth;
      let shove = 0; // along side: positive when rock presses on the other flank
      for (const along of [-8, 0, 8]) {
        for (const up of [2.5, 5.5]) {
          for (const flank of [1, -1]) {
            origin.copy(pos).addScaledVector(heading, along);
            origin.y += up;
            probe.copy(side).multiplyScalar(flank);
            const hit = raycast(origin, probe, half);
            if (!hit) continue;
            const depth = (half - hit.distance) * -flank;
            if (Math.abs(depth) > Math.abs(shove)) shove = depth;
          }
        }
      }
      if (shove) {
        pos.addScaledVector(side, THREE.MathUtils.clamp(shove, -45 * delta, 45 * delta));
        speed = THREE.MathUtils.damp(speed, Math.min(speed, FLIGHT.cruiseSpeed * 0.5), 4, delta); // scraping rock is slow
      }
      if (step > 0) {
        let clear = Infinity;
        let closing = 0;
        for (const across of [-(half - 0.5), 0, half - 0.5]) {
          for (const up of [2.5, 4, 6.5]) {
            origin.copy(pos).addScaledVector(side, across);
            origin.y += up;
            const hit = raycast(origin, heading, FLIGHT.noseReach + step);
            if (hit && hit.distance < clear) {
              clear = hit.distance;
              // Closing speed: a glancing touch counts for less than a head-on one.
              closing = speed * Math.min(1, Math.max(0, -heading.dot(normalOf(hit, probe))) + 0.15);
            }
          }
        }
        if (clear < Infinity) {
          if (crashWait <= 0 && crashDamage(closing) > 0) {
            crashWait = 0.6;
            if (online()) emit("raptorCrash", { speed: closing });
            else damageLocal(craft, crashDamage(closing));
          }
          step = Math.max(0, Math.min(step, clear - FLIGHT.noseReach));
          speed = THREE.MathUtils.damp(speed, 0, 6, delta);
        }
      }
    }
    pos.x = THREE.MathUtils.clamp(pos.x + heading.x * step, -worldHalf, worldHalf);
    pos.z = THREE.MathUtils.clamp(pos.z + heading.z * step, -worldHalf, worldHalf);

    if (craft.mode !== "landed") {
      // Rock overhead (flying under an arch) stops the climb.
      if (vy > 0) {
        origin.set(pos.x, pos.y + 1, pos.z);
        if (raycast(origin, UP, 8 + vy * delta)) vy = 0;
      }
      pos.y += vy * delta;
      velocity.set(heading.x * speed, vy, heading.z * speed);
      pushOut(delta, velocity);

      floor = floorAt(pos.x, pos.y, pos.z);
      // A fixed elevation lets the pilot climb before reaching a cliff
      // and stay level as the ground falls away on the far side.
      const ceiling = lighter ? FLIGHT.lighterHardCeiling : GameTuning.raptorMaxElevation;
      if (pos.y > ceiling) {
        pos.y = ceiling;
        vy = Math.min(vy, 0);
      }
      if (pos.y <= floor + 0.05) {
        pos.y = floor;
        if (vy <= 0.5 && climb <= 0) {
          vy = 0;
          if (Math.abs(speed) < 12) {
            craft.mode = "landed";
            speed = 0;
          } else {
            speed = THREE.MathUtils.damp(speed, 0, 2.2, delta); // touching down fast: skid to a stop
          }
        }
      }
      altitude = Math.max(0, pos.y - floor);
      if (craft.mode !== "landed") craft.mode = jet ? "jet" : (Math.abs(speed) < 8 ? "hover" : "glide");
    }

    velocity.set(heading.x * speed, craft.mode === "landed" ? 0 : vy, heading.z * speed);
    player.userData.grounded = craft.mode === "landed";
    player.rotation.y = craft.yaw;
    const flying = craft.mode !== "landed";
    craft.bank = THREE.MathUtils.damp(craft.bank, flying ? THREE.MathUtils.clamp(yawRate * 0.22, -0.55, 0.55) : 0, 4, delta);
    // An ornithopter tips with its climb. The lighter rises level on its belly jets, and otherwise
    // points along its nose; in space that is exactly where the pilot looks.
    const attitude = !flying ? 0
      : lighter ? THREE.MathUtils.lerp(nose, craft.spacePitch, api.space)
      : THREE.MathUtils.clamp(Math.atan2(vy, Math.max(Math.abs(speed), 24)) * 0.9, -0.55, 0.55) - (jet ? 0.04 : 0);
    craft.pitch = THREE.MathUtils.damp(craft.pitch, attitude, lighter ? 4 : 3, delta);
    craft.x = pos.x;
    craft.y = pos.y;
    craft.z = pos.z;
    craft.model.group.position.set(pos.x, pos.y + FLIGHT.skidOffset, pos.z);
    craft.model.group.rotation.y = craft.yaw;
    return {
      airborne: altitude > GameTuning.raptorWormReach, // out of the worm's reach
      noise: flying ? FLIGHT.noisePerSecond * delta : 0,
    };
  }

  // Every frame: the interact key, other pilots' craft, wing animation and the prompt.
  function update(delta, input) {
    const pressed = input.interact && !interactWasDown;
    interactWasDown = input.interact;
    exitLock = Math.max(0, exitLock - delta);
    crashWait = Math.max(0, crashWait - delta);
    blast.update(delta);
    noticeTime = Math.max(0, noticeTime - delta);
    api.cam = THREE.MathUtils.damp(api.cam, pilot ? 1 : 0, 2.5, delta);

    let prompt = "";
    const wasPiloting = Boolean(pilot);
    if (pilot && pressed && exitLock <= 0 && !pending) requestExit();
    if (pilot) {
      const orbitHint = pilot.modelType === "lighter" ? " · Space+Shift orbital burn" : " · Shift jet";
      prompt = pilot.mode === "landed"
        ? `${pilot.label} · Space or W take off · E get out`
        : `${Math.abs(speed).toFixed(0)} m/s · W speed · S slow · ${api.space > 0.5 ? "Look where you want to fly" : "Look up / down to climb / dive"} · Space / C straight up / down${orbitHint}${pilot.armed ? ` · Click guns${pilot.thumper ? " · Q thumper" : ""}` : ""}`;
      if (pilot.health < GameTuning.raptorHealth) prompt += ` · Hull ${Math.max(1, Math.round((pilot.health / GameTuning.raptorHealth) * 100))}%`;
    } else if (!wasPiloting && !pending && !blocked()) {
      const craft = nearestFree();
      if (craft) {
        prompt = `Press E to board the ${craft.label}`;
        if (pressed) requestBoard(craft);
      }
    }
    if (noticeTime > 0) prompt = notice;

    for (const [, rp] of remotePlayers) {
      if (!rp.data.vehicle) rp.mesh.visible = true;
    }
    for (const craft of crafts) {
      // Solo play: a destroyed craft comes back on its pad by itself.
      if (craft.down && !online() && (craft.downFor -= delta) <= 0) {
        Object.assign(craft, { x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw, health: GameTuning.raptorHealth, thumper: craft.armed });
        setDown(craft, false);
      }
      if (craft === pilot || craft.down) continue;
      if (!pilot) blockPlayer(craft);
      const rp = craft.occupant ? remotePlayers.get(craft.occupant) : null;
      if (rp) {
        // Another pilot: the craft goes where they go, and they are inside it.
        const m = rp.mesh.position;
        craft.model.group.position.set(m.x, m.y + FLIGHT.skidOffset, m.z);
        craft.model.group.rotation.y = rp.mesh.rotation.y;
        craft.mode = rp.data.vehicleMode || craft.mode;
        rp.mesh.visible = false;
      } else if (!craft.occupant) {
        craft.mode = "landed";
        if (craft.y === null) seat(craft); // rock under a pad may not exist yet on the first frames
      }
    }

    for (const craft of crafts) {
      const g = craft.model.group.position;
      if (craft.down || (!craft.occupant && camera.position.distanceToSquared(g) > 700 * 700)) continue;
      const floor = craft.occupant ? floorAt(g.x, g.y, g.z) : g.y - FLIGHT.skidOffset;
      craft.model.update(delta, {
        mode: craft.mode,
        bank: craft === pilot ? craft.bank : 0,
        pitch: craft === pilot ? craft.pitch : 0,
        climb: craft === pilot ? craft.climbInput : 0,
        power: craft === pilot ? craft.power : undefined, // others: judged from their mode
        reentry: craft === pilot ? craft.reentry : 0,
        altitude: (Math.max(0, g.y - FLIGHT.skidOffset - floor) + FLIGHT.skidOffset) / FLIGHT.scale, // in the model's own units
      });
    }

    if (prompt) promptEl.textContent = prompt;
    promptEl.classList.toggle("show", Boolean(prompt));
    promptEl.classList.toggle("flying", Boolean(pilot));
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
      craft.thumper = craft.armed && data.thumper !== false;
      if (data.down && !craft.down) {
        const ours = craft === pilot;
        if (ours) leaveSeat();
        craft.occupant = null;
        setDown(craft, true, ours);
        continue;
      }
      if (craft.down && data.down) continue;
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
  function setDown(craft, down, ours = false) {
    if (down && !craft.down) {
      blast.at(craft.model.group.position);
      onDestroyed?.(craft.model.group.position, craft, ours);
    }
    craft.down = down;
    craft.downFor = down ? GameTuning.raptorRespawnSeconds : 0;
    craft.model.group.visible = !down;
    if (!down) seat(craft);
  }

  // Solo play has no server, so the page keeps the craft's health itself.
  function damageLocal(craft, amount) {
    if (craft.down || !(amount > 0)) return;
    craft.health -= amount;
    if (craft.health > 0) return;
    const ours = craft === pilot;
    if (ours) leaveSeat();
    setDown(craft, true, ours);
  }

  // Where the segment from start to end enters a craft's hull box (grown by pad), nearest first.
  function hitTest(start, end, pad = 0) {
    let best = null;
    for (const craft of crafts) {
      if (craft.down || craft === pilot) continue;
      const g = craft.model.group.position;
      const yaw = craft.model.group.rotation.y;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const half = [FLIGHT.hullHalfWidth + pad, FLIGHT.hullHeight / 2 + pad, FLIGHT.hullHalfLength + pad];
      const centreY = g.y - FLIGHT.skidOffset + FLIGHT.hullHeight / 2;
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
      const across = THREE.MathUtils.clamp((from.x - g.x) * cos - (from.z - g.z) * sin, -FLIGHT.hullHalfWidth, FLIGHT.hullHalfWidth);
      const along = THREE.MathUtils.clamp((from.x - g.x) * sin + (from.z - g.z) * cos, -FLIGHT.hullHalfLength, FLIGHT.hullHalfLength);
      const floor = g.y - FLIGHT.skidOffset;
      probe.set(g.x + cos * across + sin * along, THREE.MathUtils.clamp(from.y + 2, floor, floor + FLIGHT.hullHeight), g.z - sin * across + cos * along);
      const d = probe.distanceTo(from);
      if (d < bestDistance) { best = craft; bestDistance = d; out.copy(probe); }
    }
    return best;
  }

  // A weapon hit a craft. Online the server decides the damage; solo, soloDamage is applied here.
  function strike(craft, attackType, soloDamage) {
    if (!online()) { damageLocal(craft, soloDamage); return; }
    const now = performance.now();
    if (attackType === "lasgun" && now - lastStrikeAt < 50) return; // the beam reports 20 times a second
    lastStrikeAt = now;
    sendMove(); // the server checks where we are and which way we face
    emit("hitRaptor", { id: craft.id, attackType });
  }

  // A fireball, dark smoke that rises, a flash of light and flying debris, reused for every explosion.
  function createBlast() {
    const group = new THREE.Group();
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false });
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), glow(0xff6a14, 1));
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), glow(0xfff0b0, 1));
    const puffGeometry = new THREE.IcosahedronGeometry(1, 2);
    const puffs = Array.from({ length: 7 }, (_, i) => {
      const mesh = new THREE.Mesh(puffGeometry, new THREE.MeshBasicMaterial({ color: 0x1d1712, transparent: true, depthWrite: false }));
      const angle = (i / 7) * Math.PI * 2;
      return { mesh, x: Math.cos(angle) * (i ? 5 : 0), z: Math.sin(angle) * (i ? 5 : 0), rise: 9 + (i % 3) * 5, size: 5 + (i % 4) * 1.6 };
    });
    const light = new THREE.PointLight(0xff9040, 0, 260, 1.6);
    const count = 90;
    const positions = new Float32Array(count * 3), speeds = new Float32Array(count * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const debris = new THREE.Points(geometry, new THREE.PointsMaterial({ color: 0xffb050, size: 1.6, transparent: true, depthWrite: false, toneMapped: false }));
    debris.frustumCulled = false;
    group.add(...puffs.map((p) => p.mesh), ball, core, light, debris);
    group.visible = false;
    scene.add(group);
    let age = Infinity;
    return {
      at(position) {
        group.position.copy(position);
        for (let i = 0; i < count; i += 1) {
          const a = Math.random() * Math.PI * 2, up = 0.2 + Math.random() * 0.9, v = 25 + Math.random() * 55;
          positions.set([0, 0, 0], i * 3);
          speeds.set([Math.cos(a) * v * (1 - up * 0.5), up * v, Math.sin(a) * v * (1 - up * 0.5)], i * 3);
        }
        age = 0;
        group.visible = true;
      },
      update(delta) {
        if (age === Infinity) return;
        age += delta;
        const t = age / 3.2;
        if (t >= 1) { age = Infinity; group.visible = false; return; }
        const burst = 1 - Math.pow(1 - Math.min(1, age / 0.35), 3); // fast out, then it hangs
        ball.scale.setScalar(2 + 13 * burst);
        ball.material.opacity = Math.max(0, 1 - age / 0.9);
        core.scale.setScalar(1 + 8 * burst);
        core.material.opacity = Math.max(0, 1 - age / 0.45);
        for (const puff of puffs) {
          puff.mesh.position.set(puff.x * (1 + t * 1.5), 2 + puff.rise * Math.sqrt(t) * 2.2, puff.z * (1 + t * 1.5));
          puff.mesh.scale.setScalar(puff.size * (0.4 + 1.5 * Math.sqrt(t)));
          puff.mesh.material.opacity = 0.85 * Math.min(1, age / 0.25) * (1 - t) ** 1.5;
        }
        light.intensity = 1200 * Math.max(0, 1 - age / 0.7);
        for (let i = 0; i < count; i += 1) {
          speeds[i * 3 + 1] -= 60 * delta;
          for (let k = 0; k < 3; k += 1) positions[i * 3 + k] += speeds[i * 3 + k] * delta;
        }
        geometry.attributes.position.needsUpdate = true;
        debris.material.opacity = Math.max(0, 1 - age / 1.6);
      },
    };
  }

  const REFUSALS = {
    down: "It is destroyed",
    taken: "Someone else is flying it",
    far: "Too far from the craft",
  };

  Object.assign(api, {
    fly,
    update,
    applyState,
    hitTest,
    nearestHull,
    strike,
    say,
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
      for (const craft of crafts) {
        if (craft.down || craft === pilot || craft.y === null) continue;
        if (Math.hypot(craft.x - point.x, craft.z - point.z) > radius || !onSand(craft.x, craft.z)) continue;
        if (craft.y > groundAt(craft.x, craft.z) + GameTuning.raptorWormReach) continue;
        setDown(craft, true);
      }
    },
    // Dying, or anything else that ends the flight at once. The craft goes back to its pad.
    forceExit() { if (pilot) leaveSeat({ home: true }); },
    boarded(id) {
      pending = "";
      const craft = crafts.find((c) => c.id === id);
      if (craft && !pilot) takeSeat(craft);
    },
    rejected(reason) {
      pending = "";
      if (REFUSALS[reason]) say(REFUSALS[reason]);
    },
    exited() { if (pilot) leaveSeat(); },
    exitRejected() {
      pending = "";
      say("Cannot get out here");
    },
  });
  crafts.forEach(seat);
  return api;
}
