// The server/solo simulation supplies the two possible origins and their yields.
// The pressure front, sound and clouds are presentation only.
import * as THREE from "three";

const { smoothstep, randFloat: rand } = THREE.MathUtils;
const TAU = Math.PI * 2;
const WAVE_SPEED = 390;
const MAX_BLASTS = 8;

// Each lobe rolls with the column in 3D. Advect the noise up its face, using
// the same field to break up the silhouette, shadow the folds and expose fire.
function billowMaterial(noise) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uNoise: { value: noise }, daylight: { value: 1 },
    },
    vertexShader: `
      #include <fog_pars_vertex>
      varying vec2 vLocal;
      varying vec3 vFire;
      void main() {
        vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
        mvPosition.xy += position.xy * vec2(instanceMatrix[0].x, instanceMatrix[1].y);
        vLocal = uv * 2.0 - 1.0;
        vFire = instanceColor; // heat, opacity, turbulence phase
        vFire.y *= smoothstep(2.0, instanceMatrix[0].x * 0.48 + 3.0, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform sampler2D uNoise;
      uniform float daylight;
      varying vec2 vLocal;
      varying vec3 vFire;
      void main() {
        vec2 p = vLocal;
        float r2 = dot(p, p);
        if (r2 > 1.0 || vFire.y < 0.002) discard;
        vec2 q = p * 0.021 + vec2(floor(vFire.z) * 0.173, -vFire.z);
        vec2 curl = vec2(texture2D(uNoise, q).r, texture2D(uNoise, q + 0.37).r) - 0.5;
        q += curl * 0.006;
        float n = 0.44 * texture2D(uNoise, q * 1.25).r
                + 0.29 * texture2D(uNoise, q * 2.9).r
                + 0.17 * texture2D(uNoise, q * 6.7).r
                + 0.10 * texture2D(uNoise, q * 15.4).r;
        float density = 0.59 - r2 + 1.48 * (n - 0.5);
        float alpha = smoothstep(-0.14, 0.37, density) * (1.0 - smoothstep(0.62, 1.0, r2));
        vec3 normal = normalize(vec3(p + curl * 0.74, sqrt(1.0 - r2)));
        #ifdef USE_FOG
          vec3 light = mat3(viewMatrix) * atmoSunDir;
        #else
          vec3 light = vec3(0.0, 1.0, 0.0);
        #endif
        float top = clamp(dot(normal, light) * 0.46 + normal.y * 0.32 + n - 0.24, 0.0, 1.0);
        vec3 soot = mix(vec3(0.027, 0.017, 0.014), vec3(0.32, 0.24, 0.175), top * top);
        soot *= daylight * (0.36 + 1.22 * n);
        float h = vFire.x * max(0.0, 0.62 + 2.7 * (n - 0.5) + 0.38 * density - 0.23 * p.y);
        vec3 fire = mix(vec3(0.38, 0.018, 0.002), vec3(4.5, 0.51, 0.016), smoothstep(0.28, 0.74, h));
        fire += vec3(6.0, 4.2, 0.8) * smoothstep(0.70, 1.25, h);
        fire += vec3(9.0, 10.0, 11.0) * smoothstep(1.12, 2.1, h);
        gl_FragColor = vec4(mix(soot, fire, smoothstep(0.13, 0.46, h)), vFire.y * alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

// A shell viewed almost edge-on briefly catches the light. Depth testing
// lets a ridge occlude the wave until the front actually sweeps past it.
function pressureMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vView;
      varying vec3 vNormal;
      varying float vStrength;
      void main() {
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        vNormal = normalMatrix * normal;
        vStrength = instanceColor.r;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vView;
      varying vec3 vNormal;
      varying float vStrength;
      void main() {
        float edge = 1.0 - max(0.0, dot(normalize(vView), normalize(vNormal)));
        float shell = 0.6 * pow(edge, 4.0) + 0.4 * pow(edge, 15.0);
        gl_FragColor = vec4(1.0, 0.91, 0.73, shell * vStrength);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function makeGlow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [r, a] of [[0, 1], [0.16, 0.78], [0.36, 0.32], [0.68, 0.058], [1, 0]]) {
    gradient.addColorStop(r, `rgba(255,255,255,${a})`);
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function createAtomicFX({ scene, camera, sun, noise, dustFX, groundAt, craftFX, sound, flash, mobile, duration }) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const blasts = [], visible = [];
  let next = 0, active = false;
  const crown = mobile ? 16 : 30, stem = mobile ? 12 : 24;
  const matrix = new THREE.Matrix4(), color = new THREE.Color(), forward = new THREE.Vector3();
  const glowMap = makeGlow();

  function batch(name, geometry, material, capacity, order) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.renderOrder = order;
    mesh.visible = mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  }

  const clouds = batch("Holtzman cloud", new THREE.PlaneGeometry(), billowMaterial(noise),
    MAX_BLASTS * (2 * crown + stem), 23);
  const fronts = batch("Holtzman wave", new THREE.SphereGeometry(1, 64, 40), pressureMaterial(), MAX_BLASTS, 25);

  function createBlast() {
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    glow.name = "Holtzman glare";
    glow.renderOrder = 24;
    scene.add(glow);
    const parts = Array.from({ length: 2 * crown + stem }, () => ({
      position: new THREE.Vector3(), angle: rand(0, TAU), seed: Math.floor(rand(0, 128)),
      size: rand(0.78, 1.23), jitter: rand(-1, 1),
    }));
    return { glow, parts, origin: new THREE.Vector3(), age: duration };
  }

  function burst(points, listener) {
    let loudest = null;
    for (const point of points) {
      const fx = blasts[next] ??= createBlast();
      next = (next + 1) % MAX_BLASTS;
      active = true;
      const distance = listener.distanceTo(point);
      fx.origin.copy(point);
      fx.scale = point.scale;
      fx.age = 0;
      fx.arrival = distance / WAVE_SPEED;
      fx.strength = 1 - smoothstep(distance / point.scale, 35, 920);
      fx.pressure = false;
      fx.height = Math.max(0, point.y - groundAt(point.x, point.z));
      fx.dustStep = 1;
      if (!loudest || fx.strength > loudest.strength) loudest = fx;
    }
    // Both ends of a beam can erupt, but their overlapping reports would clip.
    if (loudest) loudest.pressure = true;
    return loudest?.strength ?? 0;
  }

  function kickSand(fx, radius) {
    if (fx.height > 60 * fx.scale) return;
    const count = mobile ? 20 : 40;
    while (fx.dustStep <= 6) {
      const r = fx.dustStep * 23 * fx.scale;
      if (Math.hypot(fx.height, r) > radius) break;
      const strength = (1 - fx.height / (60 * fx.scale)) * (1 - fx.dustStep / 8);
      for (let i = 0; i < count; i++) {
        const angle = TAU * (i + rand(-0.4, 0.4)) / count;
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const x = fx.origin.x + r * dx, z = fx.origin.z + r * dz;
        const speed = rand(35, 66) * fx.scale;
        dustFX.emit(x, groundAt(x, z) + 1, z, dx * speed, rand(6, 17) * fx.scale, dz * speed,
          { size: 11 * fx.scale, grow: 48 * fx.scale, alpha: strength, life: rand(2.5, 4.5), drag: 1.4, gravity: 2 });
      }
      fx.dustStep++;
    }
  }

  function billows(fx) {
    const { age: t, scale, parts, origin } = fx;
    const bloom = 1 - Math.exp(-6.5 * t);
    const roll = 1 - Math.exp(-0.47 * t);
    const rise = 118 * (1 - Math.exp(-0.24 * t));
    const cap = 20 * bloom + 36 * roll + 1.5 * t;
    const heat = 2.9 * Math.exp(-5.0 * t) + 1.24 * Math.exp(-0.40 * t);
    const drift = 2.2 * t;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], j = p.jitter;
      let angle, r, y, width, height, temperature;
      if (i < crown) {
        // Outer torus: overturn from above, then curl under the crown.
        angle = TAU * i / crown + 0.09 * j + 0.11 * t;
        const curl = roll * 3.2 + p.size * 1.7 + j * 1.6;
        r = cap * (0.65 + 0.25 * roll + 0.15 * Math.sin(curl) + j * 0.10);
        y = rise + cap * (0.15 * Math.cos(curl) + j * 0.09);
        width = (29 * bloom + 12 * roll + t) * p.size;
        height = width * (1.1 - 0.34 * roll);
        temperature = heat * (0.98 + j * 0.31);
      } else if (i < 2 * crown) {
        // Fill the dome with smaller bubbles fed by hotter gas from below.
        angle = p.angle + 0.06 * t;
        r = cap * (0.08 + 0.53 * (i % crown) / crown);
        y = rise + cap * (0.19 + j * 0.12);
        width = (34 * bloom + 6 * roll + t) * p.size;
        height = width * (1 - 0.23 * roll);
        temperature = heat * (0.89 - j * 0.35);
      } else {
        const f = (i - 2 * crown) / stem;
        angle = p.angle + 0.42 * t;
        r = (4 + 8 * (f - 0.5) ** 2) * (1.3 + j) * roll;
        y = rise * (0.95 * f + 0.08 * j) + (fx.height > 45 * scale ? 3 * t : 0);
        width = ((19 + 55 * (f - 0.45) ** 2) * bloom + t * 0.8) * p.size;
        height = width * 1.38;
        temperature = heat * (0.45 + 1.05 * f + 0.2 * j);
      }
      p.position.set(Math.cos(angle) * r + drift * y / 120, y, Math.sin(angle) * r);
      p.position.multiplyScalar(scale).add(origin);
      p.width = width * scale;
      p.height = height * scale;
      p.heat = temperature;
      p.alpha = 1 - smoothstep(t, duration * (0.43 + 0.17 * j), duration - p.size + 0.77);
      p.phase = p.seed + 0.009 * t / p.size;
      p.depth = forward.dot(p.position);
      visible.push(p);
    }
    const glow = fx.glow;
    glow.visible = t < 2.6;
    if (glow.visible) {
      glow.position.copy(origin);
      glow.position.y += rise * scale;
      glow.scale.setScalar((185 + 110 * roll) * scale);
      glow.material.color.setRGB(1, 0.32 + 0.65 * Math.exp(-4 * t), 0.055 + 0.93 * Math.exp(-7 * t));
      glow.material.opacity = 1.8 * Math.exp(-2.4 * t);
      craftFX.flash(glow.position, 42000 * scale ** 1.7 * Math.exp(-2.15 * t), 270 * scale);
    }
  }

  function update(delta) {
    if (!active) return;
    active = false;
    let glare = 0;
    fronts.count = 0;
    visible.length = 0;
    camera.getWorldDirection(forward);
    const eyeDepth = forward.dot(camera.position);
    for (const fx of blasts) {
      if (fx.age >= duration) continue;
      fx.age += delta;
      if (fx.age >= duration) {
        fx.glow.visible = false;
        continue;
      }
      active = true;
      if (fx.pressure && fx.age >= fx.arrival) {
        fx.pressure = false;
        sound.play(fx.strength, fx.scale);
        craftFX.shock(1.2 * fx.strength);
      }
      const radius = WAVE_SPEED * fx.age;
      kickSand(fx, radius);
      const opacity = 0.92 * (1 - smoothstep(radius / fx.scale, 20, 410));
      if (opacity > 0 && camera.position.distanceTo(fx.origin) > radius) {
        matrix.makeScale(radius, radius, radius).setPosition(fx.origin);
        fronts.setMatrixAt(fronts.count, matrix);
        fronts.setColorAt(fronts.count++, color.setRGB(opacity, 0, 0));
      }
      billows(fx);
      const facing = forward.dot(fx.origin) - eyeDepth;
      const exposure = smoothstep(facing / fx.scale, -22, 40);
      glare = Math.max(glare, fx.strength * (0.22 + 0.45 * exposure) * Math.exp(-5.6 * fx.age));
    }
    flash.style.opacity = (glare * (reduced ? 0.18 : 1)).toFixed(3);
    clouds.material.uniforms.daylight.value = 0.12 + 0.88 * smoothstep(sun.intensity, 0, 2.4);
    clouds.count = 0;
    visible.sort((a, b) => b.depth - a.depth);
    for (const p of visible) {
      matrix.makeScale(p.width, p.height, 1).setPosition(p.position);
      clouds.setMatrixAt(clouds.count, matrix);
      clouds.setColorAt(clouds.count++, color.setRGB(p.heat, p.alpha, p.phase));
    }
    for (const mesh of [clouds, fronts]) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
  }

  return { burst, update };
}
