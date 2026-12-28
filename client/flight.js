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
  hullHalfWidth: 5.5,   // solid footprint of a parked craft, for walking into it
  hullHalfLength: 11.5,
  hullHeight: 7.5,
  openCeiling: 150,     // units above the dunes in open desert
  rockClearance: 60,    // units above a rock top the craft may climb
  hardCeiling: 270,     // never higher than this above the dunes (the server allows 290)
  lighterCruiseSpeed: 76,
  lighterJetSpeed: 164,
  lighterClimbSpeed: 68,
  lighterOrbitalClimbSpeed: 112,
  lighterSinkSpeed: 58,
  lighterHardCeiling: 2380, // orbital ceiling (server allows 2400)
  noisePerSecond: 1.0,  // beating wings carry through the sand
  noseReach: 15,        // how far ahead of the cockpit the craft checks for rock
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
    worldHalf, airborneHeight,
    online, localId, emit, sendMove, remotePlayers,
    blocked,           // () -> true when the player cannot board or fly (dead, riding, climbing)
    carrying,          // () -> true when the player holds spice
    onBoard, onExit,
  } = deps;

  const style = document.createElement("style");
  style.textContent = `
    #flightPrompt { position: fixed; left: 50%; bottom: 164px; transform: translateX(-50%); z-index: 22;
      padding: 9px 18px; border-radius: 999px; background: rgba(10, 6, 0, 0.78);
      border: 1px solid rgba(255, 205, 120, 0.48); color: #ffe1a6; font-size: 13px; letter-spacing: 0.05em;
      text-transform: uppercase; pointer-events: none; opacity: 0; transition: opacity 120ms linear;
      white-space: nowrap; max-width: 94vw; overflow: hidden; text-overflow: ellipsis; }
    #flightPrompt.show { opacity: 1; }`;
  document.head.appendChild(style);
  const promptEl = document.createElement("div");
  promptEl.id = "flightPrompt";
  document.body.appendChild(promptEl);

  const origin = new THREE.Vector3();
  const heading = new THREE.Vector3();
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
    };
  });

  let pilot = null;        // the craft the local player is flying
  let pending = "";        // "board" or "exit" while waiting for the server's answer
  let speed = 0;
  let vy = 0;
  let exitLock = 0;
  let interactWasDown = false;
  let notice = "";
  let noticeTime = 0;
  const api = {
    crafts,
    cam: 0, // 0..1, eases the camera out to a chase view
    get piloting() { return Boolean(pilot); },
    get isLighter() { return pilot?.modelType === "lighter"; },
    get modelType() { return pilot ? pilot.modelType : null; },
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
      if (craft.occupant) continue;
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
      Object.assign(craft, { x: craft.pad.x, y: null, z: craft.pad.z, yaw: craft.pad.yaw });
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
    if (carrying()) { say("Too heavy to fly with spice · bank it first"); return; }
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

    const jet = active && !landed && input.jet;
    const forward = active && input.forward > 0.2;
    const back = active && input.forward < -0.2;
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
    if (back && !jet && Math.abs(speed) < 3) climb = Math.min(climb, -1);
    craft.climbInput = climb;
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
      const climbSpd = lighter
        ? (jet ? FLIGHT.lighterOrbitalClimbSpeed : FLIGHT.lighterClimbSpeed)
        : FLIGHT.climbSpeed;
      const sinkSpd = lighter ? FLIGHT.lighterSinkSpeed : FLIGHT.sinkSpeed;
      const inSpace = lighter && pos.y > 450;
      const idleVy = inSpace ? 0 : (altitude < 6 && speed < 3 ? 0 : -0.6);
      const targetVy = climb > 0 ? climbSpd : climb < 0 ? -sinkSpd : idleVy;
      vy = THREE.MathUtils.damp(vy, targetVy, agile ? 4.6 : (lighter ? 2.8 : 3.5), delta);
      // A little lift while cruising low, so the craft rides over dune crests.
      if (climb === 0 && speed > 6 && altitude < 8) vy = Math.max(vy, 1.5);
    }
    // Atmospheric re-entry glow when diving back into Arrakis atmosphere
    craft.reentry = (lighter && vy < -16 && pos.y > 160 && pos.y < 760)
      ? THREE.MathUtils.clamp((-vy - 16) / 36, 0, 1) * (1 - Math.abs(pos.y - 420) / 360)
      : 0;

    // Forward: stop short of rock ahead of the nose.
    heading.set(Math.sin(craft.yaw), 0, Math.cos(craft.yaw));
    let step = speed * delta;
    if (craft.mode !== "landed" && step > 0) {
      origin.set(pos.x, pos.y + 4, pos.z);
      const wall = raycast(origin, heading, FLIGHT.noseReach + step);
      if (wall) {
        step = Math.max(0, Math.min(step, wall.distance - FLIGHT.noseReach));
        speed = THREE.MathUtils.damp(speed, 0, 6, delta);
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
      const ground = groundAt(pos.x, pos.z);
      const ceiling = lighter
        ? FLIGHT.lighterHardCeiling
        : Math.min(ground + FLIGHT.hardCeiling, Math.max(ground + FLIGHT.openCeiling, floor + FLIGHT.rockClearance));
      if (pos.y > ceiling) {
        pos.y = Math.max(ceiling, pos.y - 60 * delta);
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
    craft.pitch = THREE.MathUtils.damp(craft.pitch, flying ? THREE.MathUtils.clamp(vy * 0.013, -0.25, 0.25) - (jet ? 0.04 : 0) : 0, 3, delta);
    craft.x = pos.x;
    craft.y = pos.y;
    craft.z = pos.z;
    craft.model.group.position.set(pos.x, pos.y + FLIGHT.skidOffset, pos.z);
    craft.model.group.rotation.y = craft.yaw;
    return {
      airborne: altitude > airborneHeight,
      noise: flying ? FLIGHT.noisePerSecond * delta : 0,
    };
  }

  // Every frame: the interact key, other pilots' craft, wing animation and the prompt.
  function update(delta, input) {
    const pressed = input.interact && !interactWasDown;
    interactWasDown = input.interact;
    exitLock = Math.max(0, exitLock - delta);
    noticeTime = Math.max(0, noticeTime - delta);
    api.cam = THREE.MathUtils.damp(api.cam, pilot ? 1 : 0, 2.5, delta);

    let prompt = "";
    const wasPiloting = Boolean(pilot);
    if (pilot && pressed && exitLock <= 0 && !pending) requestExit();
    if (pilot) {
      const orbitHint = pilot.modelType === "lighter" ? " · Space+Shift orbital burn" : " · Shift jet";
      prompt = pilot.mode === "landed"
        ? `${pilot.label} · Space or W take off · E get out`
        : `${pilot.label} · ${Math.abs(speed).toFixed(0)} m/s · W speed · S slow/descend · Space climb${orbitHint}`;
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
      if (craft === pilot) continue;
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
      if (!craft.occupant && camera.position.distanceToSquared(g) > 700 * 700) continue;
      const floor = craft.occupant ? floorAt(g.x, g.y, g.z) : g.y - FLIGHT.skidOffset;
      craft.model.update(delta, {
        mode: craft.mode,
        bank: craft === pilot ? craft.bank : 0,
        pitch: craft === pilot ? craft.pitch : 0,
        climb: craft === pilot ? craft.climbInput : 0,
        reentry: craft === pilot ? craft.reentry : 0,
        altitude: (Math.max(0, g.y - FLIGHT.skidOffset - floor) + FLIGHT.skidOffset) / FLIGHT.scale, // in the model's own units
      });
    }

    if (prompt) promptEl.textContent = prompt;
    promptEl.classList.toggle("show", Boolean(prompt));
  }

  // The server's list of craft: where each one is and who is aboard.
  function applyState(list) {
    if (!Array.isArray(list)) return;
    const me = localId();
    for (const data of list) {
      const craft = crafts.find((c) => c.id === data?.id);
      if (!craft || !Number.isFinite(data.x) || !Number.isFinite(data.z)) continue;
      const occupant = typeof data.occupant === "string" ? data.occupant : null;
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
        seat(craft);
      }
    }
  }

  const REFUSALS = {
    spice: "Too heavy to fly with spice · bank it first",
    taken: "Someone else is flying it",
    far: "Too far from the craft",
  };

  Object.assign(api, {
    fly,
    update,
    applyState,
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
