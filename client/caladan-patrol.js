// A solo interception. Distance along the escape route is tied to flight
// time so a pause or a slow frame can't give the raider a head start.
import * as THREE from "three";
import { createDragonflyThopter } from "../assets/dragonfly-thopter.js";
import { createGuildLighter } from "../assets/guild-lighter.js";

const range = 85;
const hold = 3;

const { clamp } = THREE.MathUtils;
const V = THREE.Vector3;

export function escapeRoute() {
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

function visible(from, to, islands, point) {
  const steps = Math.ceil(from.distanceTo(to) / 3);
  for (let i = 1; i < steps; i++) {
    point.lerpVectors(from, to, i / steps);
    if (islands.ground(point.x, point.z, point.y) > point.y) return false;
  }
  return true;
}

// The pilot has to keep the raider ahead and in view. A brief break in
// contact costs progress, so a fly-by can't win the chase on its own.
export function createIntercept(route, islands) {
  // The raider sprints through the arch then eases off under the weight
  // of the pods. Integrate the linear slowdown so the course is repeatable.
  const cruise = 45,
    boost = 36,
    sprint = 14;
  const length = route.getLength();
  const duration = (length - (boost * sprint) / 2) / cruise;
  const position = new V(),
    toRaider = new V(),
    point = new V();
  const run = {
    position,
    duration,
    reset() {
      this.time = this.lock = this.progress = 0;
      this.distance = Infinity;
      this.result = "";
      this.tracking = false;
      route.getPointAt(0, position);
    },
    update(dt, pilot, forward, crashed) {
      if (this.result) return;
      this.time = Math.min(duration, this.time + dt);
      const t = Math.min(sprint, this.time);
      this.progress = Math.min(1, (this.time * cruise + boost * t * (1 - t / (2 * sprint))) / length);
      route.getPointAt(this.progress, position);
      toRaider.subVectors(position, pilot);
      this.distance = toRaider.length();
      this.tracking =
        this.distance <= range &&
        toRaider.normalize().dot(forward) > 0.81 &&
        visible(pilot, position, islands, point);
      this.lock = clamp(this.lock + (this.tracking ? dt : -1.5 * dt), 0, hold);
      if (crashed) this.result = "Aircraft lost";
      else if (this.lock >= hold - 1e-6) this.result = "Raider captured";
      else if (this.time >= duration) this.result = "Raider escaped";
    },
  };
  run.reset();
  return run;
}

export function createPatrol(scene, islands, shell) {
  const route = escapeRoute();
  const run = createIntercept(route, islands);
  const convoy = new THREE.Group();
  const raider = createDragonflyThopter(THREE, { shadows: false, particles: false });
  raider.group.scale.setScalar(2.15);
  // A pair of orange freight pods slung under the pirate thopter.
  const pod = new THREE.BoxGeometry(0.85, 0.85, 2.6);
  const cargo = new THREE.MeshStandardMaterial({ color: 0xe7621a, emissive: 0x702000 });
  for (const side of [-1, 1]) {
    const mesh = new THREE.Mesh(pod, cargo);
    mesh.position.set(side * 0.6, -0.95, -0.23);
    raider.group.add(mesh);
  }
  const trader = createGuildLighter(THREE, { shadows: false, mode: "glide" });
  trader.group.scale.setScalar(3.5);
  convoy.add(raider.group, trader.group);
  scene.add(convoy);
  const hud = document.createElement("div");
  hud.className = "patrol";
  hud.innerHTML = `
    <div class="patrol-status"><div class="patrol-line"><b></b><time></time></div>
      <div class="patrol-bar"><i></i></div><span></span>
    </div>
    <div class="patrol-target"><i></i><span></span></div>`;
  shell.appendChild(hud);
  const title = hud.querySelector("b"),
    clock = hud.querySelector("time");
  const bar = hud.querySelector(".patrol-bar i"),
    detail = hud.querySelector(".patrol-status span");
  const target = hud.querySelector(".patrol-target"),
    label = target.querySelector("span");
  const tangent = new V(),
    ahead = new V(),
    forward = new V(),
    projected = new V();
  let bestKey, best;
  function loadBest(type) {
    bestKey = "caladan.pursuit.needle.v1." + type;
    best = Infinity;
    try {
      const saved = Number(localStorage.getItem(bestKey));
      if (saved > 0 && saved < run.duration) best = saved;
    } catch {
      /* Best times are optional in private browsing. */
    }
  }

  function mark(camera) {
    projected.copy(run.position).applyMatrix4(camera.matrixWorldInverse);
    const behind = projected.z >= 0;
    // Project behind-camera targets onto the corresponding side of the HUD.
    projected.z = -Math.max(0.1, Math.abs(projected.z));
    projected.applyMatrix4(camera.projectionMatrix);
    if (behind) projected.x = Math.sign(projected.x || 1) * Math.max(2, Math.abs(projected.x));
    const x = clamp(projected.x, -0.82, 0.82),
      y = clamp(projected.y, -0.48, 0.55);
    const clipped = x !== projected.x || y !== projected.y;
    target.classList.toggle("edge", clipped);
    target.style.setProperty("--angle", Math.atan2(y - projected.y, projected.x - x) + "rad");
    target.style.left = 50 * (1 + x) + "%";
    target.style.top = 50 * (1 - y) + "%";
    label.textContent = Math.round(run.distance) + " m";
  }

  return {
    get active() {
      return convoy.visible;
    },
    get result() {
      return run.result;
    },
    get boost() {
      return run.distance > range + 8;
    },
    start(type) {
      loadBest(type);
      run.reset();
      raider.group.visible = true;
      convoy.visible = true;
      hud.hidden = false;
      hud.classList.remove("finished", "won", "tracking");
      target.hidden = false;
      title.textContent = "Intercept the raider";
    },
    stop() {
      hud.hidden = true;
      convoy.visible = false;
    },
    update(dt, pilot, camera, crashed) {
      if (!convoy.visible) return;
      if (run.result) {
        if (raider.group.visible) raider.update(dt, { mode: "hover" });
        trader.update(dt, { mode: "hover" });
        return;
      }
      camera.updateMatrixWorld();
      camera.getWorldDirection(forward);
      run.update(dt, pilot, forward, crashed);
      const t = run.progress;
      route.getTangentAt(t, tangent);
      route.getTangentAt(Math.min(1, t + 0.015), ahead);
      raider.group.position.copy(run.position);
      raider.group.rotation.y = Math.atan2(tangent.x, tangent.z);
      raider.update(dt, {
        mode: "glide",
        jetPower: 0.83,
        pitch: Math.asin(tangent.y),
        bank: clamp(3 * (tangent.z * ahead.x - tangent.x * ahead.z), -0.7, 0.7),
      });
      const home = Math.min(1, run.time / 12);
      trader.group.position.set(-52 - home * 150, 59 + home * 45, 146 - home * 179);
      trader.group.rotation.y = -2.44;
      trader.update(dt, home < 1 ? { mode: "glide", power: 0.55 } : { mode: "hover" });
      mark(camera);
      hud.classList.toggle("tracking", run.tracking);
      bar.style.transform = "scaleX(" + run.lock / hold + ")";
      title.textContent = run.tracking ? "Tracking raider" : "Intercept the raider";
      clock.textContent = (run.duration - run.time).toFixed(1) + " s";
      detail.textContent = run.tracking
        ? "Hold lock · " + (hold - run.lock).toFixed(1) + " s"
        : run.distance > range
          ? "Close to " + range + " m"
          : "Keep the raider in sight";
      if (!run.result) return;
      const won = run.result === "Raider captured";
      const record = won && run.time < best;
      if (record) {
        best = run.time;
        try {
          localStorage.setItem(bestKey, String(best));
        } catch {
          /* Retain the session best. */
        }
      }
      hud.classList.add("finished");
      hud.classList.toggle("won", won);
      title.textContent = run.result;
      clock.textContent = run.time.toFixed(2) + " s";
      detail.textContent = won
        ? "Cargo secured · " + (record ? "New best" : "Best " + best.toFixed(2) + " s")
        : "Cargo lost";
      target.hidden = true;
      raider.group.visible = won;
    },
  };
}
