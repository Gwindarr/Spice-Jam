// Climbing for Spice Jam. Two styles, one per team:
//   hands - jump onto a rock face and you latch on. Forward and back climb up and down,
//           left and right shift along the face, jump leaps off. Quiet, limited by grip.
//   belt  - hold jump in the air and a lift belt carries you straight up. Fast, loud,
//           limited by charge.
// This module only decides velocities and energy; the page still owns collision,
// gravity and the player object.

export const CLIMB = {
  wallNormalY: 0.52,    // minimum upward normal for standing on rock
  handSpeed: 7.5,       // units per second up the face
  handDownSpeed: 9,
  handStamina: 14,      // seconds of grip while moving
  hangStamina: 45,      // seconds of grip while hanging still
  handRecover: 4,       // seconds on the ground to refill
  strafeSpeed: 4,       // sideways along the face
  press: 3,             // push into the wall so contact is kept
  wallGrace: 0.12,      // seconds without contact before the face is assumed to have ended
  regrabDelay: 0.4,     // after letting go, before the wall can catch you again
  leapOut: 16,          // fast enough to cross to a neighbouring spire
  leapUp: 19,
  pushTime: 0.2,        // clear the face before forward input can steer back
  leapGlide: 0.9,       // seconds the leap keeps its speed before normal air drag returns
  mantleTime: 0.3,      // short vault over the lip
  mantleUp: 7,
  mantleForward: 7,
  beltSpeed: 13,
  beltCharge: 4.5,      // seconds of lift from full
  beltRecover: 7,
  beltNoise: 0.9,       // worm noise per second while lifting
};

// Damage for hitting the ground at `speed`. The server works it out the same way.
export function fallDamage(speed, onSand = false) {
  if (!(speed > GameTuning.safeFallSpeed)) return 0;
  return Math.min(100, (speed - GameTuning.safeFallSpeed) * GameTuning.fallDamagePerSpeed * (onSand ? GameTuning.fallSandCushion : 1));
}

export function createClimbing() {
  const state = { mode: "none", energy: 1, wallX: 0, wallZ: 0, lostWall: 0, mantle: 0, latched: 0, cooldown: 0, glide: 0 };
  const result = { active: false, steer: false, glide: false, pushing: false, moveX: 0, moveZ: 0, faceYaw: 0, noise: 0, leapt: false, rate: 0 };

  function letGo() {
    state.mode = "none";
    state.cooldown = CLIMB.regrabDelay;
  }

  // input: { style, held, jumpPressed, groundJump, grounded, enabled, normal: {x,y,z}, climb, strafe,
  //          cameraYaw, velocity }
  function step(dt, input) {
    const { style, grounded, enabled, normal, velocity } = input;
    result.active = false;
    result.steer = false;
    result.leapt = false;
    result.noise = 0;
    result.rate = 0;
    state.cooldown = Math.max(0, state.cooldown - dt);
    state.glide = grounded ? 0 : Math.max(0, state.glide - dt);
    result.glide = state.glide > 0;
    result.pushing = state.glide > CLIMB.leapGlide - CLIMB.pushTime;

    // A face steep enough that you cannot stand on it, but not a ceiling.
    const horizontal = Math.hypot(normal.x, normal.z);
    const touching = horizontal > 0.4 && normal.y < CLIMB.wallNormalY && normal.y > -0.6;
    if (touching) {
      state.wallX = normal.x / horizontal;
      state.wallZ = normal.z / horizontal;
      state.lostWall = 0;
    } else {
      state.lostWall += dt;
    }

    if (!enabled) state.mode = "none";

    if (style === "belt") {
      if (enabled && input.held && !grounded && state.energy > 0) {
        state.mode = "belt";
        velocity.y += (CLIMB.beltSpeed - velocity.y) * (1 - Math.exp(-5 * dt));
        state.energy = Math.max(0, state.energy - (dt / CLIMB.beltCharge));
        result.active = true;
        result.noise = CLIMB.beltNoise * dt;
      } else {
        state.mode = "none";
        if (grounded) state.energy = Math.min(1, state.energy + (dt / CLIMB.beltRecover));
      }
      return result;
    }

    // Don't let a stale side contact on a narrow tip swallow the takeoff.
    if (input.groundJump) state.cooldown = CLIMB.pushTime;
    const leaving = velocity.x * state.wallX + velocity.z * state.wallZ > 0.5;
    if (state.mode === "none" && enabled && !grounded && touching && !leaving && state.energy > 0.05 && state.cooldown <= 0) {
      state.mode = "hands";
      state.latched = 0;
      state.glide = 0;
      result.pushing = result.glide = false;
    }

    // Consume a fresh press only if we were already on the wall. The jump
    // that got us here cannot also kick us off, even at low frame rates.
    if (input.jumpPressed && ((state.mode === "hands" && state.latched > 0) || state.mode === "mantle")) {
      let x = -Math.sin(input.cameraYaw);
      let z = -Math.cos(input.cameraYaw);
      if (state.mode === "hands") {
        // Preserve the sideways aim when looking along a face. Only add the
        // outward component needed to clear the rock. A vault is already clear.
        const push = Math.max(0, 0.4 - (x * state.wallX + z * state.wallZ));
        x += push * state.wallX;
        z += push * state.wallZ;
      }
      const speed = CLIMB.leapOut / Math.hypot(x, z);
      velocity.x = x * speed;
      velocity.z = z * speed;
      velocity.y = CLIMB.leapUp;
      state.glide = CLIMB.leapGlide;
      result.leapt = result.glide = result.pushing = true;
      letGo();
      return result;
    }

    if (state.mode === "hands") {
      state.latched += dt;
      const climb = input.lower ? -1 : Math.max(-1, Math.min(1, input.climb || 0));
      if (state.energy <= 0) {
        letGo();
      } else if (grounded && climb <= 0) {
        state.mode = "none"; // climbed back down to the ground
      } else if (state.lostWall > CLIMB.wallGrace) {
        if (climb > 0) {
          // The face ran out above: vault forward over the lip.
          state.mode = "mantle";
          state.mantle = CLIMB.mantleTime;
        } else {
          letGo();
        }
      } else {
        velocity.y = climb > 0 ? climb * CLIMB.handSpeed : climb * CLIMB.handDownSpeed;
        // Sideways along the face, in whichever direction matches the camera's right.
        const rightX = Math.cos(input.cameraYaw);
        const rightZ = -Math.sin(input.cameraYaw);
        let tangentX = -state.wallZ;
        let tangentZ = state.wallX;
        if ((tangentX * rightX) + (tangentZ * rightZ) < 0) {
          tangentX = -tangentX;
          tangentZ = -tangentZ;
        }
        const strafe = Math.max(-1, Math.min(1, input.strafe || 0)) * CLIMB.strafeSpeed;
        const moving = climb !== 0 || strafe !== 0;
        // Lowering under gravity leaves some grip for finding a foothold
        // at the end of a long pitch. Pulling up still costs full effort.
        const effort = input.lower ? 0.75 : 1;
        state.energy = Math.max(0, state.energy - dt * effort / (moving ? CLIMB.handStamina : CLIMB.hangStamina));
        result.moveX = (-state.wallX * CLIMB.press) + (tangentX * strafe);
        result.moveZ = (-state.wallZ * CLIMB.press) + (tangentZ * strafe);
        result.rate = moving ? Math.max(Math.abs(climb), Math.abs(strafe) / CLIMB.strafeSpeed) : 0;
        result.active = true;
        result.steer = true;
      }
    }

    if (state.mode === "mantle") {
      state.mantle -= dt;
      if (state.mantle <= 0 || (grounded && state.mantle < CLIMB.mantleTime - 0.05)) {
        state.mode = "none";
      } else {
        velocity.y = Math.max(velocity.y, CLIMB.mantleUp);
        result.moveX = -state.wallX * CLIMB.mantleForward;
        result.moveZ = -state.wallZ * CLIMB.mantleForward;
        result.active = true;
        result.steer = true;
      }
    }

    if (state.mode === "none" && grounded) {
      state.energy = Math.min(1, state.energy + (dt / CLIMB.handRecover));
    }
    result.faceYaw = Math.atan2(-state.wallX, -state.wallZ);
    return result;
  }

  function reset() {
    state.mode = "none";
    state.energy = 1;
    state.lostWall = 0;
    state.mantle = 0;
    state.latched = 0;
    state.cooldown = 0;
    state.glide = 0;
  }

  return { state, step, reset };
}
