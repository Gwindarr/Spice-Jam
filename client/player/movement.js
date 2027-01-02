// Walking, jumping, climbing and landing.
import { climbOut, floatPlayer } from "./swimming.js";
import { fitCloak, updateCloak } from "./sand-cloak.js";
import { stepRoll } from "./roll.js";
import { caladan, caladanStep, inCaladanWater, onCaladan } from "../world/planets.js";
import * as THREE from "three";
import { playSurfaceFootstep, updateFootstepAudio } from "../audio/bank.js";
import { resolveCliff } from "./cliff-motion.js";
import { insideFloor } from "../world/arrakis/sietch-site.js";
import { flyGlider, foldGlider } from "./glider.js";
import { updateGlideInput } from "./input.js";
import { fallDamage } from "./climbing.js";
import {
  carryOnRaptor, getPlayerSurfaceType, resolveDummyCollision, resolveRaptorCollisions, resolveRockCollisions, updateRaptorSupport,
} from "../world/collision.js";
import { startDeath } from "./death.js";
import { CONFIG, IS_MOBILE, randomRange } from "../config.js";
import { updateCrouch } from "./player-model.js";
import { emitNoiseImpulse, updateNoiseSystem } from "../worms/noise.js";
import { carryOnSand } from "../worms/sand-funnel.js";
import { tempForward, tempRight, tempUp } from "../scratch.js";
import { glider, keyState, mp, state, wormRide } from "../state.js";
import { sampleGroundHeight, createSandPatch, footstepSurface, samplePlayerGroundHeight, sampleSlopeFactor } from "../world/arrakis/terrain.js";

let audioState, camera, climbing, controls, flight, harvester, mobileInput, getOfflineTeam, player, sietchDoors, spaceSystem, terrain;
export function configureMovement(dependencies) {
  ({ audioState, camera, climbing, controls, flight, harvester, mobileInput, getOfflineTeam, player, sietchDoors, spaceSystem, terrain } = dependencies);
}

const tempInput = new THREE.Vector3();
const stepStart = new THREE.Vector3();
const noClimb = { rate: 0, steer: false };
export let climbState = noClimb;

// Harkonnen ride a lift belt; everyone else (and offline play) climbs by hand.
// Offline, ?team=harkonnen tries the belt.
// Weapons are put away by choice (H) and always while both hands are on the rock.
export function isHolstered() {
  return glider.active || player.userData.sailing || player.userData.swimming || !!player.userData.shore || !!player.userData.cloakUntil || !!player.userData.rollPhase || Boolean(state.holstered) || climbing.state.mode === "hands" || climbing.state.mode === "mantle"
    || Boolean(spaceSystem?.isGuildPeaceActive?.());
}

export function getClimbStyle() {
  return (mp.team || getOfflineTeam()) === "harkonnen" ? "belt" : "hands";
}

export function updateMovement(delta) {
  const velocity = player.userData.velocity;
  const shiftActive = keyState.Shift || keyState.ShiftLeft || keyState.ShiftRight;
  const canAct = controls.isLocked && !state.paused &&
    player.userData.grounded && !glider.active && !glider.wormLeap && !wormRide.active &&
    !flight.piloting && !state.pvpDead && state.playerHealth > 0 && state.holtzmanDeathTimer <= 0 &&
    state.wormPhase !== "devour" && state.wormPhase !== "recover" && !state.lasgunFiring &&
    !state.knifeTimer && climbing.state.mode === "none" && player.userData.cliff !== "grip" &&
    !inCaladanWater(player.position.x, player.position.z, player.position.y);
  const rolling = stepRoll(player, delta, canAct, keyState, shiftActive);
  const hiding = updateCloak(player.userData, keyState, canAct && !rolling &&
    getClimbStyle() === "hands" && state.surfaceType === "sand" && !state.shieldActive &&
    !state.harvestNode && !onCaladan(player.position.x, player.position.z), player.position);
  fitCloak(player, sampleGroundHeight, createSandPatch);
  const controlActive = keyState.Control || keyState.ControlLeft || keyState.ControlRight;
  const stayLow = hiding || keyState.KeyC || controlActive;
  const crouchActive = !glider.active && (rolling || stayLow);
  const mobileRunActive = IS_MOBILE && mobileInput.magnitude > 0.82;
  const runActive = !glider.active && (shiftActive || mobileRunActive) && !crouchActive;

  const wasGrounded = player.userData.grounded;
  updateCrouch(player, Boolean(crouchActive && wasGrounded && climbing.state.mode === "none" && player.userData.cliff !== "grip"), delta, stayLow);

  // Tick coyote timer down
  if (wasGrounded) {
    player.userData.coyoteTimer = CONFIG.playerCoyoteTime;
  } else {
    player.userData.coyoteTimer = Math.max(0, player.userData.coyoteTimer - delta);
  }

  // Tick jump buffer down
  player.userData.jumpBuffer = Math.max(0, player.userData.jumpBuffer - delta);

  const onWall = climbing.state.mode === "hands" || climbing.state.mode === "mantle";
  const groundJump = !onWall && player.userData.coyoteTimer > 0 && player.userData.jumpBuffer > 0
    && !crouchActive && !state.paused && controls.isLocked;
  if (groundJump) {
    // Clearance to the sand includes the entire parked craft. A held
    // jump off the hull stays a jump. A second tap can open the wing.
    if (player.userData.raptorContact) glider.hold = -1;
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
    velocity.set(0, 0, 0);
    player.userData.raptorSupport = null;
    player.userData.grounded = false;
    updateNoiseSystem(delta, { horizSpeed: 0, crouchActive: false, runActive: false });
    return;
  }

  if (caladan.world?.active && !glider.active && !rolling &&
      caladan.world.transport.step(delta, player, camera, keyState, IS_MOBILE ? mobileInput : null,
        controls.isLocked && !state.paused, state.flightInteractQueued)) {
    state.flightInteractQueued = false;
    state.surfaceType = "water";
    climbState = noClimb;
    return;
  }
  if (climbOut(player, camera, keyState.Space && controls.isLocked && !state.paused, delta)) {
    climbState = { rate: 1, steer: true };
    state.surfaceType = "rock";
    return;
  }
  if (rolling) {
    climbState = noClimb;
    player.userData.jumpBuffer = 0;
    finishMovement(delta, wasGrounded, false, false, true);
    return;
  }

  // Climbing: hold jump against rock (by hand) or in the air (lift belt). See climbing.js.
  const style = getClimbStyle();
  if (!player.userData.swimming) updateGlideInput(delta, style === "belt");
  const forward = (keyState.KeyW ? 1 : 0) - (keyState.KeyS ? 1 : 0)
    + (IS_MOBILE && mobileInput.active ? mobileInput.moveY : 0);
  const lowering = style === "hands" && forward > 0 &&
    (crouchActive || (IS_MOBILE && mobileInput.magnitude < 0.82));
  if (glider.active) {
    climbState = noClimb;
    flyGlider(delta);
  } else if (glider.wormLeap) {
    climbState = noClimb;
    velocity.y -= CONFIG.playerGravity * (velocity.y < 0 ? CONFIG.playerFallGravityMultiplier : 1) * delta;
  } else {
    moveOnFoot(delta, style, forward, lowering, runActive, crouchActive, groundJump);
  }
  // Walking and gliding share collision, landing damage and surface audio.
  finishMovement(delta, wasGrounded, lowering && !glider.active, runActive, crouchActive);
}

function moveOnFoot(delta, style, forward, lowering, runActive, crouchActive, groundJump) {
  const velocity = player.userData.velocity;
  const swimming = player.userData.swimming;
  const climb = climbState = swimming ? noClimb : climbing.step(delta, {
    style,
    held: keyState.Space,
    groundJump,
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
  if (climb.active || climb.leapt) player.userData.grounded = false;
  if (climb.steer || climb.leapt) {
    player.userData.jumpBuffer = 0;
    player.userData.coyoteTimer = 0;
  }
  if (climb.leapt) emitNoiseImpulse(CONFIG.noiseJumpImpulseRock);
  if (climb.noise > 0) emitNoiseImpulse(climb.noise);

  if (!swimming && !player.userData.grounded && !climb.active) {
    // Asymmetric gravity — heavier on the way down for snappier falls
    const gravMult = velocity.y < 0 ? CONFIG.playerFallGravityMultiplier : 1;
    velocity.y -= CONFIG.playerGravity * gravMult * delta;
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
      // Swimming is slow going.
      const pace = swimming ? 0.35 : 1;
      targetVelocityX = tempInput.x * CONFIG.playerSpeed * stanceMultiplier * slopeSpeedMult * pace;
      targetVelocityZ = tempInput.z * CONFIG.playerSpeed * stanceMultiplier * slopeSpeedMult * pace;

      // Avoid snapping from the shot back to the strafe direction between rounds.
      const burst = state.equippedWeapon === "rifle" && !isHolstered() && performance.now() < state.nextRifleAt;
      const targetYaw = state.knifeTimer > 0 || burst || climb.steer ? player.rotation.y : Math.atan2(tempInput.x, tempInput.z);
      const yawDiff = ((targetYaw - player.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      player.rotation.y += yawDiff * (1 - Math.exp(-CONFIG.playerTurnSpeed * delta));
    }
  }

  const horizontalResponse = hasMovementInput
    ? CONFIG.playerAcceleration * (player.userData.grounded ? 1 : CONFIG.playerAirControl)
    : player.userData.grounded ? CONFIG.playerDrag : CONFIG.playerAirDrag;

  // Give simultaneous direction + jump a takeoff step even on a foothold
  // too short for a run-up. Preserve a faster running start.
  const stepSpeed = CONFIG.playerSpeed * 0.6;
  if (groundJump && state.surfaceType === "rock" && hasMovementInput && Math.hypot(velocity.x, velocity.z) < stepSpeed) {
    const launchSpeed = Math.min(stepSpeed, Math.hypot(targetVelocityX, targetVelocityZ));
    velocity.x = tempInput.x * launchSpeed;
    velocity.z = tempInput.z * launchSpeed;
  }

  // Keep takeoff speed available through turns. A standing jump gets enough
  // lateral control to reach a nearby ledge without accelerating to a sprint.
  if (groundJump) player.userData.airSpeed = Math.max(CONFIG.playerSpeed * .85, Math.hypot(velocity.x, velocity.z));
  // Grabbing a wall spends the jump. Carry the speed of the vault itself
  // across the lip, even when the climb began with a fast running jump.
  else if (climb.steer || player.userData.grounded) player.userData.airSpeed = 0;
  if (!swimming && !player.userData.grounded && hasMovementInput) {
    const currentSpeed = Math.hypot(velocity.x, velocity.z);
    const targetMag = Math.hypot(targetVelocityX, targetVelocityZ);
    // At a hull, let the hands catch before driving under an overhang.
    const facingHull = player.userData.raptorContact && tempInput.dot(player.userData.collisionNormal) < -.5;
    const speedCap = facingHull ? stepSpeed : Math.max(currentSpeed, player.userData.airSpeed || 4);
    if (targetMag > speedCap && targetMag > 0.0001) {
      const scale = speedCap / targetMag;
      targetVelocityX *= scale;
      targetVelocityZ *= scale;
    }
  }

  if (climb.steer) {
    // On the rock face the climb decides sideways motion, and the figure faces the wall.
    targetVelocityX = climb.moveX;
    targetVelocityZ = climb.moveZ;
    const faceDiff = ((climb.faceYaw - player.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    player.rotation.y += faceDiff * (1 - Math.exp(-10 * delta));
  }
  // A leap off the rock keeps its speed; without this, air drag stops it within a body length.
  const leapResponse = hasMovementInput && !climb.pushing ? 1.5 : 0;
  const steerResponse = climb.steer ? 14 : (climb.glide ? leapResponse : horizontalResponse);
  velocity.x = THREE.MathUtils.damp(velocity.x, targetVelocityX, steerResponse, delta);
  velocity.z = THREE.MathUtils.damp(velocity.z, targetVelocityZ, steerResponse, delta);
}

function finishMovement(delta, wasGrounded, lowering, runActive, crouchActive) {
  const climb = climbState;
  const velocity = player.userData.velocity;
  carryOnRaptor(harvester.hullsWith(flight.solids), delta);
  stepStart.copy(player.position);
  player.position.addScaledVector(velocity, delta);
  carryOnSand(delta); // before rock, hull and ground collision

  const overseas = onCaladan(stepStart.x, stepStart.z);
  if (overseas) {
    caladanStep(stepStart, player.position, velocity);
  } else {
    const halfWorld = GameWorld.CONFIG.walkLimit;
    player.position.x = THREE.MathUtils.clamp(player.position.x, -halfWorld, halfWorld);
    player.position.z = THREE.MathUtils.clamp(player.position.z, -halfWorld, halfWorld);
  }

  // Rock collision cancels downward speed, so note it first for landing noise and fall damage.
  const incomingY = velocity.y;
  const rockY = resolveRockCollisions(delta, velocity, true);
  resolveDummyCollision(velocity);
  sietchDoors.block(stepStart, player.position, velocity);
  const hull = resolveRaptorCollisions(harvester.hullsWith(flight.solids), stepStart, velocity, delta);
  const supportY = Math.max(rockY, hull.y);
  const onHull = hull.craft && hull.y === supportY;
  const impactSpeed = onHull ? Math.max(0, hull.craft.hullVy - incomingY) : Math.max(0, -incomingY, -velocity.y);
  player.userData.swimming = overseas && supportY < player.position.y && floatPlayer(player, delta);
  if (player.userData.swimming) {
    if (glider.active || glider.wormLeap) foldGlider();
    glider.hold = -1;
    climbing.reset();
  } else if (!overseas && resolveCliff(terrain, player, stepStart, player.userData.grounded, lowering, climbing, climb, delta)) {
    player.userData.grounded = false;
  } else {
    resolveFooting(velocity);
  }
  // The centre ray may have snapped to a lower surface between two tips.
  const supported = supportY >= player.position.y && (velocity.y <= 0 || onHull);
  if (supported) {
    player.position.y = supportY;
    velocity.y = 0;
    player.userData.grounded = true;
  }
  if (updateRaptorSupport(supported && onHull ? hull.craft : null)) climbing.state.glide = 0.6;
  if (player.userData.raptorContact) glider.hold = -1;
  if ((glider.active || glider.wormLeap) && (player.userData.grounded || player.userData.cliff === "grip" ||
      player.userData.collisionNormal.y > 0.45)) {
    foldGlider();
    velocity.x *= 0.35;
    velocity.z *= 0.35;
  }
  const horizSpeed = Math.hypot(velocity.x, velocity.z);
  state.surfaceType = glider.active || glider.wormLeap ? "air" : getPlayerSurfaceType(player.position.y, velocity.y);
  if (climb.steer || supported) state.surfaceType = "rock";
  if (player.userData.swimming) state.surfaceType = "water";

  if (!wasGrounded && player.userData.grounded && impactSpeed > 1.0 && state.surfaceType !== "water") {
    const landingSurface = state.surfaceType;
    const fallHurt = player.userData.wormDrop ? 0 : fallDamage(impactSpeed, landingSurface === "sand");
    player.userData.wormDrop = false;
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
          startDeath(player, "fall", { velocity });
          velocity.set(0, 0, 0);
        }
      }
    }
    const landingImpulse = landingSurface === "rock"
      ? CONFIG.noiseLandImpulseRock
      : CONFIG.noiseLandImpulseSand;
    const landingStrength = THREE.MathUtils.clamp(impactSpeed / CONFIG.playerJumpVelocity, 0, 1);
    emitNoiseImpulse(landingImpulse * landingStrength);
    const sound = footstepSurface(player.position, landingSurface);
    playSurfaceFootstep(
      sound,
      THREE.MathUtils.lerp(0.72, 1.12, landingStrength),
      sound === "rock"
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
    // Inside the sietch the rock overhead is not ground: keep the feet's own level there.
    const site = terrain.overlook?.site;
    const indoors = site && Number.isFinite(insideFloor(site, player.position.x, player.position.z));
    const trueGroundY = samplePlayerGroundHeight(player.position.x, player.position.z,
      indoors ? player.position.y : Infinity, 0) + CONFIG.playerStandHeight;
    const buried = player.position.y < trueGroundY - CONFIG.playerGroundSnapEpsilon;
    const reachable = trueGroundY - player.position.y < 4.5;
    if (buried && reachable) {
      player.position.y = trueGroundY;
      velocity.y = Math.max(0, velocity.y);
      player.userData.grounded = true;
    }
  }
}
