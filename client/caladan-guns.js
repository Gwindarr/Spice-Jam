import * as THREE from "three";
import { createGunFactory, createTracers, aimGuns, coolGuns, heatGuns } from "./thopter-guns.js";
import { waveHeight } from "./caladan-sea.js";

const V = THREE.Vector3;
const tune = GameTuning;

export function createCaladanGuns(scene, islands, sfx, mobile) {
  const factory = createGunFactory(false);
  const draw = createTracers(scene);
  const barrels = new Map();
  const darts = [],
    impacts = [];
  const muzzle = new V(),
    other = new V(),
    aim = new V(),
    toward = new V(),
    dir = new V(),
    projected = new V();
  const flash = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
    64
  );
  flash.frustumCulled = false;
  flash.count = 0;
  scene.add(flash);
  const particle = new THREE.Object3D(),
    white = new THREE.Color(0xbfffff),
    gold = new THREE.Color(0xff9922);
  let wait = 0,
    hit = 0;
  const sight = { x: 50, y: 50, heat: 0, jammed: false, quiet: 1, hit: false, tracking: false };

  function fit(model, type) {
    let body = model.body;
    if (type === "boat") {
      const turret = new THREE.Group();
      turret.position.set(0, 3.2, 3.8);
      turret.scale.setScalar(1.4);
      body.add(turret);
      body = turret;
    }
    barrels.set(model, factory.mountGuns(body, type === "dragonfly"));
  }
  function reset() {
    darts.length = impacts.length = 0;
    flash.count = wait = hit = 0;
    Object.assign(sight, { heat: 0, jammed: false, quiet: 1, hit: false, tracking: false });
    draw(darts);
  }

  function fire(dt, camera, model, yaw, pressed, patrol) {
    const mount = barrels.get(model);
    const direction = camera.getWorldDirection(dir);
    aim.copy(camera.position).addScaledVector(direction, tune.raptorGunRange);
    sight.tracking = false;
    // Correct for the chase camera and lead a moving target in the sights.
    // Darts still have to clear the shoreline and actually hit the vessel.
    if (patrol?.target) {
      toward.copy(patrol.target).applyMatrix4(camera.matrixWorldInverse);
      // Keep vertical tolerance for bobbing and the high chase camera.
      // Turning across the wake requires the pilot to track the target.
      const depth = -toward.z;
      if (
        depth > 0 &&
        depth < 185 &&
        Math.abs(toward.x) < depth * (mobile ? 0.115 : 0.055) &&
        Math.abs(toward.y) < depth * (mobile ? 0.21 : 0.145)
      ) {
        patrol.intercept(aim, tune.raptorGunSpeed);
        sight.tracking = true;
      }
    }
    mount.muzzle(0, muzzle).lerp(mount.muzzle(1, other), 0.5);
    aimGuns(dir.subVectors(aim, muzzle).normalize(), yaw);
    mount.turn(dir);
    projected.copy(muzzle).addScaledVector(dir, muzzle.distanceTo(aim)).project(camera);
    sight.x = 50 * (1 + projected.x);
    sight.y = 50 * (1 - projected.y);
    if (pressed && wait <= 0 && !sight.jammed) {
      const position = new V();
      mount.fire(position);
      darts.push({ position, direction: dir.clone(), travelled: 0 });
      wait = 1 / tune.raptorGunRate;
      heatGuns(sight);
      sfx?.raptorGun.play();
      if (sight.jammed) sfx?.maulaReload.play({ playbackRate: 0.7 });
    }
    mount.update(dt);
  }

  function update(dt, camera, model, yaw, pressed, patrol, time, weather) {
    wait = Math.max(0, wait - dt);
    hit = Math.max(0, hit - dt);
    coolGuns(sight, dt);
    if (model) fire(dt, camera, model, yaw, pressed, patrol);
    for (let i = darts.length - 1; i >= 0; i--) {
      const dart = darts[i],
        p = dart.position;
      const distance = Math.min(tune.raptorGunRange - dart.travelled, dt * tune.raptorGunSpeed);
      const steps = Math.ceil(distance / 1.5);
      for (let j = 0; j < steps; j++) {
        p.addScaledVector(dart.direction, distance / steps);
        const rock = islands.ground(p.x, p.z, p.y) >= p.y || (islands.roof(p.x, p.z) <= p.y && p.y < 91);
        const water = p.y < 2.5 && p.y <= waveHeight(p.x, p.z, time, weather);
        const struck = !rock && !water && patrol?.strike(p);
        if (!rock && !water && !struck) continue;
        if (struck) {
          hit = 0.18;
          sfx?.maulaImpact.play({ playbackRate: 1.4 });
        }
        impacts.unshift({ p, age: 0, water: water && !rock });
        if (impacts.length > 8) impacts.pop();
        dart.travelled = tune.raptorGunRange;
        break;
      }
      dart.travelled += distance;
      if (dart.travelled >= tune.raptorGunRange) darts.splice(i, 1);
    }
    sight.hit = hit > 0;
    draw(darts);
    let count = 0;
    for (const burst of impacts) {
      const t = (burst.age += dt) / 0.38;
      if (t > 1) break;
      for (let j = 0; j < 8; j++) {
        particle.position.copy(burst.p);
        particle.position.x += Math.sin(j * 5) * t * 3;
        particle.position.z += Math.cos(j * 5) * t * 3;
        particle.position.y += t * (8 + j * 0.6) - t * t * 9;
        const size = (1 - t) * (burst.water ? 0.55 : 0.32);
        particle.scale.set(size, size * 3, size);
        particle.updateMatrix();
        flash.setMatrixAt(count, particle.matrix);
        flash.setColorAt(count++, burst.water ? white : gold);
      }
    }
    flash.count = count;
    flash.instanceMatrix.needsUpdate = true;
    if (flash.instanceColor) flash.instanceColor.needsUpdate = true;
  }
  return { fit, update, reset, sight };
}
