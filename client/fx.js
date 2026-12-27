// Visual effects for Spice Jam: rippled sand, dust particles, the plated worm, and the
// final colour pass. Rendering only: nothing here touches game rules or network state.
import * as THREE from "three";

// ── Atmosphere ────────────────────────────────────────────────────────────────

// One haze model for everything in the scene. It replaces the renderer's stock fog, so
// sand, rock, worm, players and buildings all sit in the same air: dust is thickest in
// the dune valleys and thins with height, glows warm toward the sun and cools away
// from it. Lit surfaces also pick up a rim of sunlight when seen against the sun.
const ATMOSPHERE_UNIFORMS = {
  atmoSunDir: { value: new THREE.Vector3(0.6, 0.5, 0.2).normalize() },
  atmoSunHaze: { value: new THREE.Color(0xf2b068) },
  atmoShade: { value: new THREE.Color(0x9b7256) },
  atmoRimColor: { value: new THREE.Color(0xffd296) },
  // x: dust density at ground level, y: falloff with height, z: sun glow, w: rim light
  atmoParams: { value: new THREE.Vector4(0.0028, 0.018, 0.72, 0.45) },
};

// Haze colour for a world-space view direction. `base` is the plain horizon colour.
export const ATMOSPHERE_COLOR_GLSL = `
  uniform vec3 atmoSunDir;
  uniform vec3 atmoSunHaze;
  uniform vec3 atmoShade;
  uniform vec4 atmoParams;
  vec3 atmoColor(vec3 dir, vec3 base) {
    float facing = dot(dir, atmoSunDir);
    float toward = pow(max(facing, 0.0), 4.0);
    float away = smoothstep(0.1, 1.0, -facing);
    vec3 c = mix(base, atmoShade, away * 0.75);
    return mix(c, atmoSunHaze, toward * atmoParams.z);
  }`;

export function bindAtmosphere(shader) {
  Object.assign(shader.uniforms, ATMOSPHERE_UNIFORMS);
}

export function installAtmosphere() {
  THREE.ShaderChunk.fog_pars_vertex = `
    #ifdef USE_FOG
      varying vec3 vAtmoView;
    #endif`;
  THREE.ShaderChunk.fog_vertex = `
    #ifdef USE_FOG
      vAtmoView = mvPosition.xyz;
    #endif`;
  THREE.ShaderChunk.fog_pars_fragment = `
    #ifdef USE_FOG
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vAtmoView;
      ${ATMOSPHERE_COLOR_GLSL}
    #endif`;
  THREE.ShaderChunk.fog_fragment = `
    #ifdef USE_FOG
      float atmoDist = length(vAtmoView);
      vec3 atmoDir = (vec4(vAtmoView, 0.0) * viewMatrix).xyz / max(atmoDist, 0.0001);
      // Dust density falls off exponentially with height; integrate it along the ray.
      float atmoSlope = atmoParams.y * atmoDir.y * atmoDist;
      float atmoPath = abs(atmoSlope) > 0.001 ? (1.0 - exp(-atmoSlope)) / atmoSlope : 1.0;
      float atmoDepth = atmoParams.x * exp(-atmoParams.y * max(cameraPosition.y, -40.0)) * atmoDist * atmoPath;
      float fogFactor = 1.0 - exp(-atmoDepth);
      // Everything is gone by the far distance, so nothing pops at the draw limit.
      fogFactor = max(fogFactor, smoothstep(fogFar * 0.7, fogFar, atmoDist));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, atmoColor(atmoDir, fogColor), clamp(fogFactor, 0.0, 1.0));
    #endif`;

  const rim = `
      {
        vec3 atmoV = normalize(vViewPosition);
        vec3 atmoSunV = normalize((viewMatrix * vec4(atmoSunDir, 0.0)).xyz);
        float atmoFres = pow(1.0 - clamp(dot(normal, atmoV), 0.0, 1.0), 2.0);
        float atmoBack = clamp(-dot(atmoV, atmoSunV), 0.0, 1.0);
        float atmoFace = clamp(dot(normal, atmoSunV) * 0.5 + 0.5, 0.0, 1.0);
        outgoingLight += atmoRimColor * (diffuseColor.rgb * 0.6 + 0.4)
          * (atmoParams.w * atmoFres * (0.12 + 0.88 * atmoBack * atmoBack) * atmoFace);
      }
      #include <opaque_fragment>`;
  const LIT = new Set(["MeshStandardMaterial", "MeshPhysicalMaterial", "MeshLambertMaterial", "MeshPhongMaterial"]);
  // Runs for every material that does not define its own hook; those call bindAtmosphere.
  THREE.Material.prototype.onBeforeCompile = function (shader) {
    bindAtmosphere(shader);
    // shaderName is the optional user label. Match the material class for unnamed meshes too.
    if (!LIT.has(this.type) || !shader.fragmentShader.includes("#include <opaque_fragment>")) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 atmoRimColor;\n#ifndef USE_FOG\nuniform vec3 atmoSunDir;\nuniform vec4 atmoParams;\n#endif")
      .replace("#include <opaque_fragment>", rim);
  };

  const day = new THREE.Color();
  function update({ sunDir, sunColor, sunIntensity, fogColor, skyColor }) {
    const u = ATMOSPHERE_UNIFORMS;
    u.atmoSunDir.value.copy(sunDir).normalize();
    const daylight = THREE.MathUtils.clamp((sunIntensity - 0.2) / 0.7, 0, 1)
      * THREE.MathUtils.smoothstep(u.atmoSunDir.value.y, -0.08, 0.1);
    const lowSun = 1 - THREE.MathUtils.smoothstep(u.atmoSunDir.value.y, 0.05, 0.6);
    day.copy(sunColor).multiplyScalar(0.6 + 0.5 * lowSun);
    u.atmoSunHaze.value.copy(fogColor).lerp(day, 0.55).multiplyScalar(1.08 + 0.25 * lowSun);
    u.atmoShade.value.copy(fogColor).lerp(skyColor, 0.28).multiplyScalar(0.76);
    u.atmoParams.value.z = (0.55 + 0.4 * lowSun) * daylight;
    u.atmoParams.value.w = (0.45 + 0.75 * lowSun) * daylight;
    u.atmoRimColor.value.copy(sunColor).multiplyScalar(sunIntensity);
  }
  return { uniforms: ATMOSPHERE_UNIFORMS, update };
}

// ── Sand ──────────────────────────────────────────────────────────────────────

// Wind ripples are computed per pixel from world position, so they stay sharp underfoot
// and need no texture. Each layer fades out before it would alias in the distance.
// The look aims for dry, silky Arrakis sand: faint wind ripples only on the gentle
// windward slopes, glassy slip-faces, fine grain and quartz glints close up, and broad
// colour shifts between pale crests and warmer troughs.
export function createSandMaterial({ detail = 1 } = {}) {
  const uniforms = {
    uGlint: { value: 1 },
    uRippleStrength: { value: 1 },
    uTime: { value: 0 },
    uWind: { value: new THREE.Vector2(0.92, 0.39) }, // unit direction the wind blows toward
    uGust: { value: 0.6 },
  };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  material.userData.uniforms = uniforms;
  material.defines = { SAND_DETAIL: detail };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    bindAtmosphere(shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float aRock;
        attribute float aRidge;
        varying vec3 vSandPos;
        varying float vSandUp;
        varying float vSandRock;
        varying float vSandRidge;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vSandPos = transformed;
        vSandUp = normal.y;
        vSandRock = aRock;
        vSandRidge = aRidge;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uGlint;
        uniform float uRippleStrength;
        uniform float uTime;
        uniform vec2 uWind;
        uniform float uGust;
        varying vec3 vSandPos;
        varying float vSandUp;
        varying float vSandRock;
        varying float vSandRidge;
        float sandHash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float sandNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(sandHash(i), sandHash(i + vec2(1.0, 0.0)), f.x),
            mix(sandHash(i + vec2(0.0, 1.0)), sandHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        // Soft ripple train: a rounded sine rather than sharp crests, faded by its own
        // screen-space footprint so it dissolves before it can alias into moire.
        float sandWave(float phase, float lo, float hi) {
          float fade = 1.0 - smoothstep(lo, hi, fwidth(phase));
          return (0.5 + 0.5 * sin(phase)) * fade;
        }
        vec3 sandPerturb(vec3 surfPos, vec3 surfNorm, vec2 dHdxy) {
          vec3 sigmaX = dFdx(surfPos);
          vec3 sigmaY = dFdy(surfPos);
          vec3 r1 = cross(sigmaY, surfNorm);
          vec3 r2 = cross(surfNorm, sigmaX);
          float det = dot(sigmaX, r1);
          vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
          vec3 bent = abs(det) * surfNorm - grad;
          return dot(bent, bent) > 1e-12 ? normalize(bent) : surfNorm;
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec2 sp = vSandPos.xz;
        float sandDist = length(vViewPosition);
        // Slope of the dune face: 0 flat, ~0.53 on a 32-degree slip-face.
        float sandSlope = sqrt(max(0.0, 1.0 - (vSandUp * vSandUp)));
        float rockFree = 1.0 - smoothstep(0.04, 0.45, vSandRock);
        // Wind ripples only hold on gentle slopes; steep leeward slip-faces are glassy.
        float gentle = 1.0 - smoothstep(0.28, 0.50, sandSlope);
        float sandMask = rockFree * gentle * uRippleStrength;
        float nearFade = 1.0 - smoothstep(35.0, 170.0, sandDist);
        float grainFadeD = 1.0 - smoothstep(6.0, 40.0, sandDist);

        vec2 windSide = vec2(-uWind.y, uWind.x);
        float along = dot(sp, uWind);
        float across = dot(sp, windSide);
        // Bend the ripple lines gently so they wander instead of running straight.
        float warp = (sandNoise(sp * 0.035) * 7.0) + (sandNoise(sp * 0.16 + 17.3) * 2.2)
          + (sandNoise(sp * 0.6 + 4.0) * 0.5);
        // Ripples come in soft patches; elsewhere the sand lies nearly smooth.
        float ripplePatch = mix(0.5, 1.0, smoothstep(0.35, 0.7, sandNoise(sp * 0.02 + 11.0)));
        // Medium wind ripples, ~1.4 m apart, running across the wind.
        float ripple = sandWave((along * 4.4) + warp, 0.35, 1.3);
        // A second, fainter train at a slight angle breaks up any regular banding.
        float ripple2 = sandWave((along * 3.1) + (across * 0.9) - (warp * 0.8) + 2.0, 0.35, 1.3);
        ripple = mix(ripple, ripple * (0.55 + 0.45 * ripple2), 0.6) * ripplePatch;

        // Broad, soft undulation so mid-distance sand is not perfectly flat.
        float swell = (sandNoise(sp * 0.05 + 3.7) * 0.65) + (sandNoise(sp * 0.14 + 8.2) * 0.35);

        // Low amplitude: real ripples are a couple of centimetres tall.
        float rippleHeight = ripple * 0.11 * nearFade;
        #if SAND_DETAIL > 0
          float fineRipple = sandWave((along * 9.5) + (warp * 1.6), 0.3, 1.1);
          rippleHeight += fineRipple * 0.009 * ripplePatch * (1.0 - smoothstep(8.0, 45.0, sandDist));
        #endif
        float sandHeight = (rippleHeight * sandMask) + (swell * 0.05 * rockFree * nearFade);

        // Micro grain: tiny random bumps, only visible within a few metres.
        #if SAND_DETAIL > 0
          vec2 gp = sp * 28.0;
          float gfp = max(fwidth(gp.x), fwidth(gp.y));
          float grainVis = (1.0 - smoothstep(0.25, 0.9, gfp)) * grainFadeD * rockFree;
          float grainH = sandNoise(gp) * 0.006 * grainVis;
          sandHeight += grainH;
        #endif

        // Macro colour: broad warm/pale variation, pale sun-bleached crests, richer
        // golden-ochre in the low ground. Multiplied onto the vertex palette.
        float macro = (sandNoise(sp * 0.0045 + 2.0) * 0.6) + (sandNoise(sp * 0.013 + 9.0) * 0.4);
        float elev = clamp(vSandPos.y / 40.0, 0.0, 1.0);
        vec3 paleGold = vec3(1.10, 1.02, 0.88);
        vec3 warmOchre = vec3(0.95, 0.85, 0.72);
        vec3 macroTint = mix(warmOchre, paleGold, smoothstep(0.22, 0.82, (macro * 0.45) + (elev * 0.55)));
        diffuseColor.rgb *= mix(vec3(1.0), macroTint, rockFree);
        // Subtle sandstone texture on rock-patch terrain aprons so mesas blend naturally.
        float rockTex = 0.86 + (0.28 * sandNoise(sp * 0.65)) * (0.85 + 0.3 * sandNoise(sp * 2.4));
        diffuseColor.rgb *= mix(1.0, rockTex, smoothstep(0.05, 0.6, vSandRock));
        // Ripple shading: lee sides of ripples a touch darker, kept very faint.
        diffuseColor.rgb *= mix(1.0, 0.89 + (ripple * 0.19), sandMask * nearFade);
        diffuseColor.rgb *= mix(1.0, 0.975 + (swell * 0.05), rockFree);
        // Slip-faces are slightly smoother and a touch paler where fresh sand slid down.
        float slip = smoothstep(0.28, 0.55, sandSlope) * rockFree;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.035, 1.02, 0.985), slip * 0.6);

        // Loose sand skimming the surface: pale veils sliding downwind in long streaks.
        float veil = sandNoise(vec2(along * 0.035 - uTime * 0.5, across * 0.06))
          * sandNoise(vec2(along * 0.09 - uTime * 1.1, across * 0.19 + 9.0));
        float streak = sandNoise(vec2(along * 0.11 - uTime * 2.4, across * 0.55));
        float blowing = smoothstep(0.16, 0.5, veil) * (0.35 + (streak * 0.65)) * rockFree * uGust;
        // Stronger near crests and ridges, where wind lifts sand off the top.
        float crestLift = smoothstep(0.55, 0.95, elev);
        diffuseColor.rgb = mix(diffuseColor.rgb, (diffuseColor.rgb * 1.12) + 0.025, blowing * (0.28 + 0.3 * crestLift));`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.8, ripple * sandMask * 0.25);
        roughnessFactor = mix(roughnessFactor, 0.97, slip * 0.5);`)
      .replace("#include <normal_fragment_maps>", `
        normal = sandPerturb(-vViewPosition, normal, vec2(dFdx(sandHeight), dFdy(sandHeight)));`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          // World-space view and sun directions for sparkle and rim.
          vec3 sandV = normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
          vec3 sandL = normalize(atmoSunDir);
          vec3 sandN = inverseTransformDirection(normal, viewMatrix);
          // Quartz micro-sparkle: sparse grains whose facets flash when the half-vector
          // lines up, only in sunlight and only close to the camera.
          #if SAND_DETAIL > 0
            vec2 sg = sp * 42.0;
            float sgf = max(fwidth(sg.x), fwidth(sg.y));
            float sparkVis = (1.0 - smoothstep(0.3, 1.0, sgf)) * (1.0 - smoothstep(5.0, 35.0, sandDist));
            vec2 cell = floor(sg);
            float seed = sandHash(cell);
            float facet = sandHash(cell + 31.7) * 6.2831;
            float tilt = 0.15 + sandHash(cell + 7.1) * 0.85;
            vec3 facetN = normalize(sandN + vec3(cos(facet), (sandHash(cell + 3.3) - 0.5) * 0.9, sin(facet)) * tilt);
            // Only facets that lean back toward the viewer/sun line can flash.
            vec3 Hv = normalize(sandV + sandL);
            float spec = pow(max(dot(facetN, Hv), 0.0), 48.0);
            vec2 sgf2 = fract(sg) - 0.5;
            float pinpoint = 1.0 - smoothstep(0.12, 0.42, length(sgf2));
            float sparkle = step(0.80, seed) * spec * pinpoint * sparkVis * rockFree;
            float sunUp = smoothstep(-0.02, 0.15, sandL.y);
            totalEmissiveRadiance += vec3(1.0, 0.93, 0.78) * sparkle * uGlint * sunUp * 4.5;
          #endif
          // Warm backlit rim along grazing dune edges and razor knife-edge crests.
          float fres = pow(1.0 - clamp(dot(sandN, sandV), 0.0, 1.0), 3.2);
          float back = clamp(dot(-sandV, sandL) * 0.5 + 0.5, 0.0, 1.0);
          float lowSun = 1.0 - smoothstep(0.1, 0.65, sandL.y);
          float rimFade = 1.0 - smoothstep(240.0, 760.0, sandDist);
          float sunLit = smoothstep(-0.08, 0.22, dot(sandN, sandL));
          totalEmissiveRadiance += vec3(1.0, 0.68, 0.36) * diffuseColor.rgb
            * fres * back * back * (0.12 + 0.30 * lowSun) * uGlint * rimFade * rockFree;
          totalEmissiveRadiance += vec3(1.0, 0.66, 0.34) * vSandRidge
            * (0.04 + 0.34 * back * back * back) * (0.35 + 0.65 * sunLit)
            * (0.45 + 0.55 * fres) * uGlint * rimFade * rockFree;
        }`);
  };
  return material;
}

// ── Dust ──────────────────────────────────────────────────────────────────────

// A fixed pool of soft sprites. Callers emit; update() ages them and uploads the buffers.
export function createDustSystem(scene, { capacity = 1400 } = {}) {
  const position = new Float32Array(capacity * 3);
  const velocity = new Float32Array(capacity * 3);
  const sizeAlpha = new Float32Array(capacity * 2);
  const life = new Float32Array(capacity);
  const lifeSpan = new Float32Array(capacity);
  const size0 = new Float32Array(capacity);
  const size1 = new Float32Array(capacity);
  const alpha0 = new Float32Array(capacity);
  const drag = new Float32Array(capacity);
  const lift = new Float32Array(capacity);
  let cursor = 0;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("aSizeAlpha", new THREE.BufferAttribute(sizeAlpha, 2).setUsage(THREE.DynamicDrawUsage));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uColor: { value: new THREE.Color(0xd8b98a) },
        uShade: { value: new THREE.Color(0x8a6a44) },
        uScale: { value: 600 },
      },
    ]),
    vertexShader: `
      attribute vec2 aSizeAlpha;
      uniform float uScale;
      varying float vAlpha;
      varying float vSeed;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float depth = max(0.1, -mvPosition.z);
        gl_PointSize = min(aSizeAlpha.x * uScale / depth, 900.0);
        // Fade sprites that would otherwise fill the screen when the camera is inside them.
        vAlpha = aSizeAlpha.y * smoothstep(1.5, 9.0, depth);
        vSeed = fract(position.x * 0.37 + position.z * 0.53);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uShade;
      varying float vAlpha;
      varying float vSeed;
      #include <fog_pars_fragment>
      void main() {
        vec2 c = (gl_PointCoord - 0.5) * 2.0;
        float d = dot(c, c);
        if (d > 1.0 || vAlpha <= 0.003) discard;
        float soft = (1.0 - d);
        soft *= soft;
        // Lumpy edge and a lit top so a cloud of sprites does not look like discs.
        float lump = 0.82 + 0.18 * sin((c.x * 5.0) + (vSeed * 40.0)) * sin((c.y * 4.0) - (vSeed * 23.0));
        vec3 color = mix(uShade, uColor, clamp(0.55 - (c.y * 0.5), 0.0, 1.0));
        gl_FragColor = vec4(color, soft * lump * vAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 20;
  scene.add(points);

  function emit(x, y, z, vx, vy, vz, opts) {
    const i = cursor;
    cursor = (cursor + 1) % capacity;
    position[i * 3] = x;
    position[(i * 3) + 1] = y;
    position[(i * 3) + 2] = z;
    velocity[i * 3] = vx;
    velocity[(i * 3) + 1] = vy;
    velocity[(i * 3) + 2] = vz;
    life[i] = 0;
    lifeSpan[i] = opts.life ?? 2;
    size0[i] = opts.size ?? 4;
    size1[i] = opts.grow ?? (size0[i] * 2.4);
    alpha0[i] = opts.alpha ?? 0.4;
    drag[i] = opts.drag ?? 1.2;
    lift[i] = opts.gravity ?? 0;
  }

  function update(delta) {
    for (let i = 0; i < capacity; i += 1) {
      const span = lifeSpan[i];
      if (span <= 0) continue;
      life[i] += delta;
      const t = life[i] / span;
      if (t >= 1) {
        lifeSpan[i] = 0;
        sizeAlpha[(i * 2) + 1] = 0;
        continue;
      }
      const decay = Math.exp(-drag[i] * delta);
      const k = i * 3;
      velocity[k] *= decay;
      velocity[k + 1] = (velocity[k + 1] * decay) - (lift[i] * delta);
      velocity[k + 2] *= decay;
      position[k] += velocity[k] * delta;
      position[k + 1] += velocity[k + 1] * delta;
      position[k + 2] += velocity[k + 2] * delta;
      sizeAlpha[i * 2] = size0[i] + ((size1[i] - size0[i]) * (1 - ((1 - t) * (1 - t))));
      // Quick fade-in, long fade-out.
      sizeAlpha[(i * 2) + 1] = alpha0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.aSizeAlpha.needsUpdate = true;
  }

  function setViewport(heightPx, fovDegrees) {
    material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDegrees) * 0.5));
  }

  return { points, material, emit, update, setViewport };
}

// ── Worm ──────────────────────────────────────────────────────────────────────

function makeCanvas(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6D2B79F5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Armour plate: streaks run front to back, with a pale worn lip along the trailing edge.
function createPlateTextures() {
  const width = 512;
  const height = 256;
  const colorCanvas = makeCanvas(width, height);
  const bumpCanvas = makeCanvas(width, height);
  const color = colorCanvas.getContext("2d");
  const bump = bumpCanvas.getContext("2d");
  const rand = seededRandom(0x5A17D);

  const base = color.createLinearGradient(0, 0, 0, height);
  base.addColorStop(0, "#241a13");
  base.addColorStop(0.2, "#54402f");
  base.addColorStop(0.72, "#6b543e");
  base.addColorStop(0.9, "#93785a");
  base.addColorStop(0.97, "#e0caa2");
  base.addColorStop(1, "#f0ddb8");
  color.fillStyle = base;
  color.fillRect(0, 0, width, height);
  bump.fillStyle = "#808080";
  bump.fillRect(0, 0, width, height);

  // Broad blotches so neighbouring plates do not look identical.
  for (let i = 0; i < 40; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const r = 30 + (rand() * 70);
    const blotch = color.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() > 0.5;
    blotch.addColorStop(0, dark ? "rgba(30,20,13,0.28)" : "rgba(168,140,104,0.2)");
    blotch.addColorStop(1, "rgba(0,0,0,0)");
    color.fillStyle = blotch;
    color.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Deep grooves between ridges, then finer scoring.
  const strokes = [
    { count: 46, min: 3.5, max: 9, alpha: 0.5, lightChance: 0.2 },
    { count: 150, min: 0.8, max: 2.2, alpha: 0.24, lightChance: 0.45 },
  ];
  for (const pass of strokes) {
    for (let i = 0; i < pass.count; i += 1) {
      const x = rand() * width;
      const y0 = rand() * height * 0.7;
      const length = (height * 0.25) + (rand() * height * 0.75);
      const w = pass.min + (rand() * (pass.max - pass.min));
      const light = rand() < pass.lightChance;
      const a = pass.alpha * (0.5 + (rand() * 0.5));
      color.strokeStyle = light ? `rgba(206,180,142,${a * 0.7})` : `rgba(18,11,7,${a})`;
      bump.strokeStyle = light ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.3})`;
      const bend = [(rand() - 0.5) * 14, (rand() - 0.5) * 14, (rand() - 0.5) * 10];
      for (const shift of [0, x < 16 ? width : (x > width - 16 ? -width : null)]) {
        if (shift === null) continue;
        for (const ctx of [color, bump]) {
          ctx.lineWidth = w;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x + shift, y0);
          ctx.bezierCurveTo(
            x + shift + bend[0], y0 + (length * 0.33),
            x + shift + bend[1], y0 + (length * 0.66),
            x + shift + bend[2], y0 + length
          );
          ctx.stroke();
        }
      }
    }
  }
  // Growth lines across the plate.
  for (let i = 0; i < 9; i += 1) {
    const y = (height * 0.12) + (rand() * height * 0.7);
    const a = 0.12 + (rand() * 0.2);
    for (const [ctx, style] of [[color, `rgba(20,13,8,${a})`], [bump, `rgba(0,0,0,${a * 1.5})`]]) {
      ctx.strokeStyle = style;
      ctx.lineWidth = 1 + (rand() * 2);
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= width; x += 32) ctx.lineTo(x, y + (Math.sin((x / width) * Math.PI * 2 * 3 + i) * 3));
      ctx.stroke();
    }
  }
  // Chipped trailing edge.
  for (let i = 0; i < 90; i += 1) {
    const x = rand() * width;
    const w = 3 + (rand() * 14);
    const h = 4 + (rand() * 16);
    color.fillStyle = `rgba(52,38,27,${0.25 + (rand() * 0.4)})`;
    color.fillRect(x, height - h, w, h);
    bump.fillStyle = "rgba(0,0,0,0.35)";
    bump.fillRect(x, height - h, w, h);
  }
  const edge = bump.createLinearGradient(0, height * 0.82, 0, height);
  edge.addColorStop(0, "rgba(255,255,255,0)");
  edge.addColorStop(1, "rgba(255,255,255,0.5)");
  bump.fillStyle = edge;
  bump.fillRect(0, height * 0.82, width, height * 0.18);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  for (const texture of [map, bumpMap]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.set(3, 1);
    texture.anisotropy = 4;
  }
  return { map, bumpMap };
}

// Unit plate (radius 1, length 1) around +Y, front at the top. The rear flares into a lip
// that overlaps the plate behind it.
function createPlateGeometry(radialSegments = 40) {
  const profile = [
    [0.8, 0.62], [0.9, 0.42], [0.965, 0.1], [1.0, -0.26], [1.055, -0.45],
    [1.05, -0.5], [0.95, -0.505], [0.86, -0.44],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(profile, radialSegments);
  // Lathe V follows the profile; remap so the texture runs front (0) to lip (1).
  const uv = geometry.attributes.uv;
  const pos = geometry.attributes.position;
  for (let i = 0; i < uv.count; i += 1) {
    uv.setY(i, 1 - THREE.MathUtils.clamp((0.62 - pos.getY(i)) / 1.12, 0, 1));
  }
  geometry.computeVertexNormals();
  return geometry;
}

export function createWormMaterials() {
  const { map, bumpMap } = createPlateTextures();
  const plate = new THREE.MeshStandardMaterial({
    map,
    bumpMap,
    bumpScale: 2.2,
    roughness: 0.86,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const lip = new THREE.MeshStandardMaterial({
    color: 0xa98a66,
    map,
    bumpMap,
    bumpScale: 1.6,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  const throat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const tooth = new THREE.MeshStandardMaterial({
    color: 0xf3e6c8,
    emissive: 0xffc680,
    emissiveIntensity: 0.35,
    roughness: 0.3,
    metalness: 0.05,
  });
  return { plate, lip, throat, tooth };
}

// The breaching head. Built around +Y with the mouth rim near y = 14, matching the offsets
// the breach animation already uses. Returns the handles that animation drives.
export function buildWormMaw({ materials, shadows = true } = {}) {
  const root = new THREE.Group();
  const plateGeometry = createPlateGeometry(48);
  const BODY_RADIUS = 21;
  const PLATE_LENGTH = 11.5;
  const PLATE_STEP = 10.2;
  const PLATE_COUNT = 11;

  const plates = new THREE.InstancedMesh(plateGeometry, materials.plate, PLATE_COUNT);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const rand = seededRandom(0xB0D1);
  for (let i = 0; i < PLATE_COUNT; i += 1) {
    const radius = BODY_RADIUS * (0.97 + (rand() * 0.06)) * (i === 0 ? 0.96 : 1);
    rotation.setFromAxisAngle(up, rand() * Math.PI * 2);
    scale.set(radius, PLATE_LENGTH, radius);
    offset.set(0, 4 - (i * PLATE_STEP), 0);
    plates.setMatrixAt(i, matrix.compose(offset, rotation, scale));
  }
  plates.castShadow = shadows;
  plates.receiveShadow = shadows;
  plates.frustumCulled = false;
  root.add(plates);

  // Mouth rim: flares out of the first plate and rolls over into the throat.
  const rimProfile = [
    [16.4, 2.0], [18.6, 5.0], [20.6, 7.8], [22.6, 10.2], [24.2, 12.8], [24.6, 14.6], [23.8, 16.0],
    [22.2, 16.5], [20.6, 15.8], [19.6, 14.0], [19.1, 12.2],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const rim = new THREE.Mesh(new THREE.LatheGeometry(rimProfile, 56), materials.lip);
  rim.castShadow = shadows;
  rim.receiveShadow = shadows;
  root.add(rim);

  const mawInner = new THREE.Group();
  mawInner.position.y = 13.5;
  root.add(mawInner);

  // Throat funnel, shaded from flesh at the rim to black, with an ember glow at depth.
  const funnelProfile = [
    [19.2, -0.6], [18.2, -4.5], [16.4, -9.5], [14.2, -15.0], [11.8, -21.5], [9.4, -30.0], [7.5, -44.0],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const funnelGeometry = new THREE.LatheGeometry(funnelProfile, 48);
  const funnelPos = funnelGeometry.attributes.position;
  const funnelColors = new Float32Array(funnelPos.count * 3);
  const flesh = new THREE.Color(0x8a4a30);
  const deep = new THREE.Color(0x120604);
  const ember = new THREE.Color(0xff6a1c);
  const tint = new THREE.Color();
  for (let i = 0; i < funnelPos.count; i += 1) {
    const depth = THREE.MathUtils.clamp(-funnelPos.getY(i) / 44, 0, 1);
    tint.copy(flesh).lerp(deep, Math.min(1, depth * 2.1));
    if (depth > 0.6) tint.lerp(ember, (depth - 0.6) * 1.6);
    funnelColors[i * 3] = tint.r;
    funnelColors[(i * 3) + 1] = tint.g;
    funnelColors[(i * 3) + 2] = tint.b;
  }
  funnelGeometry.setAttribute("color", new THREE.BufferAttribute(funnelColors, 3));
  const throat = new THREE.Mesh(funnelGeometry, materials.throat);
  mawInner.add(throat);

  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(8.4, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.1, 0.25), fog: false })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -40;
  mawInner.add(glow);

  // Rings of needle teeth lining the throat, pointing inward and up.
  const toothGeometry = new THREE.ConeGeometry(0.34, 1, 5, 1);
  toothGeometry.translate(0, 0.5, 0);
  const rows = [
    { radius: 18.9, y: -1.4, count: 64, length: 6.4, tilt: 0.55 },
    { radius: 17.4, y: -6.2, count: 56, length: 5.6, tilt: 0.42 },
    { radius: 15.4, y: -11.6, count: 46, length: 5.0, tilt: 0.32 },
    { radius: 13.2, y: -17.4, count: 38, length: 4.4, tilt: 0.24 },
    { radius: 11.0, y: -23.6, count: 30, length: 3.8, tilt: 0.18 },
  ];
  const toothCount = rows.reduce((sum, row) => sum + row.count, 0);
  const teeth = new THREE.InstancedMesh(toothGeometry, materials.tooth, toothCount);
  const direction = new THREE.Vector3();
  let toothIndex = 0;
  for (const row of rows) {
    for (let i = 0; i < row.count; i += 1) {
      const angle = ((i + (rand() * 0.5)) / row.count) * Math.PI * 2;
      const length = row.length * (0.75 + (rand() * 0.5));
      direction.set(-Math.cos(angle), row.tilt + (rand() * 0.2), -Math.sin(angle)).normalize();
      rotation.setFromUnitVectors(up, direction);
      const width = 1 + (rand() * 0.7);
      scale.set(width, length, width);
      offset.set(Math.cos(angle) * row.radius, row.y, Math.sin(angle) * row.radius);
      teeth.setMatrixAt(toothIndex, matrix.compose(offset, rotation, scale));
      toothIndex += 1;
    }
  }
  teeth.frustumCulled = false;
  mawInner.add(teeth);

  // Three mouth flaps hinged on the rim. Closed they meet over the throat.
  const RIM_RADIUS = 22.6;
  const FLAP_LENGTH = 27;
  const across = 14;
  const along = 12;
  const flapPositions = [];
  const flapUvs = [];
  const flapIndex = [];
  for (let j = 0; j <= along; j += 1) {
    const v = j / along;
    const taper = 1 - (Math.pow(v, 1.35) * 0.9);
    for (let i = 0; i <= across; i += 1) {
      const u = (i / across) * 2 - 1;
      const phi = u * (Math.PI / 3) * 0.985;
      flapPositions.push(
        RIM_RADIUS * Math.sin(phi) * taper,
        FLAP_LENGTH * v,
        (-RIM_RADIUS * (1 - Math.cos(phi)) * taper) - (5.5 * v * v)
      );
      flapUvs.push((u * 0.5 + 0.5) * 0.6, 0.12 + (v * 0.86));
    }
  }
  for (let j = 0; j < along; j += 1) {
    for (let i = 0; i < across; i += 1) {
      const a = (j * (across + 1)) + i;
      const b = a + 1;
      const c = a + across + 1;
      const d = c + 1;
      flapIndex.push(a, b, c, b, d, c);
    }
  }
  const flapGeometry = new THREE.BufferGeometry();
  flapGeometry.setAttribute("position", new THREE.Float32BufferAttribute(flapPositions, 3));
  flapGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(flapUvs, 2));
  flapGeometry.setIndex(flapIndex);
  flapGeometry.computeVertexNormals();

  const lobePivots = [];
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.order = "YXZ";
    pivot.position.set(Math.cos(angle) * RIM_RADIUS, 15.2, Math.sin(angle) * RIM_RADIUS);
    pivot.rotation.y = (Math.PI / 2) - angle;
    const flap = new THREE.Mesh(flapGeometry, materials.plate);
    flap.castShadow = shadows;
    flap.receiveShadow = shadows;
    pivot.add(flap);
    root.add(pivot);
    lobePivots.push(pivot);
  }

  return { root, mawInner, throat, lobePivots, glow };
}

// Flap hinge angle for an "open amount" (about 0.3 closed to 1.2 wide open).
export function wormFlapAngle(openAmount) {
  const t = THREE.MathUtils.smoothstep(openAmount, 0.3, 1.15);
  return THREE.MathUtils.lerp(-1.0, 0.42, t);
}

// The worm travelling under the dunes: a chain of plates that follows the head's path and
// arcs in and out of the sand. Purely a rendering of a position the game already tracks.
export function createWormBody(scene, { materials, groundHeight, shadows = true, segments = 20 } = {}) {
  const RADIUS = 10.5;
  const SPACING = 7.6;
  const TRAIL_STEP = 2;
  const trailCapacity = Math.ceil(((segments + 2) * SPACING) / TRAIL_STEP) + 8;
  const trail = []; // newest first: {x, z}
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const plates = new THREE.InstancedMesh(createPlateGeometry(28), materials.plate, segments);
  const plateTint = new THREE.Color();
  for (let i = 0; i < segments; i++) plates.setColorAt(i, plateTint);
  plates.castShadow = shadows;
  plates.receiveShadow = shadows;
  plates.frustumCulled = false;
  plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(plates);

  // Solid dark flesh inside the plates, so a gap between plates on a tight turn (or a
  // camera that dips inside) shows a body rather than an empty shell.
  const core = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 16, 10),
    new THREE.MeshStandardMaterial({ color: 0x24170f, roughness: 1, metalness: 0 }),
    segments
  );
  core.frustumCulled = false;
  core.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(core);

  // Blunt snout that closes the front plate.
  const snoutGeometry = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const snout = new THREE.Mesh(snoutGeometry, materials.lip);
  snout.castShadow = shadows;
  group.add(snout);

  const head = new THREE.Vector3();
  const heading = new THREE.Vector3(1, 0, 0);
  let initialized = false;
  let surfaced = 0; // 0 = fully under the sand, 1 = riding at the surface
  let time = 0;

  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const points = Array.from({ length: segments + 1 }, () => new THREE.Vector3());
  const surfacePoints = []; // where plates cut the sand, for dust

  function resetTrail(x, z, dirX, dirZ) {
    trail.length = 0;
    for (let i = 0; i < trailCapacity; i += 1) {
      trail.push({ x: x - (dirX * TRAIL_STEP * i), z: z - (dirZ * TRAIL_STEP * i) });
    }
    head.set(x, 0, z);
    initialized = true;
  }

  function sampleTrail(distance, out) {
    const f = distance / TRAIL_STEP;
    const i = Math.min(trail.length - 2, Math.floor(f));
    const t = Math.min(1, f - i);
    const a = trail[i];
    const b = trail[i + 1];
    out.x = a.x + ((b.x - a.x) * t);
    out.z = a.z + ((b.z - a.z) * t);
    return out;
  }

  // target: {x, z} of the worm, velocity: {x, z}; show: whether it should be at the surface.
  function update(delta, target, velocity, show, mountable = false) {
    time += delta;
    surfaced = THREE.MathUtils.damp(surfaced, show ? 1 : 0, show ? 3.2 : 2.4, delta);
    surfacePoints.length = 0;
    if (!show && surfaced < 0.02) {
      group.visible = false;
      initialized = false;
      return surfacePoints;
    }

    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 0.5) heading.set(velocity.x / speed, 0, velocity.z / speed);
    const jump = Math.hypot(target.x - head.x, target.z - head.z);
    if (!initialized || jump > 90) {
      resetTrail(target.x, target.z, heading.x, heading.z);
    } else {
      // Network updates arrive in steps; ease toward them so the body glides.
      const ease = 1 - Math.exp(-7 * delta);
      head.x += (target.x - head.x) * ease;
      head.z += (target.z - head.z) * ease;
      let guard = 0;
      while (guard < 40) {
        const lead = trail[0];
        const dx = head.x - lead.x;
        const dz = head.z - lead.z;
        const dist = Math.hypot(dx, dz);
        if (dist < TRAIL_STEP) break;
        trail.unshift({ x: lead.x + ((dx / dist) * TRAIL_STEP), z: lead.z + ((dz / dist) * TRAIL_STEP) });
        if (trail.length > trailCapacity) trail.pop();
        guard += 1;
      }
    }
    group.visible = true;

    const lead = trail[0];
    const partial = Math.hypot(head.x - lead.x, head.z - lead.z);
    for (let i = 0; i <= segments; i += 1) {
      const p = points[i];
      const arc = i * SPACING;
      if (arc <= partial) {
        const t = partial > 0.001 ? 1 - (arc / partial) : 1;
        p.x = lead.x + ((head.x - lead.x) * t);
        p.z = lead.z + ((head.z - lead.z) * t);
      } else {
        sampleTrail(arc - partial, p);
      }
      // Body radius: full through the middle, tapering over the tail.
      const tail = THREE.MathUtils.clamp((segments - i) / 6, 0.34, 1);
      const wave = Math.sin((arc * 0.052) - (time * 1.9));
      const ride = (i === 0 ? -0.18 : -0.5 + (wave * 0.52)) * RADIUS * tail;
      p.y = groundHeight(p.x, p.z) + ride - ((1 - surfaced) * RADIUS * 2.6);
    }

    for (let i = 0; i < segments; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      tangent.subVectors(a, b);
      if (tangent.lengthSq() < 0.0001) tangent.copy(heading);
      tangent.normalize();
      rotation.setFromUnitVectors(up, tangent);
      const tail = THREE.MathUtils.clamp((segments - i) / 6, 0.34, 1);
      const girth = RADIUS * tail * (i === 0 ? 0.9 : 1) * (1 + (0.03 * Math.sin(i * 1.7)));
      scale.set(girth, SPACING * 1.13, girth);
      centre.copy(a).lerp(b, 0.5);
      plates.setMatrixAt(i, matrix.compose(centre, rotation, scale));
      scale.set(girth * 0.86, SPACING * 0.95, girth * 0.86);
      core.setMatrixAt(i, matrix.compose(centre, rotation, scale));
      if (i === 0) {
        snout.position.copy(a).addScaledVector(tangent, SPACING * 0.14);
        snout.quaternion.copy(rotation);
        snout.scale.set(girth * 0.84, girth * 0.62, girth * 0.84);
      }
      const ground = groundHeight(centre.x, centre.z);
      const top = centre.y + girth;
      if (top > ground + 0.6 && centre.y - girth < ground) {
        surfacePoints.push({ x: centre.x, y: ground, z: centre.z, girth, exposure: Math.min(1, (top - ground) / girth) });
      }
    }
    // Highlight the crown a rider can grab without another mesh or draw call.
    const glint = mountable ? 0.75 + 0.25 * Math.sin(time * 7) : 0;
    plates.setColorAt(1, plateTint.setRGB(1 + 3 * glint, 1 + 1.6 * glint, 1));
    plates.instanceColor.needsUpdate = true;
    plates.instanceMatrix.needsUpdate = true;
    core.instanceMatrix.needsUpdate = true;
    return surfacePoints;
  }

  // Where a rider stands: on the crown of the body just behind the head.
  function riderPoint(out) {
    const p = points[1];
    return out.set(p.x, p.y + (RADIUS * 0.97), p.z);
  }

  // Height of the body's upper surface over (x, z), or -Infinity where the worm is not.
  function topAt(x, z) {
    if (!group.visible) return -Infinity;
    let top = -Infinity;
    const reach = RADIUS * 1.25;
    for (let i = 0; i <= segments; i += 1) {
      const p = points[i];
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < reach) top = Math.max(top, p.y + RADIUS);
    }
    return top;
  }

  // Flat distance from (x, z) to the nearest part of the body, or Infinity when it is under the sand.
  function distanceTo(x, z) {
    if (!group.visible || surfaced < 0.3) return Infinity;
    let best = Infinity;
    for (let i = 0; i <= segments; i += 1) {
      best = Math.min(best, Math.hypot(points[i].x - x, points[i].z - z));
    }
    return best;
  }

  return { group, update, heading, riderPoint, topAt, distanceTo, get surfaced() { return surfaced; } };
}

// ── Final colour pass ─────────────────────────────────────────────────────────

// Renders the scene to an HDR target, adds a soft glow from the brightest areas, then
// grades and tone-maps to the screen. Falls back to a direct render if setup fails.
export function createPostFX(renderer, { samples = 4 } = {}) {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const sceneTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples,
    depthBuffer: true,
  });
  const makeBlurTarget = () => new THREE.WebGLRenderTarget(
    Math.max(2, size.x >> 2), Math.max(2, size.y >> 2),
    { type: THREE.HalfFloatType, depthBuffer: false }
  );
  const blurA = makeBlurTarget();
  const blurB = makeBlurTarget();

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  quadScene.add(quad);
  const vertexShader = `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

  const brightMaterial = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: null }, uThreshold: { value: 1.0 } },
    vertexShader,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform float uThreshold;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tScene, vUv).rgb;
        // One bad pixel would otherwise smear into a block once blurred.
        if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
        c = min(c, vec3(40.0));
        float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(c * smoothstep(uThreshold, uThreshold + 1.2, luma), 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const blurMaterial = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null }, uStep: { value: new THREE.Vector2() } },
    vertexShader,
    fragmentShader: `
      uniform sampler2D tInput;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 0.227;
        c += (texture2D(tInput, vUv + uStep * 1.385).rgb + texture2D(tInput, vUv - uStep * 1.385).rgb) * 0.316;
        c += (texture2D(tInput, vUv + uStep * 3.231).rgb + texture2D(tInput, vUv - uStep * 3.231).rgb) * 0.070;
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const finalMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: sceneTarget.texture },
      tGlow: { value: blurA.texture },
      uGlow: { value: 0.5 },
      uTime: { value: 0 },
      uWarmth: { value: 1 },
    },
    vertexShader,
    fragmentShader: `
      uniform sampler2D tScene;
      uniform sampler2D tGlow;
      uniform float uGlow;
      uniform float uTime;
      uniform float uWarmth;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tScene, vUv).rgb;
        if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
        c += texture2D(tGlow, vUv).rgb * uGlow;
        // Sun-bleached grade: lift shadows toward umber, pull highlights toward cream.
        float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
        vec3 graded = mix(vec3(luma), c, 1.08);
        graded *= mix(vec3(1.0), vec3(1.05, 1.0, 0.92), uWarmth);
        graded += vec3(0.012, 0.007, 0.002) * uWarmth * (1.0 - smoothstep(0.0, 0.3, luma));
        vec2 v = vUv - 0.5;
        graded *= 1.0 - (dot(v, v) * 0.55);
        gl_FragColor = vec4(graded, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float grain = fract(sin(dot(gl_FragCoord.xy + uTime * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
        gl_FragColor.rgb += (grain - 0.5) * 0.018;
      }`,
    depthTest: false,
    depthWrite: false,
  });

  function setSize() {
    renderer.getDrawingBufferSize(size);
    sceneTarget.setSize(size.x, size.y);
    blurA.setSize(Math.max(2, size.x >> 2), Math.max(2, size.y >> 2));
    blurB.setSize(Math.max(2, size.x >> 2), Math.max(2, size.y >> 2));
  }

  function pass(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCamera);
  }

  function render(scene, camera, time = 0) {
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);

    brightMaterial.uniforms.tScene.value = sceneTarget.texture;
    pass(brightMaterial, blurA);
    for (let i = 0; i < 2; i += 1) {
      const spread = i + 1;
      blurMaterial.uniforms.tInput.value = blurA.texture;
      blurMaterial.uniforms.uStep.value.set(spread / blurA.width, 0);
      pass(blurMaterial, blurB);
      blurMaterial.uniforms.tInput.value = blurB.texture;
      blurMaterial.uniforms.uStep.value.set(0, spread / blurA.height);
      pass(blurMaterial, blurA);
    }
    finalMaterial.uniforms.uTime.value = time % 100;
    pass(finalMaterial, null);
  }

  return { render, setSize, uniforms: finalMaterial.uniforms };
}

// ── Footprints ────────────────────────────────────────────────────────────────

// Prints darken the sand beneath them and fade as the wind fills them in.
export function createFootprints(scene, { capacity = 180, life = 28 } = {}) {
  const geometry = new THREE.CircleGeometry(1, 12);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    blending: THREE.MultiplyBlending,
    premultipliedAlpha: true,
    depthWrite: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  const white = new THREE.Color(1, 1, 1);
  const tint = new THREE.Color();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const born = new Float32Array(capacity).fill(-Infinity);
  for (let i = 0; i < capacity; i += 1) {
    mesh.setMatrixAt(i, hidden);
    mesh.setColorAt(i, white);
  }
  scene.add(mesh);

  const matrix = new THREE.Matrix4();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(0.36, 1, 0.66);
  const rotation = new THREE.Quaternion();
  let cursor = 0;
  let clock = 0;

  // normal: unit ground normal at the print; heading: unit travel direction (x, z).
  function add(x, y, z, normal, headingX, headingZ) {
    up.copy(normal);
    forward.set(headingX, 0, headingZ);
    right.crossVectors(up, forward).normalize();
    forward.crossVectors(right, up).normalize();
    matrix.makeBasis(right, up, forward);
    rotation.setFromRotationMatrix(matrix);
    position.set(x, y, z).addScaledVector(up, 0.05);
    mesh.setMatrixAt(cursor, matrix.compose(position, rotation, scale));
    born[cursor] = clock;
    cursor = (cursor + 1) % capacity;
    mesh.instanceMatrix.needsUpdate = true;
  }

  function update(delta) {
    clock += delta;
    for (let i = 0; i < capacity; i += 1) {
      const age = (clock - born[i]) / life;
      if (age >= 1) {
        if (born[i] !== -Infinity) {
          born[i] = -Infinity;
          mesh.setMatrixAt(i, hidden);
          mesh.instanceMatrix.needsUpdate = true;
        }
        continue;
      }
      const depth = 0.42 * (1 - age) * (1 - age);
      mesh.setColorAt(i, tint.setRGB(1 - depth, 1 - (depth * 1.05), 1 - (depth * 1.15)));
    }
    mesh.instanceColor.needsUpdate = true;
  }

  return { mesh, add, update };
}
