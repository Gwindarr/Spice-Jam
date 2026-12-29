import * as THREE from "three";
import { createRaptorScout } from "../assets/raptor-scout.js";
import { mulberry32 } from "./seed.js";
import { buildIslands, ruins } from "./caladan-islands.js";
import { createSea } from "./caladan-sea.js";

const { clamp, damp } = THREE.MathUtils;
const { sin, cos, hypot, PI } = Math;
const V = THREE.Vector3;
const spawn = new V(0, 41, ruins.z + 23);
const radius = 850;
const cruise = 48,
  boost = 95;

function weatherEffects(scene) {
  const random = mulberry32(4911);
  const streaks = new Float32Array(1200 * 6);
  for (let i = 0; i < streaks.length; i += 6) {
    const x = random() * 96 - 48,
      y = random() * 80 - 40,
      z = random() * 96 - 48;
    streaks.set([x, y, z, x + 0.64, y - 2.9, z - 0.22], i);
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(streaks, 3));
  const rain = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({
      color: 0xb5dfed,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    })
  );
  const bubbles = new THREE.Points(
    new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(streaks.slice(0, 1800), 3)),
    new THREE.PointsMaterial({
      size: 0.1,
      transparent: true,
      opacity: 0.45,
      color: 0xd4fbff,
      depthWrite: false,
    })
  );
  scene.add(rain, bubbles);
  return (dt, eye, under, amount) => {
    bubbles.visible = under;
    rain.visible = !under && amount > 0.02;
    if (under) {
      bubbles.position.copy(eye);
      bubbles.rotation.y += dt * 0.024;
    } else if (rain.visible) {
      rain.position.copy(eye);
      rain.material.opacity = 0.42 * amount;
      for (let i = 0; i < streaks.length; i += 6) {
        const y = streaks[i + 1] - dt * 59;
        streaks[i + 1] = y < -40 ? y + 80 : y;
        streaks[i + 4] = streaks[i + 1] - 2.9;
        streaks[i] = streaks[i] > 48 ? -48 : streaks[i] + dt * 13;
        streaks[i + 3] = streaks[i] + 0.64;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
  };
}

export function createCaladanFlight(renderer, mobile) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, 1, 0.18, 4600);
  const island = buildIslands(scene, mobile);
  const sunDir = new V(0.22, 0.184, -0.96).normalize();
  const sea = createSea(scene, sunDir, island.land, mobile);
  const ambience = new THREE.HemisphereLight(0xe2f5ff, 0x78999e, 2);
  const sun = new THREE.DirectionalLight(0xffdda3, 3);
  sun.position.copy(sunDir);
  const fill = new THREE.DirectionalLight(0xffe1c0, 1.3);
  fill.position.set(1, 2, 4);
  scene.add(ambience, sun, fill);
  const scout = createRaptorScout(THREE, { shadows: false, particles: false });
  const ship = scout.group;
  ship.scale.setScalar(1.29);
  scene.add(ship);
  const particles = weatherEffects(scene);
  const fog = (scene.fog = new THREE.FogExp2(0x91adca, 0.0016));
  const fair = new THREE.Color(0x99b8cc),
    grey = new THREE.Color(0x597587);
  const p = spawn.clone(),
    v = new V(),
    desired = new V(),
    chase = new V(),
    sample = new V();
  let mode = "flight",
    weather = 0,
    time = 0,
    storm = false,
    yaw = 0,
    bank = 0,
    pitch = 0,
    lift = 0;
  let atEdge = false,
    boom = 1;

  function reset(view) {
    p.copy(spawn);
    v.set(0, 0, 0);
    yaw = bank = pitch = lift = 0;
    mode = "flight";
    boom = 1;
    atEdge = false;
    view.rotation.set(-0.084, 0, 0, "YXZ");
  }

  // The Raptor holds station while the pilot is away. Recall is available
  // anywhere so the player can explore without hunting for the parking spot.
  function dismount(view) {
    v.set(0, 0, 0);
    lift = 0;
    if (mode === "flight") {
      const h = island.ground(p.x, p.z, p.y);
      if (h < 0) {
        mode = "swim";
        p.y = Math.max(h + 2, -4.5);
        view.rotation.x = -0.41;
      } else {
        mode = "walk";
        p.y = h + 2.3;
        view.rotation.x = -0.1;
      }
    } else {
      mode = "flight";
      p.y = Math.max(12, island.ground(p.x, p.z, p.y) + 9);
      view.rotation.x = -0.084;
      yaw = view.rotation.y;
      bank = pitch = 0;
    }
  }

  function move(dt, view, input) {
    const flying = mode === "flight";
    const forward = input.forward,
      side = input.side;
    const speed = flying ? (input.fast ? boost : cruise) : input.fast ? 24 : 12;
    const heading = view.rotation.y,
      angle = view.rotation.x;
    const turn = Math.atan2(sin(heading - yaw), cos(heading - yaw));
    yaw += turn * (1 - Math.exp(-6.8 * dt));
    bank = damp(bank, clamp(turn * 0.94 - side * 0.3, -0.65, 0.65), 5, dt);
    const climb = clamp(angle + 0.084, -1.1, 1.1);
    const nose = mode === "walk" ? 0 : climb;
    const dir = flying ? yaw : heading;
    desired.set(
      -sin(dir) * forward * cos(nose) + cos(dir) * side,
      forward * sin(nose),
      -cos(dir) * forward * cos(nose) - sin(dir) * side
    );
    desired.clampLength(0, 1).multiplyScalar(speed);
    if (input.vertical) desired.y = input.vertical * (flying ? 36 : 11);
    if (mode === "walk") {
      if (input.vertical > 0 && lift === 0) lift = 10;
      lift -= 26 * dt;
      desired.y = lift;
    }
    v.lerp(desired, 1 - Math.exp(-(flying ? 4.3 : 8) * dt));
    if (mode === "walk") v.y = lift;
    pitch = damp(pitch, clamp(v.y * 0.009 - forward * 0.07, -0.41, 0.38), 5, dt);
    // Test short segments so even a boosted pass cannot tunnel through a
    // ridge. Slide on the unobstructed axis when skimming the coast.
    const margin = flying ? 5 : mode === "walk" ? 2.3 : 1.2;
    const floor = (x, z) => Math.max(flying ? 0 : -Infinity, island.ground(x, z, p.y)) + margin;
    const ceiling = (x, z) =>
      p.y > island.roof(x, z) && p.y >= island.ground(x, z, p.y) ? 450 : Math.min(450, island.roof(x, z) - margin);
    const steps = Math.max(1, Math.ceil((dt * v.length()) / 1.4));
    for (let j = 0; j < steps; j++) {
      for (const axis of ["x", "z"]) {
        const old = p[axis];
        p[axis] += (v[axis] * dt) / steps;
        if (
          floor(p.x, p.z) > p.y + (flying ? 1.6 : 0.8) ||
          ceiling(p.x, p.z) < p.y ||
          island.inRuins(p.x, p.y, p.z)
        ) {
          p[axis] = old;
          v[axis] = 0;
        }
      }
      const bottom = floor(p.x, p.z);
      const top = ceiling(p.x, p.z);
      const nextY = clamp(p.y + (v.y * dt) / steps, bottom, top);
      if (island.inRuins(p.x, nextY, p.z)) v.y = 0;
      else p.y = nextY;
      if (p.y === bottom || p.y === top) {
        v.y = 0;
        lift = 0;
      }
    }
    if (!flying) {
      if (mode === "walk" && p.y < 1.5) mode = "swim";
      if (mode === "swim") {
        if (island.land(p.x, p.z) > -0.8) {
          mode = "walk";
          lift = 0;
        } else p.y = Math.min(1.3, p.y);
      }
    }
    const distance = hypot(p.x, p.z);
    atEdge = distance > radius - 65;
    if (distance > radius) {
      p.x *= radius / distance;
      p.z *= radius / distance;
    }
  }

  function draw(dt, view, input) {
    time += dt;
    if (input) move(dt, view, input);
    const flying = mode === "flight";
    ship.visible = flying;
    if (flying) {
      ship.position.copy(p);
      ship.rotation.y = yaw + PI;
      const highSpeed = input?.fast && v.length() > 46;
      scout.update(dt, {
        mode: highSpeed ? "jet" : v.length() > 6 ? "glide" : "hover",
        bank,
        pitch,
        fold: highSpeed ? 0.78 : 0,
      });
    }
    const aspect = renderer.domElement.width / Math.max(1, renderer.domElement.height);
    camera.aspect = aspect;
    camera.fov = damp(camera.fov, flying ? 56 + Math.min(12, v.length() * 0.14) : 76, 5, dt);
    camera.updateProjectionMatrix();
    camera.rotation.copy(view.rotation);
    if (flying) {
      camera.rotation.z = bank * 0.13;
      const distance = clamp(48 / aspect, 29, 61);
      camera.getWorldDirection(chase).multiplyScalar(-distance);
      chase.y += 5.8;
      // Stop the boom before a wall, or before the camera dives underwater.
      let f = 1;
      for (let i = 1; i <= 20; i++) {
        sample.copy(p).addScaledVector(chase, i / 20);
        if (
          sample.y < Math.max(1.6, island.ground(sample.x, sample.z, sample.y) + 1) ||
          (p.y < island.roof(p.x, p.z) && sample.y > island.roof(sample.x, sample.z))
        ) {
          f = (i - 1) / 20;
          break;
        }
      }
      // Retract straight away, ease back out after clearing the obstruction.
      boom = Math.min(f, damp(boom, f, 6, dt));
      camera.position.copy(p).addScaledVector(chase, boom);
      ship.visible = boom * distance > 8;
    } else camera.position.copy(p);
    const underwater = camera.position.y < 0;
    weather = damp(weather, storm ? 1 : 0, 1.5, dt);
    const flash = weather * Math.pow(Math.max(0, sin(time * 0.755)), 480) * (0.56 + 0.35 * sin(time * 56));
    sun.intensity = underwater ? 0.48 : 4.25 * (1 - 0.94 * weather);
    ambience.color.setHex(underwater ? 0x55cddf : 0xc6e1ff);
    ambience.intensity = underwater ? 2.32 : 1.34 - weather * 0.42 + flash * 4;
    fill.intensity = underwater ? 0.57 : 1.02 - weather * 0.81;
    fog.color.copy(fair).lerp(grey, weather);
    fog.density = 0.00125 + weather * 0.0018;
    if (underwater) {
      fog.color.setHex(0x024969);
      fog.density = 0.029;
    }
    island.update(time, underwater);
    particles(dt, camera.position, underwater, weather);
    sea.reflect(renderer, camera, time, weather, flash);
    renderer.render(scene, camera);
  }
  return {
    reset,
    draw,
    dismount,
    toggleWeather() {
      storm = !storm;
    },
    get mode() {
      return mode;
    },
    get height() {
      return p.y;
    },
    get storm() {
      return storm;
    },
    get speed() {
      return v.length();
    },
    get overWater() {
      return island.ground(p.x, p.z, p.y) < 0;
    },
    get place() {
      if (atEdge) return "Outer shoals · Turn inland";
      if (hypot(p.x - ruins.x, p.z - ruins.z) < 76) return p.y < 0 ? "Drowned Court" : "Court Shoals";
      if (hypot(p.x - island.keep.x, p.z - island.keep.z) < 123) return "Headland Keep";
      if (hypot(p.x - island.falls.x, p.z - island.falls.z) < 116) return "Veil Falls";
      if (hypot(p.x, p.z + 86) < 90) return "The Needle";
      return "Western Reach";
    },
  };
}
