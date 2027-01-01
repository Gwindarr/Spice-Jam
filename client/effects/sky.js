// Sky dome, stars, sun, moon and the day cycle.
import * as THREE from "three";
import { CONFIG, DAY_NIGHT_KEYS, MOON_RENDER_LAYER, randomRange } from "../config.js";
import { ATMOSPHERE_COLOR_GLSL } from "./fx.js";
import {
  atmosphere, camera, fillLight, hemiLight, moonLight, player,
  renderer, sandMaterial, scene, skyDome, stars, sun,
} from "../main.js";
import { getSynchronizedWorldTimeSeconds } from "../multiplayer/clock.js";
import { tempUp } from "../scratch.js";
import { mp, remotePlayers, state } from "../state.js";

const tempSunTarget = new THREE.Vector3();
const tempColorA = new THREE.Color();
const tempColorB = new THREE.Color();
const tempMoonDirA = new THREE.Vector3();
const tempMoonDirB = new THREE.Vector3();
const tempMoonLightDir = new THREE.Vector3();

// Base fog near/far — storm will override each frame

export function createSkyDome() {
  const vertShader = `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `;
  const skyColorGLSL = `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunIntensity;
        vec3 skyColor(vec3 dir) {
          float h = dir.y;

          // Dusty air: the haze colour holds for a wide band above the horizon, then
          // gives way to the zenith colour.
          float rise = clamp(h, 0.0, 1.0);
          // The horizon uses the same haze colour as the fog, so distant dunes dissolve
          // into it from every direction, including toward the sun.
          vec3 haze = atmoColor(dir, uHorizonColor);
          vec3 sky = mix(haze, uTopColor, smoothstep(0.03, 0.8, pow(rise, 0.6)));

          vec3 sunDir = normalize(uSunDir);
          float sunDot = max(dot(dir, sunDir), 0.0);
          float day = clamp(uSunIntensity, 0.0, 1.5);
          // Wide forward-scatter glow through the dust, tighter corona, then the disc.
          float lowSun = 1.0 - smoothstep(0.0, 0.5, sunDir.y);
          float scatter = pow(sunDot, 4.0) * (0.2 + 0.3 * lowSun) * (1.0 - smoothstep(0.0, 0.7, rise) * 0.6) * smoothstep(0.0, 0.3, rise) * 0.5;
          float corona = pow(sunDot, 48.0) * 0.55;
          float disc = smoothstep(0.9992, 0.99975, sunDot) * 3.0;
          sky += uSunColor * (scatter + corona + disc) * day;

          return sky;
        }
      `;
  const fragShader = `
        varying vec3 vDir;
        ${ATMOSPHERE_COLOR_GLSL}
        ${skyColorGLSL}
        void main() {
          gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `;

  const mat = new THREE.ShaderMaterial({
    vertexShader: vertShader,
    fragmentShader: fragShader,
    uniforms: {
      uTopColor:      { value: new THREE.Color(0x5ab4e8) },
      uHorizonColor:  { value: new THREE.Color(0xd8c09a) },
      uSunDir:        { value: new THREE.Vector3(0.6, 0.8, 0.2) },
      uSunColor:      { value: new THREE.Color(0xfff0d2) },
      uSunIntensity:  { value: 1.4 },
      ...atmosphere.uniforms,
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(720, 32, 16), mat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  scene.add(mesh);

  // Two Arrakis moons
  const moonGeo = new THREE.SphereGeometry(1, 48, 32);

  function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
      value += 0x6D2B79F5;
      let t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeMoonSurfaceTexture(seed, palette) {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(size, size);
    const base = new THREE.Color(palette.base);
    const low = new THREE.Color(palette.low);
    const high = new THREE.Color(palette.high);

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const i = (y * size + x) * 4;
        const ridge =
          Math.sin((x * 0.035) + (seed * 0.17)) * 0.12 +
          Math.sin((y * 0.052) + (x * 0.009) + seed) * 0.10 +
          Math.sin(((x + y) * 0.021) + (seed * 0.43)) * 0.08;
        const latitude = Math.abs((y / size) - 0.5) * 2;
        const shade = THREE.MathUtils.clamp(0.52 + ridge - (latitude * 0.08), 0, 1);
        const color = low.clone().lerp(high, shade).lerp(base, 0.42);
        image.data[i] = Math.round(color.r * 255);
        image.data[i + 1] = Math.round(color.g * 255);
        image.data[i + 2] = Math.round(color.b * 255);
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);

    const rand = seededRandom(seed);
    for (let i = 0; i < palette.craterCount; i += 1) {
      const x = rand() * size;
      const y = (0.08 + rand() * 0.84) * size;
      const r = (palette.craterMin + rand() * (palette.craterMax - palette.craterMin)) * size;
      const crater = ctx.createRadialGradient(x - r * 0.25, y - r * 0.22, r * 0.08, x, y, r);
      crater.addColorStop(0.0, palette.craterHigh);
      crater.addColorStop(0.38, palette.craterLow);
      crater.addColorStop(0.72, palette.craterMid);
      crater.addColorStop(1.0, "rgba(0,0,0,0)");
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = crater;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = palette.craterRim;
      ctx.globalAlpha = 0.18 + rand() * 0.18;
      ctx.lineWidth = Math.max(1, r * 0.09);
      ctx.beginPath();
      ctx.arc(x - r * 0.04, y - r * 0.04, r * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    texture.needsUpdate = true;
    return texture;
  }

  function makeMoonMaterial(palette) {
    const surfaceMap = makeMoonSurfaceTexture(palette.seed, palette);
    const material = new THREE.MeshStandardMaterial({
      map: surfaceMap,
      bumpMap: surfaceMap,
      emissiveMap: surfaceMap,
      color: palette.material,
      emissive: palette.fill,
      emissiveIntensity: palette.fillIntensity,
      bumpScale: palette.bumpScale,
      roughness: 0.72,
      metalness: 0,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
    });
    material.userData.fillIntensity = palette.fillIntensity;
    // The moons carry their own sunlight. A scene light would also fall on the desert,
    // because lights reach everything the camera draws.
    const lit = material.userData.lit = { value: 0 };
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uMoonLit = lit;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uMoonLit;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          {
            float moonFace = max(dot(normal, normalize(vViewPosition)), 0.0);
            float moonSky = inverseTransformDirection(normal, viewMatrix).y * 0.5 + 0.5;
            vec3 moonFill = mix(vec3(0.073, 0.05, 0.036), vec3(0.74, 0.81, 1.0), moonSky) * 0.27;
            totalEmissiveRadiance += diffuseColor.rgb * uMoonLit * (vec3(1.02, 0.9, 0.64) * moonFace + moonFill);
          }`);
    };
    return material;
  }

  function makeMoonGlowTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0.00, "rgba(255,255,255,1.00)");
    grad.addColorStop(0.20, "rgba(255,255,255,0.48)");
    grad.addColorStop(0.48, "rgba(255,255,255,0.16)");
    grad.addColorStop(0.76, "rgba(255,255,255,0.05)");
    grad.addColorStop(1.00, "rgba(255,255,255,0.00)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  const moonGlowTex = makeMoonGlowTexture();

  function makeMoonGlow(color, size) {
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: moonGlowTex,
        color,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
        fog: false,
        blending: THREE.AdditiveBlending,
      })
    );
    glow.scale.set(size, size, 1);
    glow.frustumCulled = false;
    glow.renderOrder = -2;
    scene.add(glow);
    return glow;
  }

  function makeMoon(palette, orbitPhase, orbitTilt, orbitRadius, size = 10, includeAura = false) {
    const moonMat = makeMoonMaterial(palette);
    const moon = new THREE.Mesh(moonGeo, moonMat);
    moon.scale.setScalar(size);
    moon.frustumCulled = false;
    moon.renderOrder = -1;
    moon.layers.set(MOON_RENDER_LAYER);
    scene.add(moon);
    const glowOuter = makeMoonGlow(palette.glow, size * 3.8);
    const glowInner = makeMoonGlow(palette.rim, size * 2.0);
    const aura = includeAura ? makeMoonGlow(palette.glow, size * 6.2) : null;
    return { moon, glowOuter, glowInner, aura, orbitPhase, orbitTilt, orbitRadius, size };
  }

  // Krelln — "Hand of God" — primary moon, warm cream
  const moonA = makeMoon({
    seed: 0x5197c1,
    base: 0x9f9a8d,
    low: 0x56564f,
    high: 0xd8d1bd,
    tint: 0xd4cbb5,
    material: 0xf4ead1,
    fill: 0xc9bea2,
    fillIntensity: 0.62,
    bumpScale: 2.1,
    rim: 0xf1ead2,
    glow: 0xbcc0bd,
    relief: 0.72,
    craterCount: 92,
    craterMin: 0.008,
    craterMax: 0.055,
    craterHigh: "rgba(232,226,205,0.34)",
    craterMid: "rgba(118,113,101,0.28)",
    craterLow: "rgba(42,41,39,0.34)",
    craterRim: "rgba(248,241,218,0.5)",
  }, Math.PI * 0.12, 0.34, 1650, 158, true);
  // Arvon — "Muad'Dib" — smaller silvery companion
  const moonB = makeMoon({
    seed: 0x83bd4a,
    base: 0x8796ad,
    low: 0x354256,
    high: 0xc7d2e7,
    tint: 0xb9c9e6,
    material: 0xe2ebff,
    fill: 0x9eb4dd,
    fillIntensity: 0.56,
    bumpScale: 2.4,
    rim: 0xe0e9ff,
    glow: 0x8fa8d0,
    relief: 0.82,
    craterCount: 54,
    craterMin: 0.01,
    craterMax: 0.07,
    craterHigh: "rgba(222,232,255,0.32)",
    craterMid: "rgba(82,96,122,0.30)",
    craterLow: "rgba(21,28,43,0.32)",
    craterRim: "rgba(228,238,255,0.42)",
  }, Math.PI * 0.49, -0.18, 1620, 53.5, false);

  // Use the dome's exact colour along the view ray. Keep the hull opaque so
  // the deck and lights inside can't shine through during the transition.
  function fadeToSky(material, visibility) {
    const compile = material.onBeforeCompile;
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      Object.assign(shader.uniforms, mat.uniforms, { uSkyVisibility: visibility });
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <fog_pars_fragment>", `#include <fog_pars_fragment>
          uniform float uSkyVisibility;
          ${skyColorGLSL}`)
        .replace("#include <tonemapping_fragment>", `
          if (uSkyVisibility < 1.0) {
            vec3 dir = normalize((vec4(vAtmoView, 0.0) * viewMatrix).xyz);
            gl_FragColor.rgb = mix(skyColor(dir), gl_FragColor.rgb, uSkyVisibility);
          }
          #include <tonemapping_fragment>`);
    };
  }

  return { mesh, mat, moonA, moonB, fadeToSky };
}

export function createStarField() {
  const positions = new Float32Array(CONFIG.starCount * 3);

  for (let i = 0; i < CONFIG.starCount; i += 1) {
    const radius = randomRange(CONFIG.starRadius * 0.9, CONFIG.starRadius * 1.05);
    const theta = Math.random() * Math.PI * 2;
    const y = randomRange(-0.1, 0.98);
    const horizontal = Math.sqrt(1 - (y * y));
    const index = i * 3;
    positions[index] = Math.cos(theta) * horizontal * radius;
    positions[index + 1] = y * radius;
    positions[index + 2] = Math.sin(theta) * horizontal * radius;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    size: CONFIG.starSize,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false, // they lie beyond the haze's far limit, which would paint them out
    // Stars are sky objects, but they still need depth testing so terrain
    // and characters occlude them near the horizon.
    depthTest: true,
  });

  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  points.frustumCulled = false;
  scene.add(points);
  return points;
}

function copyLerpedColor(target, fromHex, toHex, amount) {
  target.lerpColors(tempColorA.setHex(fromHex), tempColorB.setHex(toHex), amount);
}

export function updateDayNight(delta) {
  // Keep local elapsed for gameplay/animation timers; derive day/night clock
  // from server world time when available so reloads do not reset time-of-day.
  state.elapsed += delta;
  const targetWorldClock = getSynchronizedWorldTimeSeconds();
  if (mp.connected && state.serverWorldTimeBase !== null && delta > 0) {
    state.renderWorldTime += delta;
    const cycle = CONFIG.cycleDuration;
    const cycleDelta = ((((targetWorldClock - state.renderWorldTime) % cycle) + (cycle * 1.5)) % cycle) - (cycle * 0.5);
    // Resuming a background tab should show the current sky on its first
    // frame. Only ease small corrections between network snapshots.
    state.renderWorldTime = Math.abs(cycleDelta) > 1
      ? targetWorldClock : state.renderWorldTime + cycleDelta * (1 - Math.exp(-6 * delta));
  } else {
    state.renderWorldTime = targetWorldClock;
  }
  const worldClock = state.renderWorldTime;
  state.dayTime = state.adminDayTime ?? (((worldClock + CONFIG.dayTimeStart * CONFIG.cycleDuration) % CONFIG.cycleDuration) / CONFIG.cycleDuration);

  const current = getCycleKeyPair(state.dayTime);
  const amount = (state.dayTime - current.a.t) / (current.b.t - current.a.t || 1);
  state.cyclePhaseName = amount < 0.5 ? current.a.name : current.b.name;

  copyLerpedColor(scene.background, current.a.sky, current.b.sky, amount);
  skyDome.mat.uniforms.uTopColor.value.copy(scene.background);
  copyLerpedColor(scene.fog.color, current.a.fog, current.b.fog, amount);
  skyDome.mat.uniforms.uHorizonColor.value.copy(scene.fog.color);
  copyLerpedColor(hemiLight.color, current.a.hemiSky, current.b.hemiSky, amount);
  copyLerpedColor(hemiLight.groundColor, current.a.hemiGround, current.b.hemiGround, amount);
  copyLerpedColor(sun.color, current.a.sunColor, current.b.sunColor, amount);
  sun.intensity = THREE.MathUtils.lerp(current.a.sunIntensity, current.b.sunIntensity, amount);
  const nightFactor = THREE.MathUtils.clamp((1.2 - sun.intensity) / 1.0, 0, 1);
  hemiLight.intensity = THREE.MathUtils.lerp(0.30, 1.0, nightFactor);
  fillLight.intensity = THREE.MathUtils.lerp(0.03, 0.02, nightFactor); // warm, so kept low under the moons
  renderer.toneMappingExposure = THREE.MathUtils.lerp(1.06, 0.85, nightFactor);
  const eyeGlow = THREE.MathUtils.lerp(0.9, 2.2, nightFactor);
  if (player.userData.eyeMaterial) {
    player.userData.eyeMaterial.emissiveIntensity = eyeGlow;
  }
  for (const [, rp] of remotePlayers) {
    if (rp.mesh?.userData?.eyeMaterial) {
      rp.mesh.userData.eyeMaterial.emissiveIntensity = eyeGlow;
    }
  }
  stars.material.opacity = THREE.MathUtils.clamp((0.72 - sun.intensity) / 0.54, 0, 0.95);
  stars.position.copy(camera.position);

  // Keep daytime sun low (~20.6° max elevation) raking across the primary dune ridges
  // so sunlit windward slopes blaze golden against deep burnt-amber slip-face shadows.
  const sunAngle = (state.dayTime * Math.PI * 2) + (Math.PI * 0.5);
  const sunElev = Math.sin(sunAngle) * 0.36; // max ~20.6 deg above horizon at midday
  const sunAz = (state.dayTime * Math.PI * 2) - 0.35;
  const sunDist = 240;
  const cosElev = Math.cos(sunElev);
  tempSunTarget.copy(player.position);
  sun.position.set(
    tempSunTarget.x + (Math.cos(sunAz) * cosElev * sunDist),
    tempSunTarget.y + (Math.sin(sunElev) * sunDist),
    tempSunTarget.z + (Math.sin(sunAz) * cosElev * sunDist)
  );
  sun.target.position.copy(tempSunTarget);
  sun.target.updateMatrixWorld();

  // Keep castShadow stable to avoid recompiling lit materials at dawn and dusk.
  // Fade over the last degree and treat the rounding error at sin(π) as sunset.
  sun.shadow.intensity = THREE.MathUtils.smoothstep(sunElev, Number.EPSILON, THREE.MathUtils.degToRad(1));
  sun.shadow.autoUpdate = sun.shadow.intensity > 0;
  if (!sun.shadow.autoUpdate) {
    // Project everything outside the map so PCF skips the stale texture.
    // Three rebuilds this matrix on the first sunlit frame.
    sun.shadow.matrix.makeScale(0, 0, 0).setPosition(2, 2, 2);
  }

  // Sky dome: follow camera so sphere is always exactly centred
  skyDome.mesh.position.copy(camera.position);
  skyDome.mat.uniforms.uSunIntensity.value = sun.intensity;
  skyDome.mat.uniforms.uSunColor.value.copy(sun.color);
  // Sand grains only sparkle under a real sun.
  sandMaterial.userData.uniforms.uGlint.value = THREE.MathUtils.clamp((sun.intensity - 0.3) / 1.1, 0, 1)
    * THREE.MathUtils.clamp((sun.position.y - tempSunTarget.y) / 60, 0, 1);
  skyDome.mat.uniforms.uSunDir.value
    .subVectors(sun.position, tempSunTarget).normalize();
  atmosphere.update({
    sunDir: skyDome.mat.uniforms.uSunDir.value,
    sunColor: sun.color,
    sunIntensity: sun.intensity,
    fogColor: scene.fog.color,
    skyColor: scene.background,
  });

  // Moons: phase-locked to cycle and generally opposite the sun.
  const px = player.position.x;
  const py = player.position.y;
  const pz = player.position.z;
  const { moonA, moonB } = skyDome;
  const moonBaseAngle = sunAngle + Math.PI * 0.88;
  const maA = moonBaseAngle + moonA.orbitPhase;
  const moonDirA = tempMoonDirA.set(
    Math.cos(maA),
    THREE.MathUtils.clamp((Math.sin(maA + moonA.orbitTilt) * 0.46) - 0.1, -0.42, 0.46),
    Math.sin(maA) * 0.82
  ).normalize();
  // Anchor moons on the far sky sphere centered on the camera so they always sit
  // behind every distant dune ridge and set cleanly past the horizon.
  moonA.moon.position.copy(camera.position).addScaledVector(moonDirA, moonA.orbitRadius);

  const moonDirB = tempMoonDirB
    .copy(moonDirA)
    .cross(tempUp);
  if (moonDirB.lengthSq() < 0.0001) moonDirB.set(1, 0, 0);
  moonDirB.normalize();
  moonB.moon.position
    .copy(moonA.moon.position)
    .addScaledVector(moonDirB, 488 + (Math.sin(worldClock * 0.05) * 34))
    .addScaledVector(tempUp, 82.5 + (Math.sin((worldClock * 0.04) + 1.4) * 14));
  // Keep companion moon strictly on its far sky-sphere radius around the camera.
  moonDirB.subVectors(moonB.moon.position, camera.position).normalize();
  moonB.moon.position.copy(camera.position).addScaledVector(moonDirB, moonB.orbitRadius);

  // Twilight-based visibility: moons start fading in at dusk, peak at deep night,
  // and soften into horizon dust as they dip behind distant dunes.
  // sun.intensity range: 1.4 (noon) → 0.88 (sunset) → 0.2 (night).
  const twilightFactor = THREE.MathUtils.clamp((1.0 - sun.intensity) / 0.8, 0, 1);
  const moonPresence = THREE.MathUtils.smoothstep(twilightFactor, 0.05, 0.55);
  const moonVis = moonPresence > 0 ? THREE.MathUtils.lerp(0.25, 1, moonPresence) : 0;
  const horizonFadeA = THREE.MathUtils.smoothstep(moonDirA.y, -0.06, 0.07);
  const horizonFadeB = THREE.MathUtils.smoothstep(moonDirB.y, -0.06, 0.07);
  const moonVisA = moonVis * horizonFadeA;
  const moonVisB = moonVis * horizonFadeB;
  const moonPulseA = 0.92 + (Math.sin(worldClock * 0.35) * 0.04);
  const moonPulseB = 0.90 + (Math.sin((worldClock * 0.55) + 1.7) * 0.06);
  moonA.moon.material.opacity = moonVisA;
  moonB.moon.material.opacity = moonVisB * 0.96;
  moonA.moon.material.emissiveIntensity = moonA.moon.material.userData.fillIntensity * (0.92 + (nightFactor * 0.18));
  moonB.moon.material.emissiveIntensity = moonB.moon.material.userData.fillIntensity * (0.92 + (nightFactor * 0.18));
  moonA.moon.material.userData.lit.value = moonVis;
  moonB.moon.material.userData.lit.value = moonVis;
  moonA.moon.rotation.set(0.08, worldClock * 0.006, -0.05);
  moonB.moon.rotation.set(-0.04, (worldClock * -0.01) + 1.2, 0.12);
  moonA.moon.visible = moonVisA > 0.02;
  moonB.moon.visible = moonVisB > 0.02;
  moonA.glowOuter.position.copy(moonA.moon.position);
  moonA.glowInner.position.copy(moonA.moon.position);
  moonB.glowOuter.position.copy(moonB.moon.position);
  moonB.glowInner.position.copy(moonB.moon.position);
  moonA.glowOuter.material.opacity = moonVisA * 0.34 * moonPulseA;
  moonA.glowInner.material.opacity = moonVisA * 0.2 * moonPulseA;
  moonB.glowOuter.material.opacity = moonVisB * 0.28 * moonPulseB;
  moonB.glowInner.material.opacity = moonVisB * 0.16 * moonPulseB;
  const moonAOuterScale = moonA.size * (3.6 + (Math.sin(worldClock * 0.22) * 0.08));
  const moonAInnerScale = moonA.size * (1.85 + (Math.sin(worldClock * 0.3) * 0.05));
  const moonBOuterScale = moonB.size * (3.4 + (Math.sin((worldClock * 0.28) + 0.8) * 0.08));
  const moonBInnerScale = moonB.size * (1.75 + (Math.sin((worldClock * 0.34) + 1.1) * 0.06));
  moonA.glowOuter.scale.set(moonAOuterScale, moonAOuterScale, 1);
  moonA.glowInner.scale.set(moonAInnerScale, moonAInnerScale, 1);
  moonB.glowOuter.scale.set(moonBOuterScale, moonBOuterScale, 1);
  moonB.glowInner.scale.set(moonBInnerScale, moonBInnerScale, 1);
  const moonAGlowVisible = moonVisA > 0.02;
  const moonBGlowVisible = moonVisB > 0.02;
  moonA.glowOuter.visible = moonAGlowVisible;
  moonA.glowInner.visible = moonAGlowVisible;
  moonB.glowOuter.visible = moonBGlowVisible;
  moonB.glowInner.visible = moonBGlowVisible;

  if (moonA.aura) {
    moonA.aura.position.copy(moonA.moon.position);
    moonA.aura.material.opacity = moonVisA * 0.07 * moonPulseA;
    const moonAAuraScale = moonA.size * (5.6 + (Math.sin(worldClock * 0.18) * 0.12));
    moonA.aura.scale.set(moonAAuraScale, moonAAuraScale, 1);
    moonA.aura.visible = moonAGlowVisible;
  }

  // Moonlight from Krelln fades in with twilight. It never comes from below the dunes:
  // while the moon is low or set, the light holds a shallow angle and dims.
  tempMoonLightDir.copy(moonDirA);
  tempMoonLightDir.y = Math.max(tempMoonLightDir.y, 0.3);
  moonLight.position.copy(player.position).addScaledVector(tempMoonLightDir.normalize(), 240);
  moonLight.target.position.copy(player.position);
  moonLight.target.updateMatrixWorld();
  moonLight.intensity = moonPresence * THREE.MathUtils.lerp(1.7, 3.3, horizonFadeA);
}

function getCycleKeyPair(dayTime) {
  for (let i = 0; i < DAY_NIGHT_KEYS.length - 1; i += 1) {
    const a = DAY_NIGHT_KEYS[i];
    const b = DAY_NIGHT_KEYS[i + 1];
    if (dayTime >= a.t && dayTime <= b.t) {
      return { a, b };
    }
  }
  return { a: DAY_NIGHT_KEYS[0], b: DAY_NIGHT_KEYS[1] };
}

export function formatCycleTime(dayTime) {
  const totalMinutes = Math.floor(((12 + (dayTime * 24)) % 24) * 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
