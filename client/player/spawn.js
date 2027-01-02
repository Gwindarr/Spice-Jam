// Placing the player at a base.
import * as THREE from "three";
import { foldGlider } from "./glider.js";
import { updateCameraRig } from "./camera.js";
import { getPlayerSurfaceType } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { endDeath } from "./death.js";
import { syncMobileLookFromCamera } from "./input.js";
import { applyRespawnMaulaLoadout } from "../weapons/maula.js";
import { setSpiceCargoVisual } from "../missions/spice.js";
import { mp, state } from "../state.js";
import { samplePlayerGroundHeight, updateTerrainTiles } from "../world/arrakis/terrain.js";

let camera, getOfflineTeam, operation, player, spiceObjective;
export function configureSpawn(dependencies) {
  ({ camera, getOfflineTeam, operation, player, spiceObjective } = dependencies);
}

// Use the server's position online or choose a home position locally.
export function respawnAtBase(opts = {}) {
  foldGlider();
  endDeath(player);
  if (state.wormCrushed) {
    state.wormCrushed = state.pvpDead = false;
    state.pvpDeathTimer = 0;
  }
  state.lostWithCraft = false;
  const applyMaulaLoadout = opts.applyMaulaLoadout === true;
  const team = mp.team ?? getOfflineTeam();
  const home = operation?.start() ?? (opts.wormDeathSite && GameWorld.wormRespawnPoint(team, opts.wormDeathSite))
    ?? GameWorld.CONFIG.bases[team] ?? CONFIG.playerStart;
  const spawnX = Number.isFinite(opts.spawnX) ? opts.spawnX : home.x;
  const spawnZ = Number.isFinite(opts.spawnZ) ? opts.spawnZ : home.z;
  player.position.x = spawnX;
  player.position.z = spawnZ;
  player.position.y = samplePlayerGroundHeight(
    spawnX, spawnZ, opts.spawnY
  ) + CONFIG.playerStandHeight;
  player.userData.velocity.set(0, 0, 0);
  Object.assign(player.userData, { grounded: true, swimming: false, shore: null, sailing: false, boatId: null });
  player.userData.jumpBuffer = 0;
  state.spiceCarry = 0;
  setSpiceCargoVisual(player, false);
  state.playerHealth = CONFIG.playerMaxHealth;
  state.killedByRaider = null;
  state.deathByBlast = false;
  state.rifleAmmo = CONFIG.rifleCapacity;
  state.launcher = ThopterKit.launcher(team);
  state.rockets = state.launcher.capacity;
  state.nextRocketAt = 0;
  state.nextRifleAt = state.lasgunLockUntil = 0;
  state.lasgunReport = "";
  state.surfaceType = getPlayerSurfaceType(player.position.y, 0);
  player.rotation.x = 0;
  const starter = spiceObjective.nodes[team === "harkonnen" ? 1 : 0];
  const dx = starter.x - spawnX, dz = starter.z - spawnZ;
  const pitch = Math.atan2(starter.group.position.y - player.position.y - 3, Math.hypot(dx, dz));
  player.rotation.y = Math.atan2(dx, dz);
  camera.rotation.set(THREE.MathUtils.clamp(pitch, -0.25, 0.06), Math.atan2(-dx, -dz), 0, "YXZ");
  if (operation) {
    player.rotation.y = home.yaw + Math.PI;
    camera.rotation.set(-.11, home.yaw, 0, "YXZ");
    updateTerrainTiles(spawnX, spawnZ, Infinity);
  }
  syncMobileLookFromCamera();
  updateCameraRig(1);
  if (applyMaulaLoadout) {
    applyRespawnMaulaLoadout();
  }
}

function getRandomInitialSpawnOffset() {
  const base = GameWorld.CONFIG.bases[getOfflineTeam()] ?? CONFIG.playerStart;
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.sqrt(Math.random()) * 7.5;
  return {
    x: base.x + Math.cos(angle) * dist,
    z: base.z + Math.sin(angle) * dist,
  };
}

export function placePlayerOnGround() {
  if (operation) return respawnAtBase();
  const start = getRandomInitialSpawnOffset();
  respawnAtBase({ spawnX: start.x, spawnZ: start.z });
}
