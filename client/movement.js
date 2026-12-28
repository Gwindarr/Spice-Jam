// Walking, jumping, climbing and landing.
import * as THREE from "three";
import { playSurfaceFootstep, updateFootstepAudio } from "./audio.js";
import { resolveCliff } from "./cliff-motion.js";
import { flyGlider, foldGlider } from "./glider.js";
import { updateGlideInput } from "./input.js";
import { fallDamage } from "./climbing.js";
import { getPlayerSurfaceType, resolveDummyCollision, resolveRockCollisions } from "./collision.js";
import { CONFIG, IS_MOBILE, randomRange } from "./config.js";
import { audioState, camera, climbing, controls, mobileInput, offlineTeam, player, terrain } from "./main.js";
import { emitNoiseImpulse, updateNoiseSystem } from "./noise.js";
import { tempForward, tempRight, tempUp } from "./scratch.js";
import { glider, keyState, mp, state, wormRide } from "./state.js";
import { samplePlayerGroundHeight, sampleSlopeFactor } from "./terrain.js";

const tempInput = new THREE.Vector3();
const stepStart = new THREE.Vector3();
const noClimb = { rate: 0, steer: false };
export let climbState = noClimb;

// Harkonnen ride a lift belt; everyone else (and offline play) climbs by hand.
// Offline, ?team=harkonnen tries the belt.
// Weapons are put away by choice (H) and always while both hands are on the rock.
export function isHolstered() {
  return glider.active || Boolean(state.holstered) || climbing.state.mode === "hands" || climbing.state.mode === "mantle";
}

export function getClimbStyle() {
  return (mp.team || offlineTeam) === "harkonnen" ? "belt" : "hands";
}

export function updateMovement(delta) {
  const velocity = player.userData.velocity;
  const shiftActive = keyState.Shift || keyState.ShiftLeft || keyState.ShiftRight;
  const controlActive = keyState.Control || keyState.ControlLeft || keyState.ControlRight;
  const crouchActive = !glider.active && (keyState.KeyC || controlActive);
  const mobileRunActive = IS_MOBILE && mobileInput.magnitude > 0.82;
  const runActive = !glider.active && (shiftActive || mobileRunActive) && !crouchActive;

  const crouchAlpha = 1 - Math.exp(-CONFIG.crouchTransitionSpeed * delta);
  player.userData.crouchAmount = THREE.MathUtils.lerp(
    player.userData.crouchAmount, crouchActive && player.userData.cliff !== "grip" ? 1 : 0, crouchAlpha
  );
  player.scale.y = THREE.MathUtils.lerp(1, CONFIG.crouchScale, player.userData.crouchAmount);

  const wasGrounded = player.userData.grounded;

  // Tick coyote timer down
  if (wasGrounded) {
    player.userData.coyoteTimer = CONFIG.playerCoyoteTime;
  } else {
    player.userData.coyoteTimer = Math.max(0, player.userData.coyoteTimer - delta);
  }

  // Tick jump buffer down
  player.userData.jumpBuffer = Math.max(0, player.userData.jumpBuffer - delta);

  const canJump = player.userData.coyoteTimer > 0;
  if (player.userData.jumpBuffer > 0 && canJump && !crouchActive && !state.paused && controls.isLocked) {
    emitNoiseImpulse(
      state.surfaceType === "rock"
        ? CONFIG.noiseJumpImpulseRock
        : CONFIG.noiseJumpImpulseSand
    );
    velocity.y = CONFIG.playerJumpVelocity;
    player.userData.grounded = false;
    player.userData.coyoteTimer = 0;
    player.userData.jumpBuffer = 0;
  }

  if (state.wormPhase === "devour" || state.wormPhase === "recover" || state.holtzmanDeathTimer > 0 || state.pvpDead) {
    foldGlider();
    if (state.pvpDead) {
      state.pvpDeathPose = Math.min(1, state.pvpDeathPose + (delta / 0.55));
      const fall = state.pvpDeathPose * state.pvpDeathPose;
      player.rotation.x = -Math.min(Math.PI * 0.48, fall * (Math.PI * 0.5));
    }
    velocity.set(0, 0, 0);
    player.userData.grounded = false;
    updateNoiseSystem(delta, { horizSpeed: 0, crouchActive: false, runActive: false });
    return;
  }

  // Climbing: hold jump against rock (by hand) or in the air (lift belt). See climbing.js.
  const style = getClimbStyle();
  updateGlideInput(delta, style === "belt");
  const forward = (keyState.KeyW ? 1 : 0) - (keyState.KeyS ? 1 : 0)
    + (IS_MOBILE && mobileInput.active ? mobileInput.moveY : 0);
  const lowering = style === "hands" && forward > 0 &&
    (crouchActive || (IS_MOBILE && mobileInput.magnitude < 0.82));
  let jumpStepY;
  if (glider.active) {
    climbState = noClimb;
    flyGlider(delta);
  } else if (glider.wormLeap) {
    climbState = noClimb;
    velocity.y -= CONFIG.playerGravity * (velocity.y < 0 ? CONFIG.playerFallGravityMultiplier : 1) * delta;
  } else {
    jumpStepY = moveOnFoot(delta, style, forward, lowering, runActive, crouchActive);
  }
  // Walking and gliding share collision, landing damage and surface audio.
  finishMovement(delta, wasGrounded, lowering && !glider.active, runActive, crouchActive, jumpStepY);
}

function moveOnFoot(delta, style, forward, lowering, runActive, crouchActive) {
  const velocity = player.userData.velocity;
  const climb = climbState = climbing.step(delta, {
    style,
    held: keyState.Space,
    jumpPressed: player.userData.jumpBuffer > 0,
    climb: forward,
    lower: lowering && player.userData.cliff === "grip",
    grounded: player.userData.grounded,
    enabled: controls.isLocked && !state.paused && !wormRide.active,
    normal: player.userData.collisionNormal,
    strafe: (keyState.KeyD ? 1 : 0) - (keyState.KeyA ? 1 : 0) + (IS_MOBILE && mobileInput.active ? mobileInput.moveX : 0),
    cameraYaw: camera.rotation.y,
    velocity,
  });
  if (climb.active) player.userData.grounded = false;
  if (climb.leapt) player.userData.jumpBuffer = 0;
  if (climb.noise > 0) emitNoiseImpulse(climb.noise);

  let stepY;
  if (!player.userData.grounded && !climb.active) {
    // Integrate both parts of a frame crossing the apex. Use the average
    // velocity for travel, keeping the end velocity for impact and damage.
    const g = CONFIG.playerGravity;
    const rise = Math.min(delta, Math.max(0, velocity.y) / g);
    const fall = delta - rise;
    const apex = velocity.y - g * rise;
    stepY = (velocity.y + apex) * rise * 0.5;
    velocity.y = apex - g * CONFIG.playerFallGravityMultiplier * fall;
    stepY += (apex + velocity.y) * fall * 0.5;
  }

  let hasMovementInput = false;
  let targetVelocityX = 0;
  let targetVelocityZ = 0;

  if (controls.isLocked && !state.paused) {
    camera.getWorldDirection(tempForward);
    tempForward.y = 0;
    if (tempForward.lengthSq() < 0.0001) tempForward.set(0, 0, -1);
    tempForward.normalize();
    tempRight.crossVectors(tempForward, tempUp).normalize();
    tempInput.set(0, 0, 0);
    const digitalMovementActive = keyState.KeyW || keyState.KeyA || keyState.KeyS || keyState.KeyD;

    if (keyState.KeyW) tempInput.add(tempForward);
    if (keyState.KeyS) tempInput.sub(tempForward);
    if (keyState.KeyD) tempInput.add(tempRight);
    if (keyState.KeyA) tempInput.sub(tempRight);
    if (IS_MOBILE && mobileInput.active) {
      tempInput.addScaledVector(tempForward, mobileInput.moveY);
      tempInput.addScaledVector(tempRight, mobileInput.moveX);
    }

    if (tempInput.lengthSq() > 0) {
      hasMovementInput = true;
      const analogMagnitude = digitalMovementActive
        ? 1
        : (IS_MOBILE ? THREE.MathUtils.clamp(mobileInput.magnitude, 0, 1) : 1);
      tempInput.normalize();
      const carryMultiplier = state.spiceCarry > 0 ? CONFIG.spiceCarrySpeedMultiplier : 1;
      const stanceMultiplier = (
        crouchActive ? CONFIG.playerCrouchMultiplier : runActive ? CONFIG.playerRunMultiplier : 1
      ) * carryMultiplier * analogMagnitude;
      const slopeFactor = player.userData.grounded
        ? sampleSlopeFactor(player.position.x, player.position.z, player.position.y) : 0;
      const slopeSpeedMult = 1 - slopeFactor * (1 - CONFIG.slopeSpeedMin);
      targetVelocityX = tempInput.x * CONFIG.playerSpeed * stanceMultiplier * slopeSpeedMult;
      targetVelocityZ = tempInput.z * CONFIG.playerSpeed * stanceMultiplier * slopeSpeedMult;

      const targetYaw = state.knifeTimer > 0 ? player.rotation.y : Math.atan2(tempInput.x, tempInput.z);
      const yawDiff = ((targetYaw - player.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      player.rotation.y += yawDiff * (1 - Math.exp(-CONFIG.playerTurnSpeed * delta));
    }
  }

  if (!player.userData.grounded && !climb.steer && !climb.glide) {
    // Release the stick to coast. Steering changes momentum gradually,
    // including when taking off from rest or reversing direction.
    if (!hasMovementInput) {
      const drag = Math.exp(-CONFIG.playerAirDrag * delta);
      velocity.x *= drag;
      velocity.z *= drag;
    } else {
      const dx = targetVelocityX - velocity.x;
      const dz = targetVelocityZ - velocity.z;
      const change = Math.min(1, CONFIG.playerAirAcceleration * delta / Math.max(1e-6, Math.hypot(dx, dz)));
      velocity.x += dx * change;
      velocity.z += dz * change;
    }
    return stepY;
  }

  if (climb.steer) {
    // On the rock face the climb decides sideways motion, and the figure faces the wall.
    targetVelocityX = climb.moveX;
    targetVelocityZ = climb.moveZ;
    const faceDiff = ((climb.faceYaw - player.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    player.rotation.y += faceDiff * (1 - Math.exp(-10 * delta));
  }
  // A leap off the rock keeps its speed; without this, air drag stops it within a body length.
  const horizontalResponse = hasMovementInput ? CONFIG.playerAcceleration : CONFIG.playerDrag;
  const steerResponse = climb.steer ? 14 : (climb.glide ? (hasMovementInput ? 1.5 : 0) : horizontalResponse);
  velocity.x = THREE.MathUtils.damp(velocity.x, targetVelocityX, steerResponse, delta);
  velocity.z = THREE.MathUtils.damp(velocity.z, targetVelocityZ, steerResponse, delta);
  return stepY;
}

function finishMovement(delta, wasGrounded, lowering, runActive, crouchActive, jumpStepY) {
  const climb = climbState;
  const velocity = player.userData.velocity;
  stepStart.copy(player.position);
  player.position.addScaledVector(velocity, delta);
  if (jumpStepY !== undefined) player.position.y = stepStart.y + jumpStepY;

  const halfWorld = (CONFIG.worldSize * 0.5) - 8;
  player.position.x = THREE.MathUtils.clamp(player.position.x, -halfWorld, halfWorld);
  player.position.z = THREE.MathUtils.clamp(player.position.z, -halfWorld, halfWorld);

  // Rock collision cancels downward speed, so note it first for landing noise and fall damage.
  const fallSpeed = Math.max(0, -velocity.y);
  resolveRockCollisions(delta, velocity);
  resolveDummyCollision(velocity);

  const impactSpeed = Math.max(fallSpeed, -velocity.y);
  if (resolveCliff(terrain, player, stepStart, player.userData.grounded, lowering, climbing, climb, delta)) {
    player.userData.grounded = false;
  } else {
    resolveFooting(velocity);
  }
  if ((glider.active || glider.wormLeap) && (player.userData.grounded || player.userData.cliff === "grip" ||
      player.userData.collisionNormal.y > 0.45)) {
    foldGlider();
    velocity.x *= 0.35;
    velocity.z *= 0.35;
  }
  const horizSpeed = Math.hypot(velocity.x, velocity.z);
  state.surfaceType = glider.active || glider.wormLeap ? "air" : getPlayerSurfaceType(player.position.y, velocity.y);
  if (climb.steer) state.surfaceType = "rock"; // hanging on a rock face counts as rock

  if (player.userData.grounded) glider.hold = -1;
  if (!wasGrounded && player.userData.grounded && impactSpeed > 1.0) {
    const landingSurface = state.surfaceType;
    const fallHurt = fallDamage(impactSpeed, landingSurface === "sand");
    if (fallHurt > 0 && state.wormPhase === "idle" && !wormRide.active && state.spawnProtectionTimer <= 0) {
      state.damageFlashTimer = Math.max(state.damageFlashTimer, 0.3);
      if (mp.connected) {
        mp.emit("fallDamage", { speed: impactSpeed }); // the server applies it
      } else {
        state.playerHealth = Math.max(0, state.playerHealth - fallHurt);
        if (state.playerHealth <= 0) {
          // Offline deaths share the short death pause that ends in a respawn at base.
          state.holtzmanDeathTimer = 2.0;
          state.deathByFall = true;
          velocity.set(0, 0, 0);
        }
      }
    }
    const landingImpulse = landingSurface === "rock"
      ? CONFIG.noiseLandImpulseRock
      : CONFIG.noiseLandImpulseSand;
    const landingStrength = THREE.MathUtils.clamp(impactSpeed / CONFIG.playerJumpVelocity, 0, 1);
    emitNoiseImpulse(landingImpulse * landingStrength);
    playSurfaceFootstep(
      landingSurface,
      THREE.MathUtils.lerp(0.72, 1.12, landingStrength),
      landingSurface === "rock"
        ? randomRange(0.78, 0.9)
        : randomRange(0.86, 0.96)
    );
    audioState.footstepTimer = CONFIG.footstepWalkInterval * 0.7;
  }

  updateFootstepAudio(delta, horizSpeed, crouchActive, runActive);
  const slopeFactorNoise = player.userData.grounded
    ? sampleSlopeFactor(player.position.x, player.position.z, player.position.y) : 0;
  updateNoiseSystem(delta, { horizSpeed, crouchActive, runActive, slopeFactor: slopeFactorNoise });
}

function resolveFooting(velocity) {
  const groundHeight = samplePlayerGroundHeight(
    player.position.x,
    player.position.z,
    player.position.y,
    velocity.y
  ) + CONFIG.playerStandHeight;
  if (player.position.y <= groundHeight + CONFIG.playerGroundSnapEpsilon && velocity.y <= 0) {
    player.position.y = groundHeight;
    velocity.y = 0;
    player.userData.grounded = true;
  } else {
    player.userData.grounded = false;
  }

  // Clip pop-out: if the player is buried in terrain (common when running
  // straight into a steep dune face), pop them to the true surface.
  // Uses feetY=Infinity to bypass the per-frame step-up limit that causes
  // the normal ground-snap to miss steep ramps at sprint speed.
  // Cap of 4.5 units prevents snapping to a platform far above the player.
  {
    const trueGroundY = samplePlayerGroundHeight(player.position.x, player.position.z, Infinity, 0) + CONFIG.playerStandHeight;
    const buried = player.position.y < trueGroundY - CONFIG.playerGroundSnapEpsilon;
    const reachable = trueGroundY - player.position.y < 4.5;
    if (buried && reachable) {
      player.position.y = trueGroundY;
      velocity.y = Math.max(0, velocity.y);
      player.userData.grounded = true;
    }
  }
}
