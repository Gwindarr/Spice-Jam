// The same pilot inputs and aircraft dynamics drive both planets. Each
// world resolves the requested displacement against its own terrain.
import * as THREE from "three";

export const FLIGHT = {
  scale: 2.5,           // the model is built at human size; players here are about 5 units tall
  skidOffset: GameTuning.raptorSkidOffset,
  boardRange: 15,
  stepOut: 8.5,         // how far to the side the pilot gets out
  climbSpeed: 22,
  sinkSpeed: 18,
  hullHalfWidth: GameTuning.raptorHullHalfWidth,   // flight clearance and weapon hits only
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

// Wings and momentum. A thopter under way is an aircraft: it keeps its speed, turns on a
// radius and trades height for speed. Below wingSpeed the wings have to beat and it hovers.
export const WINGS = {
  wingSpeed: 16,     // slower than this there is no glide
  turnAccel: 70,     // sideways pull of the wings in a turn, m/s²
  hoverTurn: 4,      // rad/s, turning on the spot
  wingThrust: 18,    // m/s² from wingbeats
  jetThrust: 30,     // m/s² from the jet pods
  brake: 30,         // m/s² with the wings flared
  spill: 10,         // m/s² shedding speed above what the throttle asks for
  drag: 0.5,         // glide drag at rest, m/s²
  dragAtSpeed: 2,    // added at 60 m/s, growing with the square of speed
  sink: 2,           // m/s lost in a fast glide
  slowSink: 6,       // added as the glide slows towards wingSpeed
  gravity: 9.81,
};

export const pilotView = -0.12;

export function flightInput(key, active, stick, armed = true) {
  return {
    active,
    forward: THREE.MathUtils.clamp(key("KeyW") - key("KeyS") + (stick?.moveY ?? 0), -1, 1),
    turn: THREE.MathUtils.clamp(key("KeyA") - key("KeyD") - (stick?.moveX ?? 0), -1, 1),
    climb: key("Space") - Math.max(key("Control"), key("ControlLeft"), key("ControlRight"), key("KeyC")),
    brake: !!key("KeyS"),
    jet: !!(key("Shift") || key("ShiftLeft") || key("ShiftRight") || (armed && stick?.boost)),
  };
}

export function flightMotion(yaw) {
  return { speed: 0, strafe: 0, vy: 0, nose: 0, brakeTime: 0, track: yaw, space: 0 };
}

const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function advanceFlight(motion, craft, input, view, delta, height, floor) {
  let { speed, strafe, vy, nose, brakeTime, track, space } = motion;
  // The view faces local -Z and the craft faces +Z.
  const targetYaw = view.y + Math.PI;
  const active = input.active;
  const landed = craft.mode === "landed";
  if (landed) nose = space = 0;

  ThopterKit.burn(craft, delta);
  const empty = craft.fuel === 0;
  // The nose tracks the sight. The flight path follows with a little inertia.
  const previousYaw = craft.yaw;
  const agile = craft.modelType === "dragonfly" || craft.modelType === "dragonfly-solo";
  const lighter = craft.modelType === "lighter";
  const perf = lighter ? null : ThopterKit.performance(craft);
  const responseScale = perf?.response ?? 1;
  if (active && !landed) {
    const error = wrap(targetYaw - craft.yaw);
    const follow = lighter ? 2.6 : (agile ? 12 : 9.5);
    // The faster it flies, the wider it turns.
    const grip = agile ? 1.3 : 1;
    const limit = lighter ? Infinity
      : Math.min(WINGS.hoverTurn, WINGS.turnAccel / Math.max(speed, 1)) * grip * responseScale * delta;
    craft.yaw += THREE.MathUtils.clamp(error * (1 - Math.exp(-follow * delta)), -limit, limit);
    if (lighter) craft.yaw += input.turn * 0.78 * delta;
  } else if (active) {
    craft.yaw += input.turn * (agile ? 1.0 : 0.8) * delta;
  }
  const yawRate = wrap(craft.yaw - previousYaw) / Math.max(delta, 1e-4);

  const brake = active && input.brake;
  const jet = active && (!landed || !lighter) && input.jet && !brake && !empty;
  const forward = active && input.forward > 0.2 && !brake && !empty;
  const back = brake || (active && input.forward < -0.2);
  const cruiseSpd = lighter ? FLIGHT.lighterCruiseSpeed : perf.cruise;
  const jetSpd = lighter ? FLIGHT.lighterJetSpeed : perf.boost;
  let targetSpeed = 0;
  if (!landed) {
    if (jet) targetSpeed = back ? cruiseSpd : jetSpd;
    else if (forward) targetSpeed = cruiseSpd * Math.min(1, input.forward);
  }
  const response = lighter ? (back ? 3.2 : jet ? 2 : 2.6)
    : back ? 8 : targetSpeed > speed ? (agile ? 6 : 4.6) : agile ? 4 : 3.1;
  // A stationary craft has no previous direction of travel. Check before
  // accelerating so a long first frame cannot introduce sideways drift.
  const fromRest = speed < 3;
  // With no throttle and the wings carrying it, the craft glides: jets and wingbeats off.
  const winged = !lighter && !landed && speed >= WINGS.wingSpeed;
  const gliding = winged && !forward && !jet && !back && (empty || !active || input.climb === 0);
  if (lighter) {
    speed = THREE.MathUtils.damp(speed, targetSpeed, response * responseScale, delta);
  } else {
    const slope = Math.sin(nose) * WINGS.gravity;
    if (gliding) {
      const drag = (WINGS.drag + WINGS.dragAtSpeed * (speed / 60) ** 2) * (agile ? 1.6 : 1);
      speed -= (drag + slope) * delta;
    } else {
      const next = THREE.MathUtils.damp(speed, targetSpeed, response * responseScale, delta);
      const gain = (jet ? WINGS.jetThrust : WINGS.wingThrust) * responseScale * delta;
      const loss = (back ? WINGS.brake : winged ? WINGS.spill : Infinity) * delta;
      speed = THREE.MathUtils.clamp(next, speed - loss, speed + gain);
      // A powered dive still picks up speed. Thrust pays for a climb.
      if (winged && !back && slope < 0) speed -= slope * delta;
    }
    speed = THREE.MathUtils.clamp(speed, 0, perf.boost);
    if (!targetSpeed && speed < 0.4) speed = 0;
  }
  track = lighter || landed || fromRest || speed < 3 ? craft.yaw
    : track + wrap(craft.yaw - track) * (1 - Math.exp(-(agile ? 16 : 12) * delta));
  const slide = active && !landed && !empty && !lighter ? input.turn * (agile ? 33 : 23) : 0;
  strafe = THREE.MathUtils.damp(strafe, slide, (agile ? 12 : 9) * responseScale, delta);

  // A quick brake should stop the aircraft without starting a descent.
  brakeTime = back && !landed && !jet ? brakeTime + delta : 0;
  let climb = empty ? (gliding ? 0 : -1) : active ? input.climb : 0;
  if (!lighter && !climb && brakeTime > 0.85 && speed < 3) climb = -1;
  craft.climbInput = climb;
  craft.power = jet ? 1 : forward ? 0.45 : 0;
  const altitude = height - floor;
  if (landed) {
    if (active && !empty && (input.climb > 0 || forward || jet)) {
      craft.mode = "hover";
      vy = lighter ? 18 : 15;
    } else {
      vy = 0;
    }
  }
  if (craft.mode !== "landed") {
    // Under way, the nose follows the view up and down: look up to climb, down to dive.
    // Space and C still move the craft straight up and down, and are all there is at a hover.
    // In space the lighter's nose goes wherever the pilot looks, even at rest, so it can be
    // pointed at the planet and flown home.
    space = lighter ? THREE.MathUtils.smoothstep(height, FLIGHT.spaceFrom, FLIGHT.spaceFull) : 0;
    const look = view.x - (lighter ? THREE.MathUtils.lerp(FLIGHT.levelView, 0, space) : -0.18);
    const steepest = lighter ? THREE.MathUtils.lerp(FLIGHT.noseMax, FLIGHT.spaceNoseMax, space) : (agile ? 0.95 : 0.8);
    const deadZone = lighter ? FLIGHT.noseDeadZone * (1 - space) : 0.105;
    const viewNose = active
      ? THREE.MathUtils.clamp(Math.sign(look) * Math.max(0, Math.abs(look) - deadZone), -steepest, steepest) : nose;
    const aim = climb === 0 && active && speed > 3 && (lighter || !back) ? viewNose : 0;
    // The flight path pitches round at the same pull as a turn.
    const pull = THREE.MathUtils.clamp(WINGS.turnAccel / Math.max(speed, 1), 0.8, 3) * responseScale * delta;
    nose = lighter ? aim : nose + THREE.MathUtils.clamp(aim - nose, -pull, pull);
    craft.spacePitch = active ? viewNose : craft.pitch;
    const climbSpd = lighter ? (jet ? FLIGHT.lighterOrbitalClimbSpeed : FLIGHT.lighterClimbSpeed) : FLIGHT.climbSpeed;
    const sinkSpd = lighter ? FLIGHT.lighterSinkSpeed : FLIGHT.sinkSpeed;
    const targetVy = empty ? -10 : climb > 0 ? (agile ? 34 : climbSpd) * responseScale : climb < 0 ? -(agile ? 27 : sinkSpd)
      : nose !== 0 || gliding ? speed * Math.sin(nose) - (gliding ? sinkRate(speed, agile) : 0)
      : !lighter || space > 0 || (altitude < 6 && speed < 3) ? 0 : -0.6;
    vy = THREE.MathUtils.damp(vy, targetVy, agile ? 9.5 : (lighter ? 2.8 : 8), delta);
    // A little lift while cruising low, so the craft rides over dune crests.
    if (climb === 0 && nose >= 0 && speed > 6 && altitude < 8) vy = Math.max(vy, 1.5);
  }
  const along = speed * Math.cos(nose);
  let step = along * delta;
  let lateral = strafe * delta;
  if (!lighter) {
    step *= Math.cos(track - craft.yaw);
    lateral += along * Math.sin(track - craft.yaw) * delta;
  }

  Object.assign(motion, { speed, strafe, vy, nose, brakeTime, track, space, step, lateral,
    yawRate, agile, lighter, jet, cruiseSpd, gliding });
}

function sinkRate(speed, agile) {
  const lift = THREE.MathUtils.clamp((speed - WINGS.wingSpeed) / 20, 0, 1);
  return (WINGS.sink + WINGS.slowSink * (1 - lift)) * (agile ? 1.5 : 1);
}

// The models have one spread-wing pose. A true glide holds it still with the jets out.
export function modelPose(mode) {
  return mode === "soar" ? { mode: "glide", flapSpeed: 0, jetPower: 0 } : { mode };
}

// Touchdown and attitude use the velocity left after resolving impacts.
export function finishFlight(motion, craft, delta, touching) {
  const { agile, lighter, jet, yawRate, nose, space, gliding } = motion;
  if (craft.mode !== "landed") {
    if (touching && motion.vy <= 0.5 && craft.climbInput <= 0) {
      motion.vy = 0;
      if (Math.hypot(motion.speed, motion.strafe) < 12) {
        craft.mode = "landed";
        motion.strafe = motion.speed = 0;
      } else {
        motion.speed = THREE.MathUtils.damp(motion.speed, 0, 2.2, delta);
      }
    }
    if (craft.mode !== "landed")
      // "glide" is powered cruise on beating wings. "soar" is the true glide and burns nothing.
      craft.mode = jet ? "jet" : gliding ? "soar" : Math.hypot(motion.speed, motion.strafe) < 8 ? "hover" : "glide";
  }
  const { speed, strafe, vy } = motion;
  const flying = craft.mode !== "landed";
  // Bank into the turn as hard as the turn is being pulled.
  // The thopter models take + as right wing down, and a left turn or slide is +.
  // Lean into it: left wing down for a left turn. The lighter model flips the sign itself.
  const lean = lighter ? yawRate * 0.22 : -Math.atan(speed * yawRate / WINGS.gravity) * 0.7 - strafe * 0.014;
  const bank = THREE.MathUtils.clamp(lean + (lighter ? strafe * 0.014 : 0), -1, 1);
  craft.bank = THREE.MathUtils.damp(craft.bank, flying ? bank : 0, agile ? 7 : 5, delta);
  // An ornithopter tips with its climb. The lighter rises level on its belly jets, and otherwise
  // points along its nose; in space that is exactly where the pilot looks.
  const attitude = !flying ? 0
    : lighter ? THREE.MathUtils.lerp(nose, craft.spacePitch, space)
    : THREE.MathUtils.clamp(Math.atan2(vy, Math.max(Math.abs(speed), 24)) * 0.9, -0.55, 0.55) - (jet ? 0.04 : 0);
  craft.pitch = THREE.MathUtils.damp(craft.pitch, attitude, lighter ? 4 : 3, delta);
}
