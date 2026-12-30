// Solo harvest escort. Choose positions on the actual dunes and cliffs of
// this seed. Only exposed fighters enter the shared combat target list.
import * as THREE from "three";
import { advanceArms, solveFigure } from "./arms.js";
import { clearPath } from "./collision.js";
import { applyGliderPose } from "./glider-model.js";
import { createNpc, npcs } from "./npcs.js";
import { animateStride, applyHolster, updateCrouch } from "./player-model.js";
import { advanceToPost, createRaiderCombat, exposedPlayer } from "./raider.js";
import { createSquad } from "./squad.js";
import { resetDamageableTargetState } from "./targets.js";
import { createSandWake, getSurfaceType, sampleGroundHeight, smoothstep } from "./terrain.js";

const ground = (x, z) => new THREE.Vector3(x, sampleGroundHeight(x, z), z);
const span = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function firingPost(target, side, north) {
  // Seek a clear line for a crouched launcher. The level sand of the cut
  // itself is the fallback if a high dune screens the outer approaches.
  for (const radius of [85, 67, 49, 30]) {
    for (const angle of [.84, .53, 1.16]) {
      const p = ground(target.x + side * radius * Math.sin(angle),
        target.z + (north ? -1 : 1) * radius * Math.cos(angle));
      if (getSurfaceType(p.x, p.z) === "rock") continue;
      const sight = p.clone();
      sight.y += 1.7;
      if (clearPath(sight, target)) return p;
    }
  }
  return ground(target.x + side * 20, target.z + (north ? -19 : 19));
}

// Walk up the near face of the Shield Wall. Take the first rock lip high
// enough for a glide, provided the whole descent clears intervening spurs.
function cliff(post, side) {
  for (const slope of [.68, .98, .38]) {
    for (let dz = 120; dz < 670; dz += 6) {
      const lip = ground(post.x + side * slope * dz, post.z - dz);
      const distance = span(lip, post);
      if (lip.y - post.y < distance * .28 || getSurfaceType(lip.x, lip.z) !== "rock") continue;
      const launch = lip.clone();
      launch.y += 1;
      const landing = post.clone();
      landing.y += 1;
      if (clearPath(launch, landing)) return lip;
    }
  }
}

// Leave the muzzle flash behind. Stay on the same flank and choose a
// nearby stretch of sand with another clear shot at the crawler.
function changePost(f, target) {
  const p = f.npc.root.position;
  const dx = target.x - p.x, dz = target.z - p.z;
  const distance = Math.hypot(dx, dz);
  const step = (12 + Math.random() * 6) * f.side / distance;
  for (const offset of [step, -step, step * .6, -step * .6]) {
    const next = ground(p.x - dz * offset, p.z + dx * offset);
    if (getSurfaceType(next.x, next.z) !== "sand" || Math.abs(next.y - p.y) > 9) continue;
    if ((next.x - target.x) * f.side < 12 || (next.z - target.z) * (p.z - target.z) < 0) continue;
    const eye = next.clone();
    eye.y += 1.7;
    if (!clearPath(eye, target) || !clearPath(eye, p.clone().setY(p.y + 1.7))) continue;
    f.post.copy(next);
    f.mode = "advancing";
    return;
  }
}

function sandStart(post, target) {
  const outward = post.clone().sub(target).setY(0).normalize();
  const from = post.clone();
  for (let d = 3; d <= 45; d += 3) {
    const x = post.x + outward.x * d, z = post.z + outward.z * d;
    if (getSurfaceType(x, z) !== "sand") break;
    from.set(x, sampleGroundHeight(x, z), z);
  }
  return from;
}

// A brief reflected flash at the raised sight. As a depth-tested sprite it
// disappears behind terrain and the harvester just like the launcher.
function sightTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(.12, "#fffac9");
  glow.addColorStop(.35, "#ff8120a0");
  glow.addColorStop(1, "#ff470000");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

export function createAmbush({ crawler, player, ordnance, dustFX }) {
  const target = crawler.model.group.position;
  const fighters = [], pool = [];
  const squad = createSquad(fighters);
  const muzzle = new THREE.Vector3(), direction = new THREE.Vector3();
  let age, nextAim, shooter, withdrawing, glintMap;

  function makeFighter(post) {
    const npc = createNpc(post.x, post.z, { fremen: true });
    npc.root.name = "Fremen ambusher";
    applyHolster(npc.root, true, "launcher", "lance");
    const glint = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glintMap ??= sightTexture(), depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glint.visible = false;
    npc.root.add(glint);
    return { npc, glint };
  }

  function expose(f) {
    f.npc.root.visible = true;
    npcs.push(f.npc);
  }

  function detach(f) {
    const i = npcs.indexOf(f.npc);
    if (i >= 0) npcs.splice(i, 1);
    f.npc.root.visible = f.glint.visible = false;
    if (f.wake) f.wake.visible = false;
    f.mode = "gone";
  }

  function reset() {
    squad.clear();
    for (const f of fighters) {
      if (f.shot) ordnance.impact({id: f.shot, expired: true});
      resetDamageableTargetState(f.npc);
      applyGliderPose(f.npc.root, { enabled: false, active: false }, 1);
      detach(f);
    }
    fighters.length = 0;
    shooter = null;
    withdrawing = false;
    age = 0;
    nextAim = 11;
  }

  function deploy(side, north, delay) {
    const post = firingPost(target, side, north);
    const lip = north && cliff(post, side);
    const from = lip || sandStart(post, target);
    const f = pool[fighters.length] ??= makeFighter(post);
    fighters.push(f);
    Object.assign(f, {
      side, post, from, delay, mode: lip ? "ridge" : "sand",
      travel: lip ? span(from, post) / 32 : 10,
      wing: {enabled: !!lip, active: false, age: 0, pitch: 0, bank: 0, spread: 0},
      ammo: ThopterKit.projectiles.lance.capacity, shot: null, lastFire: -Infinity,
      dustAt: 0, wakeAt: 0, fallen: 0, retreat: 0,
    });
    const { npc } = f;
    npc.alertUntil = 0;
    f.fight = createRaiderCombat(f, ordnance, squad.report);
    npc.root.position.copy(from);
    npc.spawnPos.copy(from);
    npc.root.rotation.set(0, Math.atan2(post.x - from.x, post.z - from.z), 0);
    npc.root.visible = false;
    npc.onKill = () => {
      f.glint.visible = false;
      if (shooter === f) shooter = null;
      f.wing.active = false;
      applyGliderPose(npc.root, f.wing, 1);
    };
    if (lip) expose(f);
    else f.wake ??= createSandWake(post);
  }

  function start() {
    reset();
    deploy(1, false, 0);
    deploy(-1, false, 5);
    deploy(-1, true, 3);
    deploy(1, true, 9);
  }

  function sand(p, burst) {
    for (let i = 0; i < (burst ? 18 : 3); i++) {
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a), z = Math.sin(a), force = burst ? 5 : 1.3;
      dustFX.emit(p.x + x, p.y + .25, p.z + z, x * force, .6 + Math.random() * force, z * force,
        {size: burst ? 2 : 1.8, grow: burst ? 8 : 5, life: burst ? 1.6 : 1.4,
          alpha: burst ? .45 : .35, drag: 1.9, gravity: .3});
    }
  }

  function approach(f, dt) {
    const root = f.npc.root, p = root.position;
    const time = age - f.delay;
    const t = THREE.MathUtils.clamp(time / f.travel, 0, 1);
    if (f.mode === "sand") {
      // Alternating surges and pauses leave a broken wake, without a
      // silhouette, health bar or missile lock until the fighter surfaces.
      const u = t - Math.sin(t * 8 * Math.PI) / (8 * Math.PI);
      p.lerpVectors(f.from, f.post, u);
      p.y = sampleGroundHeight(p.x, p.z);
      const movement = .5 - .5 * Math.cos(t * 8 * Math.PI);
      if (time > 0 && age >= f.wakeAt) {
        f.wake.move(p, root.rotation.y, movement);
        f.wakeAt = age + .04;
      }
      if (time > 0 && age >= f.dustAt && movement > .2) {
        sand(p, false);
        f.dustAt = age + .09;
      }
      if (t < 1 && p.distanceToSquared(player.position) > 16 ** 2) return;
      f.wake.visible = false;
      f.emerged = age;
      f.mode = "emerging";
      expose(f);
      sand(p, true);
    }
    if (f.mode === "emerging") {
      const rise = smoothstep((age - f.emerged) / .65);
      p.y = sampleGroundHeight(p.x, p.z) - (1 - rise) * 3.2;
      if (rise === 1) f.mode = "advancing";
    }
    // A low pass or a nearby player can flush a fighter out early. Finish
    // the approach on foot so a dune cannot block the squad's next shot.
    if (f.mode === "advancing" && advanceToPost(f, dt)) f.mode = "ready";
    if (f.mode === "ridge" && time >= 0) f.mode = "gliding";
    if (f.mode === "gliding") {
      const wing = f.wing;
      wing.active = t < 1;
      wing.age = time;
      wing.spread = smoothstep(time / .45);
      wing.bank = .19 * f.side * Math.sin(t * 2 * Math.PI);
      wing.pitch = -.27 + .42 * smoothstep((t - .82) / .18);
      p.lerpVectors(f.from, f.post, t);
      p.y += Math.min(1, time * 3) * (1 - t) * 3 + 9 * Math.sin(Math.PI * t);
      p.y = Math.max(p.y, sampleGroundHeight(p.x, p.z));
      if (t === 1) {
        f.mode = "ready";
        sand(p, true);
      }
    }
    if (f.mode === "ready" || f.mode === "emerging") {
      root.rotation.y = Math.atan2(target.x - p.x, target.z - p.z);
    }
    if (!f.retreat) f.npc.spawnPos.copy(p);
  }

  function pose(f, dt) {
    const { npc, wing } = f, root = npc.root;
    const raised = f === shooter;
    const holstered = f.mode === "ridge" || wing.active;
    updateCrouch(root, !wing.active && !raised, dt);
    animateStride(root, f.mode === "advancing" ? 6 : 0, !wing.active, dt);
    npc.headDot.position.y = 4.1 - root.userData.crouchAmount * 1.2;
    applyGliderPose(root, wing, dt);
    applyHolster(root, holstered, "launcher", "lance");
    advanceArms(root, { weapon: "launcher", holstered, raised, swing: 1, reload: 0,
      recoil: Math.max(0, 1 - (age - f.lastFire) * 4), aim: holstered ? null : target }, dt);
    solveFigure(root, wing);
    f.glint.visible = raised;
    if (!raised) return;
    root.userData.launcherRoot.userData.muzzle.getWorldPosition(muzzle);
    f.glint.position.copy(muzzle);
    root.worldToLocal(f.glint.position);
    const size = THREE.MathUtils.clamp(player.position.distanceTo(muzzle) * .048, 1.1, 7);
    f.glint.scale.setScalar(size * (1 + .23 * Math.sin(age * 13)));
    if (age < f.fireAt) return;
    if (clearPath(muzzle, target)) {
      direction.subVectors(target, muzzle).normalize();
      f.shot = ordnance.fireRaider(npc, muzzle, direction, "lance");
      f.ammo--;
      f.lastFire = age;
      nextAim = age + 7.5;
    }
    f.glint.visible = false;
    shooter = null;
    changePost(f, target);
  }

  function update(dt) {
    if (!fighters.length) return;
    age += dt;
    if (!exposedPlayer() || crawler.down) squad.clear();
    if (crawler.down) shooter = null;
    for (const f of fighters) {
      if (f.mode === "gone") continue;
      if (f.npc.dead) {
        // Let normal weapon deaths play. A shot-down glider falls to the
        // ground instead of hanging at its last altitude or respawning.
        f.fallen += dt;
        if (f.mode === "gliding" && f.npc.deathKind === "fall") {
          const p = f.npc.spawnPos;
          p.y = Math.max(sampleGroundHeight(p.x, p.z), p.y - 32 * f.fallen * dt);
        }
        if (f.fallen > 4) detach(f);
        continue;
      }
      if (f.mode === "ready" || f.mode === "advancing" || f.mode === "engaged") {
        if (!withdrawing && f.fight(dt)) {
          f.mode = "engaged";
          f.glint.visible = false;
          if (shooter === f) shooter = null;
          continue;
        }
        if (f.mode === "engaged") f.mode = withdrawing ? "ready" : "advancing";
      }
      approach(f, dt);
      if (f.mode === "sand") continue;
      if (withdrawing && f.mode === "ready") {
        if (!f.retreat) sand(f.npc.root.position, true);
        f.retreat += dt;
        f.npc.root.position.y = f.npc.spawnPos.y - 5 * smoothstep(f.retreat);
        if (f.retreat >= 1) detach(f);
        continue;
      }
      pose(f, dt);
    }

    // One exposed launcher at a time. Killing the shooter interrupts the
    // wind-up. Each survivor carries the same four rounds as a Fremen player.
    if (withdrawing || crawler.down) return;
    squad.update(dt, shooter);
    if (shooter || age < nextAim) return;
    for (const f of fighters) {
      if (f.mode !== "ready" || f.npc.dead || !f.ammo || f.flank) continue;
      if (!shooter || f.lastFire < shooter.lastFire) shooter = f;
    }
    if (shooter) shooter.fireAt = age + 2.5;
  }

  function withdraw() {
    withdrawing = true;
    squad.clear();
    if (shooter) shooter.glint.visible = false;
    shooter = null;
    for (const f of fighters) if (f.mode === "sand") detach(f);
  }

  return { start, reset, update, withdraw, fighters,
    get cleared() { return fighters.every(f => f.npc.dead); },
    get warning() {
      if (shooter) return "Launcher aiming " + (shooter.side > 0 ? "east" : "west") + " of crawler";
      if (fighters.some(f => f.flank?.running && !f.npc.dead)) return "Fremen moving to flank";
      if (fighters.some(f => !f.npc.dead && f.wing.active)) return "Gliders off the north cliffs";
      if (fighters.some(f => f.mode === "sand")) return "Watch the sand south of the crawler";
      if (fighters.some(f => f.mode === "engaged" && !f.npc.dead)) return "Raiders engaging";
      return "Eliminate the Fremen launchers";
    },
  };
}
