// Caladan inside the main game: the islands, sea and overcast light stand in the
// shared scene, so the same character, camera and weapons work on both worlds.
import * as THREE from "three";
import { buildIslands, sailingRadius } from "./caladan-islands.js";
import { createSea, cloudDeck, horizon, waveHeight } from "./caladan-sea.js";
import { weatherEffects } from "./caladan-flight.js";
import { createCaladanOrbit } from "./caladan-orbit.js";
import { createHarbourTransport } from "./harbour-transport.js";
import { CALADAN } from "../planets.js";

export function createCaladanWorld({ scene, renderer, mobile, flight, directStart, mp }) {
  const root = new THREE.Group();
  root.name = "Caladan";
  root.position.set(CALADAN.x, 0, CALADAN.z);
  root.visible = false;
  scene.add(root);
  // Everything below the cloud. From orbit only the Heighliner and the globe's sky show.
  const surface = new THREE.Group();
  root.add(surface);
  const island = buildIslands(surface, mobile);
  // Your own Lighter lands on this pad, so the one that stood here as scenery goes.
  island.harbour.lighter.group.visible = false;
  const transport = createHarbourTransport(surface, island, flight, directStart, mp);
  const orbit = createCaladanOrbit(root, island.harbour.pad);
  // A small gold Guild seal marks the return passage on the upper quay.
  const { arrival, deck } = island.harbour;
  const brass = new THREE.MeshBasicMaterial({ color: 0xffbc54, toneMapped: false });
  for (const [inner, outer, sides] of [[4.65, 4.8, 64], [4.2, 4.27, 64], [2.8, 3.05, 3], [1.08, 1.3, 32]]) {
    const seal = new THREE.Mesh(new THREE.RingGeometry(inner, outer, sides, 1, Math.PI / 2), brass);
    seal.rotation.x = -Math.PI / 2;
    seal.position.set(arrival.x, deck + .08, arrival.z);
    surface.add(seal);
  }
  const fog = new THREE.FogExp2(horizon, 0.00255);
  const sunDir = new THREE.Vector3(-0.44, 0.54, -0.96).normalize();
  // The sky and water follow the camera, so they live in the scene itself.
  const afloat = [];
  const stage = { fog, add: (...items) => { for (const item of items) { item.visible = false; afloat.push(item); scene.add(item); } } };
  const sea = createSea(stage, sunDir, island, mobile, sailingRadius, scene, CALADAN.x);
  const rain = weatherEffects(stage);
  const ambience = new THREE.HemisphereLight(0x4a5a68, 0x181d20, 1.05);
  const sun = new THREE.DirectionalLight(0xc8d8e6, 1.8);
  sun.position.copy(sunDir);
  const fill = new THREE.DirectionalLight(0xa2b1c1, 0.78);
  fill.position.set(290, 245, 182);
  root.add(ambience, sun, sun.target, fill, fill.target);

  const local = new THREE.Vector3();
  const eye = { position: local };
  const sky = new THREE.Color(cloudDeck);
  const fair = new THREE.Color(horizon), orbitalSky = new THREE.Color(0xc6e1ff), day = new THREE.Color(0x4a5a68);
  const { smoothstep } = THREE.MathUtils;
  let time = 0, active = false;
  return {
    island,
    transport,
    wave: (x, z) => waveHeight(x - CALADAN.x, z - CALADAN.z, time, 0),
    wind: new THREE.Vector2(-.44, -.96).normalize(),
    fog,
    sky,
    get active() { return active; },
    // Heights are in the shared space. `y` lets the arch be flown under.
    ground: (x, z, y) => island.ground(x - CALADAN.x, z - CALADAN.z, y),
    harbour: island.harbour,
    cove: island.cove,
    orbit,
    // In the hold of the Heighliner above the spaceport.
    inHold: (p) => orbit.aboard(local.set(p.x - CALADAN.x, p.y, p.z - CALADAN.z)),
    toWorld: (p) => new THREE.Vector3(p.x + CALADAN.x, p.y, p.z + CALADAN.z),
    setActive(on) {
      active = on;
      root.visible = on;
      for (const item of afloat) item.visible = on;
    },
    update(dt, camera) {
      time += dt;
      local.set(camera.position.x - CALADAN.x, camera.position.y, camera.position.z - CALADAN.z);
      const altitude = camera.position.y;
      const under = altitude < 0;
      // The same climb through cloud into orbit as the island shader draws.
      const orbitLight = smoothstep(altitude, 620, 1020);
      sun.intensity = under ? 0.48 : 1.8 + orbitLight * 2.45;
      ambience.color.copy(day).lerp(orbitalSky, orbitLight);
      fill.intensity = under ? 0.57 : 0.78 + orbitLight;
      fog.color.copy(fair);
      fog.density = 0.00255;
      if (altitude > 460) {
        const haze = smoothstep(altitude, 460, 680);
        fog.color.lerp(sky, haze);
        fog.density = (fog.density + haze * 0.005) * (1 - smoothstep(altitude, 680, 1020));
      }
      if (under) {
        fog.color.setHex(0x024969);
        fog.density = 0.029;
      }
      surface.visible = altitude < 680;
      if (surface.visible) {
        island.update(time, under, local);
        transport.update(dt, time, local);
      }
      orbit.update(dt, eye);
      rain(dt, camera.position, under, 0);
    },
    // Before the frame is drawn: the water mirrors the scene from below the surface.
    reflect(camera) {
      sea.reflect(renderer, camera, time, 0, 0);
    },
  };
}
