// Placing the player at a base.
import * as THREE from "three";
import { foldGlider } from "./glider.js";
import { updateCameraRig } from "./camera.js";
import { getPlayerSurfaceType } from "./collision.js";
import { CONFIG } from "./config.js";
import { syncMobileLookFromCamera } from "./input.js";
import { camera, offlineTeam, player, spiceObjective } from "./main.js";
import { applyRespawnMaulaLoadout } from "./maula.js";
import { setSpiceCargoVisual } from "./spice.js";
import { mp, state } from "./state.js";
import { samplePlayerGroundHeight } from "./terrain.js";

// ── End NPC System ──────────────────────────────────────────────────────────

// Single respawn point for ALL deaths — same place as game start
export function respawnAtBase(opts = {}) {
  foldGlider();
  const applyMaulaLoadout = opts.applyMaulaLoadout === true;
  const spawnX = Number.isFinite(opts.spawnX) ? opts.spawnX : CONFIG.playerStart.x;
  const spawnZ = Number.isFinite(opts.spawnZ) ? opts.spawnZ : CONFIG.playerStart.z;
  player.position.x = spawnX;
  player.position.z = spawnZ;
  player.position.y = samplePlayerGroundHeight(
    spawnX, spawnZ
  ) + CONFIG.playerStandHeight;
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = true;
  player.userData.jumpBuffer = 0;
  state.spiceCarry = 0;
  setSpiceCargoVisual(player, false);
  state.playerHealth = CONFIG.playerMaxHealth;
  state.rifleAmmo = CONFIG.rifleCapacity;
  state.launcher = ThopterKit.launcher(mp.team ?? offlineTeam);
  state.rockets = state.launcher.capacity;
  state.nextRocketAt = 0;
  state.nextRifleAt = state.lasgunLockUntil = 0;
  state.lasgunReport = "";
  state.surfaceType = getPlayerSurfaceType(player.position.y, 0);
  player.rotation.x = 0;
  state.pvpDeathPose = 0;
  const starter = spiceObjective.nodes[mp.team === "harkonnen" ? 1 : 0];
  const dx = starter.x - spawnX, dz = starter.z - spawnZ;
  const pitch = Math.atan2(starter.group.position.y - player.position.y - 3, Math.hypot(dx, dz));
  player.rotation.y = Math.atan2(dx, dz);
  camera.rotation.set(THREE.MathUtils.clamp(pitch, -0.25, 0.06), Math.atan2(-dx, -dz), 0, "YXZ");
  syncMobileLookFromCamera();
  updateCameraRig(1);
  if (applyMaulaLoadout) {
    applyRespawnMaulaLoadout();
  }
}

function getRandomInitialSpawnOffset() {
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.sqrt(Math.random()) * 7.5;
  return {
    x: CONFIG.playerStart.x + Math.cos(angle) * dist,
    z: CONFIG.playerStart.z + Math.sin(angle) * dist,
  };
}

export function placePlayerOnGround() {
  const start = getRandomInitialSpawnOffset();
  respawnAtBase({ spawnX: start.x, spawnZ: start.z });
}
