import * as THREE from "three";
import { createDragonflyThopter } from "../assets/dragonfly-thopter.js";
import { createBoat } from "./caladan-boats.js";
import { reflectOvercast } from "./caladan-wet.js";
import { slowAlongside } from "./caladan-trade.js";
import { waveHeight } from "./caladan-sea.js";
import { raids, escapeRoute, chartPoint } from "./caladan-routes.js";
export { raids, escapeRoute };

const V = THREE.Vector3;
const { clamp } = THREE.MathUtils;
const recoveryRange = 55;
const smokeLifetime = 4.8;

function clearPath(from, to, islands, point) {
  const steps = Math.ceil(from.distanceTo(to) / 3);
  for (let i = 1; i < steps; i++) {
    point.lerpVectors(from, to, i / steps);
    if (islands.ground(point.x, point.z, point.y) > point.y) return false;
  }
  return true;
}

// The gunner commits to a predicted point when the warning appears.
// Breaking course or putting a headland between you and the shot defeats it.
export function createCounterfire(spec, islands) {
  const aim = new V(),
    origin = new V(),
    probe = new V(),
    previous = new V(),
    closest = new V();
  const segment = new THREE.Line3();
  const warning = 0.8;
  let remaining = 0,
    travel = 0,
    reload = 0;
  const gun = {
    shell: new V(),
    aim,
    hit: 0,
    get incoming() {
      return remaining > 0;
    },
    get flying() {
      return remaining > 0 && remaining <= travel;
    },
    get windup() {
      return clamp((remaining - travel) / warning, 0, 1);
    },
    update(dt, source, pilot, velocity, screened = false) {
      if (dt <= 0) return false;
      gun.hit = Math.max(0, gun.hit - dt);
      if (remaining <= 0) {
        reload -= dt;
        const range = pilot.distanceTo(source);
        if (screened || reload > 0 || range > 335 || !clearPath(source, pilot, islands, probe)) return false;
        travel = clamp(range / 360, 0.3, 0.88);
        remaining = warning + travel;
        aim.copy(pilot).addScaledVector(velocity, remaining);
        aim.y = Math.max(2, aim.y);
        return false;
      }
      if (remaining > travel) {
        origin.copy(source);
        origin.y += 2.2;
        gun.shell.copy(origin);
      }
      remaining = Math.max(0, remaining - dt);
      if (remaining > travel) return false;
      previous.copy(gun.shell);
      gun.shell.lerpVectors(origin, aim, 1 - remaining / travel);
      segment.set(previous, gun.shell).closestPointToPoint(pilot, true, closest);
      const blocked = !clearPath(previous, gun.shell, islands, probe);
      const hit = !blocked && closest.distanceToSquared(pilot) < 10 ** 2;
      if (hit || blocked || !remaining) {
        remaining = 0;
        reload = spec.reload;
        if (hit) gun.hit = 0.85;
      }
      return hit;
    },
  };
  return gun;
}

export function createIntercept(route, islands, kind = "skiff", boat = false) {
  const spec = raids[kind],
    length = route.getLength();
  // Low-flying raiders follow a slower line when pursued by a boat.
  const cruise = boat && kind === "air" ? 52 : spec.speed;
  const position = route.getPointAt(0),
    point = new V(),
    previous = new V(),
    tangent = new V();
  const ray = new THREE.Line3();
  const run = {
    position,
    velocity: new V(),
    kind,
    spec,
    time: 0,
    progress: 0,
    distance: Infinity,
    result: "",
    hits: 0,
    canRecover: false,
    evade: 0,
    smokeAt: new V(),
    smoke: 0,
    obscured(from) {
      if (this.smoke <= 0) return false;
      ray.set(from, position).closestPointToPoint(this.smokeAt, true, point);
      const radius = Math.min(1, (smokeLifetime - this.smoke) * 2, this.smoke) * 34;
      return this.smokeAt.distanceToSquared(point) < radius * radius;
    },
    get disabled() {
      return this.hits === spec.hits;
    },
    get damage() {
      return this.hits / spec.hits;
    },
    get speed() {
      if (this.disabled) return 0;
      const sprint = kind === "corsair" ? 0 : Math.sin((Math.PI * this.evade) / 2.4) * (kind === "air" ? 15 : 12);
      return cruise * (this.damage >= 0.7 ? 0.82 : 1) + sprint;
    },
    get escapeDistance() {
      return (1 - this.progress) * length;
    },
    strike(p) {
      if (this.result || this.disabled || position.distanceToSquared(p) > spec.radius ** 2) return false;
      this.hits++;
      if (this.hits === Math.ceil(spec.hits / 3)) {
        this.smokeAt.copy(position);
        this.smoke = smokeLifetime;
      }
      if (this.evade <= 0) this.evade = 2.4;
      return true;
    },
    recover() {
      if (!this.canRecover || this.result) return false;
      this.result = "Cargo recovered";
      return true;
    },
    update(dt, pilot, crashed, time = 0, weather = 0) {
      this.smoke = Math.max(0, this.smoke - dt);
      if (this.result) return;
      previous.copy(position);
      if (!this.disabled) {
        this.time += dt;
        this.evade = Math.max(0, this.evade - dt);
        this.progress = Math.min(1, this.progress + (this.speed * dt) / length);
        route.getPointAt(this.progress, position);
        route.getTangentAt(this.progress, tangent);
        const pressure = 1 - THREE.MathUtils.smoothstep(this.distance, 140, 410);
        const dodge = Math.sin(
          this.time * 1.23 +
            0.45 * Math.sin(this.time * 0.83) +
            (this.hits >= Math.ceil(spec.hits / 3) ? (smokeLifetime - this.smoke) * 1.2 : 0)
        );
        const lateral = pressure * spec.weave * dodge;
        position.x -= tangent.z * lateral;
        position.z += tangent.x * lateral;
        if (kind === "air") position.y += pressure * 7 * Math.sin(this.time * 1.87);
        if (dt > 0) this.velocity.subVectors(position, previous).divideScalar(dt);
      } else if (kind === "air") {
        position.y = Math.max(12, islands.ground(position.x, position.z, position.y) + 5, position.y - dt * 12);
      }
      if (kind !== "air") {
        position.y = 2.1 + waveHeight(position.x, position.z, time, weather);
        this.velocity.y = 0;
      }
      this.distance = pilot.distanceTo(position);
      this.canRecover = this.disabled && this.distance <= recoveryRange && clearPath(pilot, position, islands, point);
      if (crashed) this.result = "Patrol lost";
      else if (this.progress >= 1 && !this.disabled) this.result = "Raider escaped";
    },
  };
  return run;
}

export function createPatrol(scene, islands, shell, onHit) {
  const convoy = new THREE.Group();
  const trader = createBoat("freighter");
  const traderPos = new V();
  const tracer = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 1.3, 18),
    new THREE.MeshBasicMaterial({ color: 0xff4921, toneMapped: false })
  );
  convoy.add(tracer);
  const smoke = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x66777c, transparent: true, depthWrite: false }),
    21
  );
  smoke.frustumCulled = false;
  const puff = new THREE.Object3D();
  convoy.add(smoke);
  convoy.add(trader.group);
  scene.add(convoy);
  const fleet = {};
  const hud = document.createElement("div");
  hud.className = "patrol";
  hud.innerHTML = `
    <div class="patrol-status"><div class="patrol-line"><b></b><time></time></div>
      <div class="patrol-bar"><i></i></div><span></span>
      <div class="patrol-threat" hidden></div>
    </div>
    <div class="patrol-target"><i></i><span></span><div class="patrol-fuse"></div></div>`;
  shell.appendChild(hud);
  const title = hud.querySelector("b"),
    clock = hud.querySelector("time"),
    bar = hud.querySelector(".patrol-bar i"),
    detail = hud.querySelector(".patrol-status span"),
    threat = hud.querySelector(".patrol-threat"),
    target = hud.querySelector(".patrol-target"),
    label = target.querySelector("span");
  const tangent = new V(),
    projected = new V();
  let route, run, raider, bestKey, gun;

  function mark(camera) {
    projected.copy(run.position).applyMatrix4(camera.matrixWorldInverse);
    const behind = projected.z >= 0;
    projected.z = -Math.max(0.1, Math.abs(projected.z));
    projected.applyMatrix4(camera.projectionMatrix);
    if (behind) projected.x = Math.sign(projected.x || 1) * Math.max(2, Math.abs(projected.x));
    const x = clamp(projected.x, -0.82, 0.82),
      y = clamp(projected.y, -0.48, 0.55);
    target.classList.toggle("edge", x !== projected.x || y !== projected.y);
    target.style.setProperty("--angle", Math.atan2(y - projected.y, projected.x - x) + "rad");
    target.style.left = 50 * (1 + x) + "%";
    target.style.top = 50 * (1 - y) + "%";
    label.textContent = Math.round(run.distance) + " m";
  }

  return {
    get active() {
      return convoy.visible;
    },
    get kind() {
      return run.kind;
    },
    get progress() {
      return run.progress;
    },
    get maritime() {
      return run.kind !== "air";
    },
    get result() {
      return run.result;
    },
    get boost() {
      return run.distance > 85 && !run.disabled;
    },
    get target() {
      return run.disabled || run.result ? null : run.position;
    },
    get needsAimHelp() {
      return !run.hits && !run.result;
    },
    get canRecover() {
      return run.canRecover && !run.result;
    },
    recover() {
      if (!run.recover()) return false;
      raider.setCargo?.(false);
      return true;
    },
    strike(point) {
      return run.strike(point);
    },
    limitApproach(p, v) {
      slowAlongside(p, v, traderPos, 35);
      if (run.kind !== "air" || run.disabled) slowAlongside(p, v, run.position, run.kind === "corsair" ? 26 : 22);
    },
    intercept(out, muzzle, speed) {
      if (run.distance > 200 || run.obscured(muzzle) || !clearPath(muzzle, run.position, islands, projected))
        return false;
      out.copy(run.position);
      for (let i = 0; i < 3; i++) {
        const seconds = muzzle.distanceTo(out) / speed;
        out.copy(run.position).addScaledVector(run.velocity, seconds);
      }
      return true;
    },
    start(type, kind) {
      bestKey = "caladan.raid.v4." + kind + "." + type;
      route = escapeRoute(kind, type === "boat");
      run = createIntercept(route, islands, kind, type === "boat");
      gun = createCounterfire(run.spec, islands);
      traderPos.copy(chartPoint(run.spec, -61, 135));
      tracer.visible = false;
      smoke.visible = false;
      threat.hidden = true;
      if (raider) raider.group.visible = false;
      if (!fleet[kind]) {
        const model =
          kind === "air"
            ? createDragonflyThopter(THREE, { shadows: false, particles: false, exhaustColor: 0xff9436 })
            : createBoat(kind);
        if (kind === "air") {
          model.group.scale.setScalar(2.15);
          reflectOvercast(model.group);
        }
        fleet[kind] = model;
        convoy.add(model.group);
      }
      raider = fleet[kind];
      raider.setCargo?.(true);
      raider.group.visible = true;
      convoy.visible = true;
      hud.hidden = target.hidden = false;
      hud.classList.remove("finished", "won", "tracking");
    },
    stop() {
      hud.hidden = true;
      convoy.visible = false;
    },
    update(dt, pilot, velocity, camera, crashed, time, weather) {
      if (!convoy.visible) return;
      const done = hud.classList.contains("finished");
      const screened = run.obscured(pilot);
      if (!crashed && !run.disabled && !run.result && gun.update(dt, run.position, pilot, velocity, screened)) {
        crashed = onHit(run.spec.damage, run.spec.name + " cannon fire");
      }
      run.update(dt, pilot, crashed, time, weather);
      smoke.visible = run.smoke > 0;
      if (smoke.visible) {
        const age = smokeLifetime - run.smoke;
        smoke.position.copy(run.smokeAt);
        smoke.material.opacity = Math.min(1, age * 4, run.smoke) * 0.56;
        for (let i = 0; i < smoke.count; i++) {
          const r = Math.min(1, age * 2) * (10 + (i % 6) * 3);
          puff.position.set(r * Math.sin(i * 2.4), age * 1.5 + (i % 4) * 3, r * Math.cos(i * 2.4));
          puff.scale.setScalar((8 + (i % 5) + age) * Math.min(1, age * 3));
          puff.updateMatrix();
          smoke.setMatrixAt(i, puff.matrix);
        }
        smoke.instanceMatrix.needsUpdate = true;
      }
      tracer.visible = gun.flying && !run.result && !run.disabled;
      if (tracer.visible) {
        tracer.position.copy(gun.shell);
        tracer.lookAt(gun.aim);
      }
      raider.group.visible = !run.result || run.disabled;
      if (run.velocity.lengthSq() > 1) tangent.copy(run.velocity).normalize();
      else route.getTangentAt(run.progress, tangent);
      const yaw = Math.atan2(tangent.x, tangent.z);
      if (run.kind === "air") {
        raider.group.position.copy(run.position);
        raider.group.rotation.y = yaw;
        raider.update(dt, {
          mode: run.disabled ? "hover" : "glide",
          pitch: Math.asin(tangent.y),
          jetPower: run.disabled ? 0 : 0.74,
        });
      } else if (raider.group.visible) raider.update(dt, time, weather, run.position, yaw, run.speed, run.damage);
      trader.update(dt, time, weather, traderPos, run.spec.yaw + 2.55, 0);
      if (done) return;
      camera.updateMatrixWorld();
      mark(camera);
      hud.classList.toggle("tracking", run.disabled);
      threat.hidden = !!run.result || run.disabled || (!gun.incoming && !gun.hit);
      target.classList.toggle("incoming", gun.incoming && !run.disabled);
      if (gun.incoming) target.style.setProperty("--windup", gun.windup);
      if (!threat.hidden)
        threat.textContent = gun.hit ? "Cannon hit · −" + run.spec.damage + " HP" : "Incoming fire · Turn now";
      bar.style.transform = "scaleX(" + (1 - run.damage) + ")";
      title.textContent = run.disabled ? "Engines disabled" : screened ? "Smoke screen" : run.spec.name;
      clock.textContent = run.disabled ? "STOPPED" : run.time.toFixed(1) + " s";
      const left = run.spec.hits - run.hits;
      detail.textContent = run.disabled
        ? run.canRecover
          ? "Recover the cargo"
          : "Close to " + recoveryRange + " m to recover cargo"
        : left +
          (left === 1 ? " hit" : " hits") +
          " left · Escape in " +
          (run.escapeDistance / 1000).toFixed(2) +
          " km";
      if (!run.result) return;
      const won = run.result === "Cargo recovered";
      let record = false;
      if (won) {
        try {
          const best = Number(localStorage.getItem(bestKey));
          record = !best || run.time < best;
          if (record) localStorage.setItem(bestKey, String(run.time));
        } catch {
          /* Personal bests are optional. */
        }
      }
      hud.classList.add("finished");
      hud.classList.toggle("won", won);
      title.textContent = run.result;
      clock.textContent = run.time.toFixed(2) + " s";
      detail.textContent = won
        ? run.spec.region + " open · Launch, repair and refuel here" + (record ? " · New best time" : "")
        : "Cargo lost";
      target.hidden = true;
    },
  };
}
