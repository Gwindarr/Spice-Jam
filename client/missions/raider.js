// On-foot combat for the Fremen in the solo escort. Awareness still comes
// from the same sight, hearing and hit checks that decide backstabs.
import * as THREE from "three";
import { advanceArms, solveFigure } from "../player/arms.js";
import { clearPath } from "../world/collision.js";
import { CONFIG } from "../config.js";
import { startDeath } from "../player/death.js";
import { applyGliderPose } from "../player/glider-model.js";
import { triggerKnifeImpact } from "../weapons/knife.js";
import { npcClearView, npcFacingPlayer, npcSpotsPlayer } from "./npcs.js";
import { animateStride, applyHolster, bodyCenter, updateCrouch } from "../player/player-model.js";
import { isShieldOperational } from "../weapons/shield.js";
import { mp, state } from "../state.js";
import { sampleGroundHeight, shortestAngleDelta } from "../world/arrakis/terrain.js";

let flight, player, sfx;

export function configureRaiders(dependencies) {
  ({ flight, player, sfx } = dependencies);
}

export function exposedPlayer() {
  return !mp.connected && !flight.piloting && !state.pvpDead && state.playerHealth > 0
    && state.spawnProtectionTimer <= 0 && state.holtzmanDeathTimer <= 0
    && state.wormPhase !== "devour" && state.wormPhase !== "recover";
}

export function raiderHit(kind, amount, from = null) {
  if (!exposedPlayer()) return;
  if (isShieldOperational()) {
    state.shieldFlash = 1;
    sfx.shieldToggle.play({volumeMultiplier: .72, playbackRate: 1.32});
    if (kind !== "knife") return;
    amount = CONFIG.shieldedKnifeDamage();
    if (!amount) return 0;
  }
  state.playerHealth = Math.max(0, state.playerHealth - amount);
  state.damageFlashTimer = state.directHitNoticeTimer = .24;
  sfx.hitSoft.play({volumeMultiplier: .88});
  if (!state.playerHealth) {
    state.killedByRaider = kind;
    state.holtzmanDeathTimer = 2;
    startDeath(player, kind, { from, velocity: player.userData.velocity });
    player.userData.velocity.set(0, 0, 0);
  }
  return amount;
}

const start = new THREE.Vector3(), end = new THREE.Vector3();

// Keep feet on the dune, slide around obstacles, and stay within supporting
// distance of the assigned firing position. The crawler itself is cover.
function move(f, dx, dz, step) {
  const p = f.npc.root.position;
  const length = Math.hypot(dx, dz);
  if (!length || !step) return 0;
  const scale = step / length;
  start.copy(p).y += 1.6;
  for (const turn of [0, f.side, -f.side]) {
    const x = p.x + (dx - turn * dz) * scale * (turn ? Math.SQRT1_2 : 1);
    const z = p.z + (dz + turn * dx) * scale * (turn ? Math.SQRT1_2 : 1);
    const y = sampleGroundHeight(x, z);
    end.set(x, y + 1.6, z);
    if (Math.abs(y - p.y) > step * .95 + .08 || !clearPath(start, end) || flight.hitTest(start, end, .7)) continue;
    const anchor = f.flank?.point ?? f.post;
    if (!f.flank?.running && Math.hypot(x - anchor.x, z - anchor.z) > 40
      && end.distanceToSquared(anchor) > start.distanceToSquared(anchor)) continue;
    p.set(x, y, z);
    return step;
  }
  return 0;
}

export function advanceToPost(f, dt) {
  const p = f.npc.root.position, dx = f.post.x - p.x, dz = f.post.z - p.z;
  const d = Math.hypot(dx, dz);
  if (d < .15) return true;
  f.npc.root.rotation.y = Math.atan2(dx, dz);
  return !move(f, dx, dz, Math.min(d, dt * 6));
}

const BLADE_WINDUP = .18;

export function createRaiderCombat(f, ordnance, report) {
  const { npc } = f, root = npc.root, p = root.position;
  const last = new THREE.Vector3(), aim = new THREE.Vector3(), muzzle = new THREE.Vector3();
  const dir = new THREE.Vector3(), dodge = new THREE.Vector3();
  let memory = 0, evade = 0, evadeCooldown = 0, strafe = f.side, changeSide = 0;
  let swingId = 0;
  let weapon, cooldown = 0, windup = 0, swing = 1, recoil = 0, rounds = CONFIG.rifleCapacity;

  npc.onAlert = cause => {
    if (f.mode !== "ready" && f.mode !== "advancing" && f.mode !== "engaged" && f.mode !== "emerging") return;
    // Break away immediately on a hit, even from a passing aircraft. Damage
    // over time cannot keep a fighter permanently dodging or interrupting.
    if (cause === "hit" && evadeCooldown <= 0) {
      evade = .43;
      evadeCooldown = 1.6;
      strafe *= -1;
      changeSide = 1;
      dodge.set(Math.cos(root.rotation.y) * strafe, 0, -Math.sin(root.rotation.y) * strafe);
      windup = 0;
    }
    if (!exposedPlayer() || p.distanceToSquared(player.position) > 72 ** 2) return;
    if (cause === "hit" && !npcClearView(npc)) return;
    last.copy(player.position);
    memory = 4;
    if (cause === "hit" || cause === "sight") report(f, last);
  };

  function pose(dt, moved, raised) {
    updateCrouch(root, false, dt);
    animateStride(root, moved / Math.max(.001, dt), true, dt);
    npc.headDot.position.y = 4.1;
    applyGliderPose(root, f.wing, dt);
    applyHolster(root, false, weapon, "lance");
    root.userData.stowed.launcher.visible = weapon !== "launcher";
    // A raider telegraphs the strike for longer than the player. Center its
    // blade arc at the end of that windup without changing when damage lands.
    const contact = BLADE_WINDUP / CONFIG.knifeCooldown;
    const phase = swing < contact ? .2 * swing / contact : .2 + .8 * (swing - contact) / (1 - contact);
    advanceArms(root, {weapon, holstered: false, raised, swing: phase, swingId, recoil, reload: 0, aim: raised ? aim : null}, dt);
    solveFigure(root);
    npc.spawnPos.copy(p);
  }

  // Swing wide of the spotter's line of fire, then close from the side.
  // A blocked run has a deadline. A direct hit takes priority over the run.
  function flankStep(route, dt) {
    route.remaining -= dt;
    if (route.remaining <= 0 || evade > 0 || (memory && p.distanceToSquared(last) < 14 ** 2)) {
      route.running = false;
      return 0;
    }
    const dx = route.point.x + route.offset.x - p.x;
    const dz = route.point.z + route.offset.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 2 || route.stuck > .8) {
      if (route.wide) {
        route.wide = false;
        route.offset.multiplyScalar(.5);
        route.stuck = 0;
      } else {
        route.running = false;
        // Search the reported position. Only personal sight permits a shot.
        if (!memory) {
          last.copy(route.point);
          memory = 4;
        }
      }
      return 0;
    }
    const turn = shortestAngleDelta(Math.atan2(dx, dz), root.rotation.y);
    root.rotation.y += THREE.MathUtils.clamp(turn, -8 * dt, 8 * dt);
    const step = move(f, dx, dz, Math.min(d, 14 * dt));
    route.stuck = step ? 0 : route.stuck + dt;
    return step;
  }

  // Returns control to the escort after a short search at the last contact.
  // No live tracking behind a ridge, even while the backstab alert persists.
  return function fight(dt) {
    evadeCooldown -= dt;
    cooldown -= dt;
    recoil = Math.max(0, recoil - dt * 5);
    swing = Math.min(1, swing + dt / CONFIG.knifeCooldown);
    if (!exposedPlayer()) memory = 0;
    if (f.flank?.running) {
      const step = flankStep(f.flank, dt);
      if (f.flank.running) {
        memory = Math.max(0, memory - dt);
        npc.alertUntil = state.elapsed + CONFIG.npcAlertSeconds;
        weapon = "rifle";
        cooldown = Math.max(cooldown, .25);
        pose(dt, step, false);
        return true;
      }
    }
    if (memory <= 0 && evade <= 0) {
      weapon = null;
      windup = 0;
      return false;
    }
    const visible = memory > 0 && p.distanceToSquared(player.position) < 72 ** 2
      && npcFacingPlayer(npc) > -.15 && npcSpotsPlayer(npc);
    if (visible) {
      last.copy(player.position);
      memory = 4;
      npc.alertUntil = state.elapsed + CONFIG.npcAlertSeconds;
      report(f, last);
    } else memory = Math.max(0, memory - dt);
    const dx = last.x - p.x, dz = last.z - p.z;
    const distance = Math.hypot(dx, dz);
    const near = distance < (weapon === "knife" ? 12 : 8);
    const blade = near || !rounds || (visible && isShieldOperational() && distance < 26);
    const next = !memory ? "launcher" : blade ? "knife" : "rifle";
    if (weapon !== next) {
      weapon = next;
      windup = 0;
      cooldown = Math.max(cooldown, blade ? .23 : .52);
      if (weapon === "knife") sfx.knifeDraw.play({volumeMultiplier: .66});
    }
    // Commit to the direction of a swing or the last part of a rifle aim.
    // A defender can sidestep during that interval.
    if (windup <= 0 && memory > 0) {
      const turn = shortestAngleDelta(Math.atan2(dx, dz), root.rotation.y);
      root.rotation.y += THREE.MathUtils.clamp(turn, -10 * dt, 10 * dt);
      aim.copy(last).y += 2.4;
    }
    changeSide -= dt;
    if (changeSide <= 0) {
      strafe *= -1;
      changeSide = 1.1 + Math.random() * .7;
    }
    const sin = Math.sin(root.rotation.y), cos = Math.cos(root.rotation.y);
    let moved = 0;
    if (evade > 0) {
      // Step across the incoming strike, out of the follow-up knife arc.
      moved = move(f, dodge.x, dodge.z, 14 * Math.min(evade, dt));
      evade -= dt;
    } else if (!visible) {
      if (distance > 2) moved = move(f, dx, dz, 7 * dt);
    } else if (windup <= 0 && swing >= .7) {
      const forward = blade ? (distance > 4 ? 11 : distance < 2.3 ? -6 : 0)
        : distance < 15 ? -5 : distance > 30 ? 5 : 0;
      const lateral = strafe * (blade ? 3.5 : 5);
      moved = move(f, sin * forward + cos * lateral, cos * forward - sin * lateral, Math.hypot(forward, lateral) * dt);
    }
    const aligned = visible && npcFacingPlayer(npc) > .78;
    const reach = distance <= CONFIG.knifeRange && Math.abs(p.y - last.y) < 3.6;
    if (!visible) windup = 0;
    if (aligned && cooldown <= 0 && evade <= 0 && windup <= 0 && (!blade || reach)) {
      bodyCenter(player, aim);
      windup = blade ? BLADE_WINDUP : .32;
      if (blade) {
        swing = 0;
        swingId++;
        sfx.knifeSwing.play({volumeMultiplier: .79});
      }
    }
    const raised = weapon === "rifle" && visible && (windup > 0 || cooldown < .5 || recoil > 0);
    pose(dt, moved, raised);
    const attacking = windup > 0;
    windup = Math.max(0, windup - dt);
    if (attacking && !windup) {
      if (blade) {
        cooldown = 1.05;
        if (aligned && reach && npcClearView(npc)) {
          const shielded = isShieldOperational();
          const damage = raiderHit("knife", CONFIG.knifeDamage, p);
          triggerKnifeImpact(bodyCenter(player, aim), dir.set(sin, 0, cos), { shielded, blocked: shielded && !damage, body: true });
        }
      } else {
        cooldown = 1.25;
        root.userData.rifleRoot.userData.muzzle.getWorldPosition(muzzle);
        if (aligned && clearPath(muzzle, aim) && !flight.hitTest(muzzle, aim)) {
          dir.subVectors(aim, muzzle).normalize();
          f.shot = ordnance.fireRaider(npc, muzzle, dir, "rifle");
          rounds--;
          recoil = 1;
        }
      }
    }
    return true;
  };
}
