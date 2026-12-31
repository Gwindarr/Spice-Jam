// Blast damage on this page: craft blowing up, and what blasts do to bots and their shields.
// Online, the server works out players and craft (server.js, raptor-weapons.js) from the same numbers.
import { clearPath } from "./collision.js";
import { startDeath } from "./player/death.js";
import { flight, player, sfx, shieldedDummies } from "./main.js";
import { getAllTrainingDummies } from "./weapons/maula.js";
import { npcs } from "./npcs.js";
import { exposedPlayer } from "./raider.js";
import { mp, state } from "./state.js";
import { hitTarget } from "./targets.js";
import * as THREE from "three";

const kit = globalThis.ThopterKit;

const at = new THREE.Vector3();

// The local player on foot is caught in a blast. A personal shield does not stop it.
export function blastPlayer(amount, kind = "explosion", from = null) {
  if (!(amount > 0) || !exposedPlayer()) return;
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
    const through = bot.shieldActive && kind !== "explosion" ? wearBotShield(bot, kind, amount) : amount;
    if (through) hitTarget(bot, 1, through, { bypassShield: true, deathKind: kind, deathOrigin: position });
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

// A round or rocket meets a bot's raised shield. Returns the damage that gets through.
export function wearBotShield(bot, kind, amount) {
  const wear = kit.shieldWear(kind, bot.shieldCharge ?? 1, amount);
  bot.shieldCharge = wear.charge;
  bot.shieldLastHitAt = state.elapsed;
  bot.shieldHitFlash = 1;
  if (wear.broken) {
    bot.shieldActive = false;
    if (bot.shieldSphere) bot.shieldSphere.visible = false;
    sfx.shieldToggle.play({ volumeMultiplier: 0.8, playbackRate: 0.7 });
  }
  return wear.damage;
}
