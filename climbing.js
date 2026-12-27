// Climbing for Spice Jam. Two styles, one per team:
//   hands - grip a rock face and haul yourself up. Quiet, slower, limited by grip.
//   belt  - a lift belt that carries you straight up through open air. Fast, loud,
//           limited by charge.
// Both use the same input: hold jump. This module only decides velocities and energy;
// the page still owns collision, gravity and the player object.

export const CLIMB = {
  handSpeed: 7.5,       // units per second up the face
  handStamina: 14,      // seconds of grip from full
  handRecover: 4,       // seconds on the ground to refill
  strafeSpeed: 4,       // sideways along the face
  press: 3,             // push into the wall so contact is kept
  wallGrace: 0.12,      // seconds without contact before the top is assumed
  mantleTime: 0.3,      // short vault over the lip
  mantleUp: 7,
  mantleForward: 7,
  jumpGrace: 0.18,      // time to tap jump again after releasing a grip
  pushSpeed: 11,
  pushTime: 0.24,       // clear the face before steering back into it
  beltSpeed: 13,
  beltCharge: 4.5,      // seconds of lift from full
  beltRecover: 7,
  beltNoise: 0.9,       // worm noise per second while lifting
};

export function createClimbing() {
  const state = { mode: "none", energy: 1, wallX: 0, wallZ: 0, lostWall: 0, mantle: 0, jumpGrace: 0, pushTime: 0 };
  const result = { active: false, steer: false, moveX: 0, moveZ: 0, faceYaw: 0, noise: 0, jumped: false };

  // A fresh press while hanging kicks away from the face. Once over the lip
  // the same press takes the vault forward, without pulling back to the wall.
  function jump(velocity) {
    const direction = state.mode === "mantle" ? -1 : 1;
    velocity.x = direction * state.wallX * CLIMB.pushSpeed;
    velocity.z = direction * state.wallZ * CLIMB.pushSpeed;
    state.pushTime = CLIMB.pushTime;
    state.jumpGrace = 0;
    state.mantle = 0;
    state.mode = "none";
    result.jumped = true;
  }

  function step(dt, input) {
    const { style, held, grounded, enabled, normal, velocity } = input;
    result.active = false;
    result.steer = false;
    result.noise = 0;
    result.jumped = false;

    if (!enabled || grounded || style !== "hands") {
      state.jumpGrace = 0;
      state.pushTime = 0;
    }
    if (!enabled || input.groundJump) state.mode = "none";
    if (enabled && style === "hands" && !input.groundJump && !grounded && input.jumpPressed &&
        (state.jumpGrace > 0 || state.mode === "mantle")) {
      jump(velocity);
    }
    state.jumpGrace = Math.max(0, state.jumpGrace - dt);
    if (state.pushTime > 0) {
      state.pushTime = Math.max(0, state.pushTime - dt);
      return result;
    }

    // A face steep enough that you cannot stand on it, but not a ceiling.
    const horizontal = Math.hypot(normal.x, normal.z);
    const touching = horizontal > 0.4 && normal.y < 0.52 && normal.y > -0.6;
    if (touching) {
      state.wallX = normal.x / horizontal;
      state.wallZ = normal.z / horizontal;
      state.lostWall = 0;
    } else {
      state.lostWall += dt;
    }

    if (style === "belt") {
      if (enabled && held && !grounded && state.energy > 0) {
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

    // Holding jump through takeoff must not replace a faster ascent with a grip.
    if (state.mode === "none" && enabled && held && touching && velocity.y <= CLIMB.handSpeed && state.energy > 0.05) {
      state.mode = "hands";
    }

    if (state.mode === "hands") {
      if (!held || state.energy <= 0) {
        state.mode = "none";
      } else if (state.lostWall > CLIMB.wallGrace) {
        // The face ran out: vault forward over the lip.
        state.mode = "mantle";
        state.mantle = CLIMB.mantleTime;
      } else {
        state.jumpGrace = CLIMB.jumpGrace;
        velocity.y = CLIMB.handSpeed;
        state.energy = Math.max(0, state.energy - (dt / CLIMB.handStamina));
        // Sideways along the face, in whichever direction matches the camera's right.
        const rightX = Math.cos(input.cameraYaw);
        const rightZ = -Math.sin(input.cameraYaw);
        let tangentX = -state.wallZ;
        let tangentZ = state.wallX;
        if ((tangentX * rightX) + (tangentZ * rightZ) < 0) {
          tangentX = -tangentX;
          tangentZ = -tangentZ;
        }
        const strafe = (input.strafe || 0) * CLIMB.strafeSpeed;
        result.moveX = (-state.wallX * CLIMB.press) + (tangentX * strafe);
        result.moveZ = (-state.wallZ * CLIMB.press) + (tangentZ * strafe);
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
    state.jumpGrace = 0;
    state.pushTime = 0;
  }

  return { state, step, reset };
}
