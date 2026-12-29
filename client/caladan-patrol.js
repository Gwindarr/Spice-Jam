import * as THREE from "three";
import { createDragonflyThopter } from "../assets/dragonfly-thopter.js";
import { createBoat } from "./caladan-boats.js";
import { waveHeight } from "./caladan-sea.js";

const V = THREE.Vector3;
const { clamp } = THREE.MathUtils;
const recoveryRange = 55;
export const raids = {
  skiff: { name: "Pirate skiff", speed: 36, hits: 6, radius: 6 },
  corsair: { name: "Armoured corsair", speed: 25, hits: 14, radius: 8 },
  air: { name: "Air raider", speed: 48, hits: 8, radius: 6 },
};
function airRoute() {
  // Through the Needle, east behind the falls, out around the headland
  // and south across the shipping channel to the edge of the archipelago.
  return new THREE.CatmullRomCurve3(
    [
      [0, 47, 56],
      [0, 41, -35],
      [0, 40, -106],
      [22, 47, -168],
      [87, 64, -196],
      [122, 76, -280],
      [180, 85, -367],
      [325, 64, -390],
      [365, 60, -303],
      [387, 50, -151],
      [363, 48, -21],
      [252, 58, 70],
      [206, 45, 154],
      [173, 51, 247],
      [220, 69, 345],
      [374, 51, 403],
      [553, 67, 400],
      [710, 102, 408],
    ].map((a) => new V(...a))
  );
}

export function escapeRoute(kind = "skiff") {
  if (kind === "air") return airRoute();
  // The skiff cuts east through the shallows. The heavier corsair
  // follows the deep northern shipping lane through the outer islands.
  const channel =
    kind === "corsair"
      ? [
          [38, -279],
          [16, -382],
          [-58, -499],
          [-31, -668],
          [62, -858],
          [124, -1120],
          [48, -1300],
          [-182, -1412],
          [-370, -1590],
          [-560, -1600],
        ]
      : [
          [0, 62],
          [0, -45],
          [0, -130],
          [24, -209],
          [88, -244],
          [153, -292],
          [178, -359],
          [276, -393],
          [343, -351],
          [364, -273],
          [365, -180],
          [313, -101],
          [318, -12],
          [291, 60],
          [234, 94],
          [164, 129],
          [120, 151],
          [87, 205],
          [105, 277],
          [191, 348],
          [314, 402],
          [520, 389],
          [721, 375],
        ];
  return new THREE.CatmullRomCurve3(channel.map(([x, z]) => new V(x, 2, z)));
}

function clearPath(from, to, islands, point) {
  const steps = Math.ceil(from.distanceTo(to) / 3);
  for (let i = 1; i < steps; i++) {
    point.lerpVectors(from, to, i / steps);
    if (islands.ground(point.x, point.z, point.y) > point.y) return false;
  }
  return true;
}

export function createIntercept(route, islands, kind = "skiff") {
  const spec = raids[kind],
    length = route.getLength(),
    duration = length / spec.speed;
  const position = new V(),
    point = new V();
  const run = {
    position,
    duration,
    kind,
    spec,
    time: 0,
    progress: 0,
    distance: Infinity,
    result: "",
    hits: 0,
    canRecover: false,
    descent: 0,
    get disabled() {
      return this.hits === spec.hits;
    },
    get damage() {
      return this.hits / spec.hits;
    },
    get speed() {
      return this.disabled ? 0 : spec.speed * (this.damage >= 0.5 ? 0.68 : 1);
    },
    strike(p) {
      if (this.result || this.disabled || position.distanceToSquared(p) > spec.radius ** 2) return false;
      this.hits++;
      return true;
    },
    recover() {
      if (!this.canRecover || this.result) return false;
      this.result = "Cargo recovered";
      return true;
    },
    update(dt, pilot, crashed, time = 0, weather = 0) {
      if (this.result) return;
      if (!this.disabled) {
        this.time = Math.min(duration, this.time + dt);
        this.progress = Math.min(1, this.progress + (this.speed * dt) / length);
      }
      route.getPointAt(this.progress, position);
      if (kind !== "air") position.y = 2.1 + waveHeight(position.x, position.z, time, weather);
      else if (this.disabled) {
        this.descent += dt * 12;
        position.y = Math.max(12, islands.ground(position.x, position.z, position.y) + 5, position.y - this.descent);
      }
      this.distance = pilot.distanceTo(position);
      this.canRecover = this.disabled && this.distance <= recoveryRange && clearPath(pilot, position, islands, point);
      if (crashed) this.result = "Patrol lost";
      else if (!this.disabled && (this.time >= duration || this.progress >= 1)) this.result = "Raider escaped";
    },
  };
  route.getPointAt(0, position);
  return run;
}

export function createPatrol(scene, islands, shell) {
  const convoy = new THREE.Group();
  const trader = createBoat("freighter");
  const traderPos = new V(-46, 0, 129);
  convoy.add(trader.group);
  scene.add(convoy);
  const fleet = {};
  const hud = document.createElement("div");
  hud.className = "patrol";
  hud.innerHTML = `
    <div class="patrol-status"><div class="patrol-line"><b></b><time></time></div>
      <div class="patrol-bar"><i></i></div><span></span>
    </div>
    <div class="patrol-target"><i></i><span></span></div>`;
  shell.appendChild(hud);
  const title = hud.querySelector("b"),
    clock = hud.querySelector("time"),
    bar = hud.querySelector(".patrol-bar i"),
    detail = hud.querySelector(".patrol-status span"),
    target = hud.querySelector(".patrol-target"),
    label = target.querySelector("span");
  const tangent = new V(),
    projected = new V();
  let route, run, raider, bestKey;

  // Slow a direct approach without deflecting the bow sideways. A glancing
  // contact can slide along the hull, and reversing always clears it.
  function slowAlongside(p, v, ship, clearance) {
    const dx = ship.x - p.x,
      dz = ship.z - p.z;
    const distance = Math.hypot(dx, dz);
    if (!distance || distance > clearance + 35) return;
    const closing = (v.x * dx + v.z * dz) / distance;
    const brake = Math.max(0, closing - 2 * Math.max(0, distance - clearance));
    if (closing > 0.8 * v.length()) {
      v.multiplyScalar(1 - brake / closing);
      return;
    }
    v.x -= (brake * dx) / distance;
    v.z -= (brake * dz) / distance;
  }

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
    get maritime() {
      return run.kind !== "air";
    },
    get result() {
      return run.result;
    },
    get boost() {
      return run.distance > 115;
    },
    get target() {
      return run.disabled || run.result ? null : run.position;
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
    intercept(out, speed) {
      const lead = ((run.distance / speed) * run.speed) / route.getLength();
      route.getPointAt(Math.min(1, run.progress + lead), out);
      if (run.kind !== "air") out.y = run.position.y;
    },
    start(type, kind) {
      bestKey = "caladan.raid.v2." + kind + "." + type;
      route = escapeRoute(kind);
      if (type === "boat" && kind === "air") {
        route = escapeRoute("skiff");
        route.points.forEach((p, i) => (p.y = 31 + Math.sin(i * 0.9) * 9));
      }
      run = createIntercept(route, islands, kind);
      if (raider) raider.group.visible = false;
      if (!fleet[kind]) {
        const model =
          kind === "air" ? createDragonflyThopter(THREE, { shadows: false, particles: false }) : createBoat(kind);
        if (kind === "air") model.group.scale.setScalar(2.15);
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
    update(dt, pilot, camera, crashed, time, weather) {
      if (!convoy.visible) return;
      const done = hud.classList.contains("finished");
      run.update(dt, pilot, crashed, time, weather);
      raider.group.visible = !run.result || run.disabled;
      route.getTangentAt(run.progress, tangent);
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
      trader.update(dt, time, weather, traderPos, 2.55, 0);
      if (done) return;
      camera.updateMatrixWorld();
      mark(camera);
      hud.classList.toggle("tracking", run.disabled);
      bar.style.transform = "scaleX(" + (1 - run.damage) + ")";
      title.textContent = run.disabled ? "Engines disabled" : run.spec.name;
      clock.textContent = run.disabled ? "STOPPED" : (run.duration - run.time).toFixed(1) + " s";
      detail.textContent = run.disabled
        ? run.canRecover
          ? "Recover the cargo"
          : "Close to " + recoveryRange + " m to recover cargo"
        : "Fire at engines · " +
          (run.spec.hits - run.hits) +
          (run.spec.hits - run.hits === 1 ? " hit left" : " hits left");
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
      detail.textContent = won ? (record ? "New best interception" : "Raider stopped") : "Cargo lost";
      target.hidden = true;
    },
  };
}
