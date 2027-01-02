// Blast damage on this page: craft blowing up, and what blasts do to bots and their shields.
// Online, the server works out players and craft (server.js, raptor-weapons.js) from the same numbers.
import { clearPath } from "./world/collision.js";
import { startDeath } from "./player/death.js";
import { getAllTrainingDummies } from "./weapons/training-dummies.js";
import { npcs } from "./missions/npcs.js";
import { exposedPlayer } from "./missions/raider.js";
import { isShieldOperational } from "./shield.js";
import { mp, state } from "./state.js";
import { hitTarget } from "./targets.js";
import * as THREE from "three";

let flight, player, sfx, shieldedDummies;
export function configureBlast(dependencies) {
  ({ flight, player, sfx, shieldedDummies } = dependencies);
}

const kit = globalThis.ThopterKit;

const at = new THREE.Vector3();

// Personal fields stop weapon splash, including your own. Wrecks are environmental damage.
export function blastPlayer(amount, kind = "explosion", from = null) {
  if (!(amount > 0) || !exposedPlayer()) return;
  if (kind !== "explosion" && isShieldOperational()) {
    state.shieldFlash = 1;
    return;
  }
  state.playerHealth = Math.max(0, state.playerHealth - amount);
  state.damageFlashTimer = state.directHitNoticeTimer = 0.24;
  sfx.hitSoft.play({ volumeMultiplier: 0.88 });
  if (!state.playerHealth) {
    state.deathByBlast = true;
    state.holtzmanDeathTimer = 2;
    startDeath(player, kind, { from, velocity: player.userData.velocity });
    player.userData.velocity.set(0, 0, 0);
  }
}

// Training enemies live on this page only, so it works out what a blast does to them, online too.
function blastBots(position, kind, share) {
  for (const bot of [...getAllTrainingDummies(), ...shieldedDummies, ...npcs]) {
    if (!bot || bot.dead) continue;
    bot.targetPivot.getWorldPosition(at);
    const amount = share(at.distanceTo(position));
    if (!amount || (kind !== "explosion" && !clearPath(position, at))) continue;
    hitTarget(bot, 1, amount, { bypassShield: kind === "explosion", deathKind: kind, deathOrigin: position });
  }
}

// Online, the server resolves a rocket or mine against players and craft but knows nothing of the bots.
export function onlineBlast(position, kind) {
  const { radius, foot } = kit.projectiles[kind];
  if (mp.connected && radius) blastBots(position, kind, distance => Math.round(foot * Math.max(0, 1 - distance / radius)));
}

// A craft has blown up at position.
export function wreckBlast(position, craft, cause) {
  if (!kit.wreckBlasts(cause)) return;
  blastBots(position, "explosion", distance => kit.wreckBlast(distance).foot);
  if (mp.connected) return;
  blastPlayer(kit.wreckBlast(player.position.distanceTo(position)).foot, "explosion", position);
  for (const other of flight.combatants) {
    if (other === craft || other.down) continue;
    const hull = kit.wreckBlast(other.model.group.position.distanceTo(position)).hull;
    if (hull) flight.strike(other, "explosion", hull);
  }
}
