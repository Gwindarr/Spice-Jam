// Visual effects for Spice Jam: rippled sand, dust particles, the plated worm, and the
// final colour pass. Rendering only: nothing here touches game rules or network state.
import * as THREE from "three";
import { wallMaterial } from "../world/arrakis/wall-material.js";
import { wakeUniforms, wakeShader } from "../worms/sand-wake.js";
import { createSandTextures } from "../world/arrakis/sand-texture.js";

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
      #ifdef FOG_EXP2
        uniform float fogDensity;
      #endif
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vAtmoView;
      ${ATMOSPHERE_COLOR_GLSL}
    #endif`;
  THREE.ShaderChunk.fog_fragment = `
    #if defined(USE_FOG) && defined(FOG_EXP2)
      // Non-desert scenes use ordinary exponential mist or underwater haze.
      float opticalDepth = fogDensity * length(vAtmoView);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-opticalDepth * opticalDepth));
    #elif defined(USE_FOG)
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

export function createSandMaterial({ detail = 1 } = {}) {
  const { ripple, noise } = createSandTextures();
  const uniforms = {
    ...wakeUniforms,
    uSietch: { value: new THREE.Vector3(1e6, 0, 0) },
    uSietchOpen: { value: new THREE.Vector2(0, 0) }, // how far each door seal has slid aside
    uRippleMap: { value: ripple },
    uNoise: { value: noise },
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
        ${wakeShader}
        attribute float aRock;
        attribute vec4 aRegion;
        attribute float aRidge;
        varying float vSandRidge;
        varying vec3 vSandPos;
        varying vec3 vSandNormal;
        varying vec4 vRegion;
        varying float vSandRock;`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>
        vec3 swell = wormSwell(position.xz, aRock);
        objectNormal.xz -= swell.yz * objectNormal.y;
        objectNormal = normalize(objectNormal);`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        transformed.y += swell.x;
        vSandPos = transformed;
        vSandNormal = objectNormal;
        vRegion = aRegion;
        vSandRidge = aRidge;
        vSandRock = aRock;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform vec3 uSietch;
        uniform vec2 uSietchOpen;
        uniform float uGlint;
        uniform float uRippleStrength;
        uniform float uTime;
        uniform vec2 uWind;
        uniform float uGust;
        uniform sampler2D uRippleMap;
        uniform sampler2D uNoise;
        #ifndef USE_FOG
          uniform vec3 atmoSunDir;
        #endif
        varying vec3 vSandPos;
        varying vec3 vSandNormal;
        varying vec4 vRegion;
        varying float vSandRock;
        varying float vSandRidge;

        // Irregular polygon edges for salt crust and fractured rock.
        float cellEdges(vec2 point) {
          vec2 cell = floor(point);
          vec2 f = fract(point);
          float nearest = 8.0, second = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 offset = vec2(float(i), float(j));
              vec2 key = (cell + offset + 0.5) / 128.0;
              vec2 jitter = vec2(textureLod(uNoise, key, 0.0).r, textureLod(uNoise, key + 0.25, 0.0).r);
              vec2 delta = offset + 0.2 + jitter * 0.6 - f;
              float d = dot(delta, delta);
              second = min(second, max(nearest, d));
              nearest = min(nearest, d);
            }
          }
          return 1.0 - smoothstep(0.004, 0.069, second - nearest);
        }

        // Fade the last portion of the sun's local shadow projection. Otherwise
        // a distant dune's shadow ends abruptly at the edge of the map in flight.
        float sandShadowCoverage(vec4 coord) {
          vec3 edge = abs(coord.xyz / coord.w - 0.5);
          return 1.0 - smoothstep(0.36, 0.5, max(max(edge.x, edge.y), edge.z));
        }
        // Low-frequency value noise for warping and gusts.
        float sandNoise(vec2 p) {
          vec2 f = fract(p);
          vec2 cell = floor(p) + f * f * (3.0 - 2.0 * f);
          return textureLod(uNoise, (cell + 0.5) / 128.0, 0.0).r;
        }
        ${wallMaterial}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Cut only the two mouths. The heightfield above is the roof.
        vec3 cave = vSandPos - uSietch;
        // Each cleft narrows towards its top, and the lookout slit is a thin dark line.
        // The rock face itself is each door. Shut, only a hairline seam shows; the face
        // opens as the seal slides aside. The lookout slit is a thin dark line.
        vec2 doorAt = cave.x > 30.0 ? vec2(-34.0, -84.0) : vec2(0.0, 0.0);
        float doorOpen = cave.x > 30.0 ? uSietchOpen.y : uSietchOpen.x;
        vec2 door = vec2(abs(cave.z - doorAt.x), cave.y - doorAt.y);
        float jamb = 2.1 - 0.15 * max(0.0, door.y);
        bool inDoor = door.x < jamb && door.y > 0.12 && door.y < 6.8 &&
          (cave.x > 30.0 ? cave.x > 43.0 && cave.x < 50.0 : cave.x > -1.0 && cave.x < 7.0);
        if (inDoor && (doorOpen > 0.03 || door.x > jamb - 0.05 || door.y > 6.74)) discard;
        if (abs(cave.z - 18.75) < 3.6 && cave.x > -2.0 && cave.x < 14.0 && cave.y > 12.5 && cave.y < 13.4) discard;
        vec2 sp = vSandPos.xz;
        vec2 windSide = vec2(-uWind.y, uWind.x);
        vec2 windPos = vec2(dot(sp, uWind), dot(sp, windSide));
        vec3 bedNormal = normalize(vSandNormal);
        float sandMask = (1.0 - smoothstep(0.04, 0.45, vSandRock))
          * (1.0 - smoothstep(0.08, 0.85, vRegion.x + vRegion.y));
        // Slipping sand leaves a smoother sheet on the sheltered face.
        float lee = smoothstep(0.16, 0.51, dot(bedNormal.xz, uWind));
        float drift = sandNoise(windPos * vec2(0.046, 0.092));
        float exposure = smoothstep(0.17, 0.72, drift);
        float relief = mix(0.46, 1.0, exposure) * (1.0 - 0.78 * lee)
          * smoothstep(0.7, 0.91, bedNormal.y) * sandMask * uRippleStrength;

        // Warp the UVs in world space so the small ripples follow larger bends.
        float duneWarp = sandNoise(windPos * 0.068 + 17.0);
        vec2 uv = windPos / 12.0 + vec2(duneWarp, drift) * vec2(0.21, 0.17);
        vec4 ripple = texture2D(uRippleMap, uv);
        vec2 slope = (ripple.rg * 255.0 - 128.0) / 127.0;
        float wave = ripple.b - 0.32;
        float grain = ripple.a - 0.5;
        #if SAND_DETAIL > 0
          // A second, oblique train at finer scale breaks up the long troughs.
          mat2 turn = mat2(0.94, -0.342, 0.342, 0.94);
          vec4 fine = texture2D(uRippleMap, turn * uv * 2.35 + 0.38);
          slope += ((fine.rg * 255.0 - 128.0) / 127.0) * turn * (0.19 + 0.23 * drift);
          wave += (fine.b - 0.32) * 0.35;
          // The smallest grains filter to neutral within a few metres.
          float grit = texture2D(uRippleMap, uv * 6.8).a;
          grain = 0.58 * grain + 0.62 * (fine.a - 0.5) + 0.9 * (grit - 0.5);
        #endif
        relief *= 1.0 - 0.48 * vRegion.z;
        slope *= relief;
        float stain = sandNoise(windPos * vec2(0.022, 0.061) + 4.7);
        float flecks = sandNoise(windPos * vec2(0.23, 0.54) + 9.0);
        float tone = wave * 0.42 * relief + grain * 0.32 * sandMask;
        tone += ((stain - 0.5) * 0.2 + (flecks - 0.5) * 0.08) * sandMask;
        diffuseColor.rgb *= 1.0 + tone;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(1.0, 0.86, 0.74), lee * sandMask);

        // Faint bedding on small outcrops, fractured stone on the wall.
        float strata = vSandPos.y * 1.4 + flecks * 0.8 + drift * 1.8;
        float bands = 0.87 + sin(strata) * 0.14 + sin(strata * 3.85) * 0.065;
        diffuseColor.rgb *= mix(vec3(1.0), vec3(bands, bands * 0.93, bands * 0.91), vRegion.x);
        float cliff = vRegion.w;
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
        float wallBump = 0.0;
        if (cliff > 0.001) {
          vec4 wall = wallSurface(vSandPos, max(length(dx), length(dy)));
          diffuseColor.rgb = mix(diffuseColor.rgb, wall.rgb, cliff);
          wallBump = wall.a;
        }
        vec2 wallSlope = vec2(dFdx(wallBump), dFdy(wallBump));
        float nearCrust = vRegion.y * (1.0 - smoothstep(32.0, 88.0, length(vViewPosition)));
        if (nearCrust > 0.001) {
          float crack = cellEdges(sp * 0.61 + sandNoise(sp * 3.8) * 0.046);
          diffuseColor.rgb *= 1.0 - vec3(0.36, 0.43, 0.48) * crack * nearCrust;
        }

        // Preserve the existing surface gusts without moving the ripple bed.
        float veil = sandNoise(windPos * vec2(0.035, 0.06) - vec2(uTime * 0.5, 0.0))
          * sandNoise(windPos * vec2(0.09, 0.19) - vec2(uTime * 1.1, 9.0));
        float streak = sandNoise(windPos * vec2(0.11, 0.55) - vec2(uTime * 2.4, 0.0));
        float blowing = smoothstep(0.16, 0.5, veil) * (0.35 + streak * 0.65) * sandMask * uGust;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.16 + 0.035, blowing * 0.5);`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.83 - 0.14 * wave - 0.1 * grain, relief);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        vec2 tilt = uWind * slope.x + windSide * slope.y;
        vec3 gradient = mat3(viewMatrix) * vec3(tilt.x, 0.0, tilt.y);
        normal = normalize(normal - gradient + normal * dot(gradient, normal));
        if (cliff > 0.001) {
          normal = normalize(mix(normal, wallNormal(normal, dx, dy, wallSlope), cliff));
        }`)
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(
        "directionalLightShadow.shadowIntensity",
        "directionalLightShadow.shadowIntensity * sandShadowCoverage(vDirectionalShadowCoord[ i ])"
      ))
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        // Retain the sun's shadow map. Give lit facets more contrast against
        // the diffuse sky, particularly when the light grazes the ridges.
        float day = smoothstep(-0.02, 0.16, atmoSunDir.y) * sandMask;
        float rake = 1.0 - smoothstep(0.17, 0.77, atmoSunDir.y);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.63, 0.55, 0.59), day);
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.60, 0.63, 0.70), cliff);
        reflectedLight.directDiffuse *= 1.0 + day * (0.32 + 1.05 * rake);
        #if SAND_DETAIL > 0
          float sparkle = smoothstep(0.36, 0.52, grain) * uGlint * relief;
          float facing = dot(normal, normalize(vViewPosition));
          float flash = smoothstep(0.86, 1.0, fract(6.5 * facing + 8.4 * ripple.a));
          reflectedLight.directSpecular += reflectedLight.directDiffuse * sparkle * flash * 2.8;
        #endif`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        {
          // World-space view and sun directions for the dune rim.
          vec3 sandV = normalize((vec4(vViewPosition, 0.0) * viewMatrix).xyz);
          vec3 sandL = normalize(atmoSunDir);
          vec3 sandN = inverseTransformDirection(normal, viewMatrix);
          float sandDist = length(vViewPosition);
          // Warm backlit rim along grazing dune edges and razor knife-edge crests.
          float fres = pow(1.0 - clamp(dot(sandN, sandV), 0.0, 1.0), 3.2);
          float back = clamp(dot(-sandV, sandL) * 0.5 + 0.5, 0.0, 1.0);
          float lowSun = 1.0 - smoothstep(0.1, 0.65, sandL.y);
          float rimFade = 1.0 - smoothstep(240.0, 760.0, sandDist);
          float sunLit = smoothstep(-0.08, 0.22, dot(sandN, sandL));
          totalEmissiveRadiance += vec3(1.0, 0.68, 0.36) * diffuseColor.rgb
            * fres * back * back * (0.12 + 0.30 * lowSun) * uGlint * rimFade * sandMask;
          totalEmissiveRadiance += vec3(1.0, 0.66, 0.34) * vSandRidge
            * (0.04 + 0.34 * back * back * back) * (0.35 + 0.65 * sunLit)
            * (0.45 + 0.55 * fres) * uGlint * rimFade * sandMask;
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
  // The same plates as the travelling body: same girth, same length, same spacing. The mouth
  // model is drawn with its rim 22.6 units out and scaled up to the body where it is used.
  const MODEL_SCALE = GameTuning.wormBodyRadius / 22.6;
  const BODY_RADIUS = GameTuning.wormBodyRadius / MODEL_SCALE;
  const PLATE_LENGTH = (GameTuning.wormBodySpacing * 1.13) / MODEL_SCALE;
  const PLATE_STEP = GameTuning.wormBodySpacing / MODEL_SCALE;
  const PLATE_COUNT = 7;

  const plates = new THREE.InstancedMesh(plateGeometry, materials.plate, PLATE_COUNT);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const rand = seededRandom(0xB0D1);
  for (let i = 0; i < PLATE_COUNT; i += 1) {
    // The head plate is the body's slightly narrower first plate, as on the travelling worm.
    const radius = BODY_RADIUS * (1 + (0.03 * Math.sin(i * 1.7))) * (i === 0 ? 0.9 : 1);
    rotation.setFromAxisAngle(up, rand() * Math.PI * 2);
    scale.set(radius, PLATE_LENGTH, radius);
    // Keep the top of the head plate where the mouth rim rolls out of it.
    offset.set(0, 11.1 - (0.62 * PLATE_LENGTH) - (i * PLATE_STEP), 0);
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
  // Closes the gullet, so the sand under the worm never shows through it.
  const gullet = new THREE.Mesh(new THREE.CircleGeometry(12.5, 32), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));
  gullet.geometry.setAttribute("color", new THREE.Float32BufferAttribute( // black, reddening at the edge
    Array.from({ length: gullet.geometry.attributes.position.count }, (_, i) => (i ? [0.035, 0.006, 0.003] : [0, 0, 0])).flat(), 3));
  gullet.rotation.x = -Math.PI / 2;
  gullet.position.y = -20;
  mawInner.add(gullet);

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
// size scales the girth only: every worm is the same length, as on the server.
let wormBodyShared = null;
export function createWormBody(scene, { materials, groundHeight, shadows = true, segments = 20, size = 1 } = {}) {
  // Every worm draws from the same geometry and flesh material.
  wormBodyShared ??= {
    plate: createPlateGeometry(28),
    core: new THREE.SphereGeometry(1, 16, 10),
    flesh: new THREE.MeshStandardMaterial({ color: 0x24170f, roughness: 1, metalness: 0 }),
    snout: new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  };
  const RADIUS = GameTuning.wormBodyRadius * size;
  const SPACING = GameTuning.wormBodySpacing;
  const TRAIL_STEP = 6;
  const trailCapacity = Math.ceil(((segments + 2) * SPACING) / TRAIL_STEP) + 8;
  const trail = []; // newest first: {x, z}
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const plates = new THREE.InstancedMesh(wormBodyShared.plate, materials.plate, segments);
  const plateTint = new THREE.Color();
  for (let i = 0; i < segments; i++) plates.setColorAt(i, plateTint);
  plates.castShadow = shadows;
  plates.receiveShadow = shadows;
  plates.frustumCulled = false;
  plates.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(plates);

  // Solid dark flesh inside the plates, so a gap between plates on a tight turn (or a
  // camera that dips inside) shows a body rather than an empty shell.
  const core = new THREE.InstancedMesh(wormBodyShared.core, wormBodyShared.flesh, segments);
  core.frustumCulled = false;
  core.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(core);

  // Blunt snout that closes the front plate.
  const snout = new THREE.Mesh(wormBodyShared.snout, materials.lip);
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
    if (!initialized || jump > 180) {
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
      const wave = Math.sin((arc * (0.4 / SPACING)) - (time * 1.9));
      // The back rolls, but never far enough to drop a rider's seat under the sand.
      const ride = (i === 0 ? -0.18 : -0.3 + (wave * 0.22)) * RADIUS * tail;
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

  // Where a rider stands: on the crown of the body, `seat` units behind the head.
  function riderPoint(out, seat = SPACING) {
    // A phone draws a shorter worm: a seat past its end sits on its last segment.
    const f = THREE.MathUtils.clamp(seat / SPACING, 1, segments - 1);
    const i = Math.min(segments - 1, Math.floor(f));
    out.copy(points[i]).lerp(points[i + 1], f - i);
    out.y += RADIUS * 0.97 * THREE.MathUtils.clamp((segments - f) / 6, 0.34, 1); // the tail is thinner
    return out;
  }

  // A bend takes time to travel down the body. Face the next point along
  // the rider's own path, even when the head has already turned around.
  function riderDirection(out, seat = SPACING) {
    const f = THREE.MathUtils.clamp(seat / SPACING, 1, segments - 1);
    const i = Math.floor(f);
    out.subVectors(points[i - 1], points[i]).lerp(tangent.subVectors(points[i], points[i + 1]), f - i);
    out.y = 0;
    return out.lengthSq() > 0.0001 ? out.normalize() : out.copy(heading);
  }

  // How far behind the head the body passes closest to (x, z): the seat a rider takes there.
  function seatAt(x, z) {
    let best = Infinity;
    let seat = SPACING;
    for (let i = 1; i <= segments - 1; i += 1) {
      const d = Math.hypot(points[i].x - x, points[i].z - z);
      if (d < best) { best = d; seat = i * SPACING; }
    }
    return Math.min(seat, GameTuning.wormSeatMax);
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

  return { group, update, heading, radius: RADIUS, riderPoint, riderDirection, seatAt, topAt, distanceTo, get surfaced() { return surfaced; } };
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

  // Build the shaders of everything in the scene, hidden or not, as this pass will draw
  // them. Otherwise each one is built the first time it shows, which stalls that frame.
  function warm(scene, camera) {
    renderer.setRenderTarget(sceneTarget);
    const ready = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    return ready;
  }

  return { render, setSize, warm, uniforms: finalMaterial.uniforms };
}


// ── Footprints ────────────────────────────────────────────────────────────────

// Terrain-conforming, left/right-mirrored boot impressions with directional sun/shadow
// indentation contrast that fade out smoothly over ~22s as wind-blown sand fills them in.
export function createFootprints(scene, { capacity = 220, life = 22 } = {}) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);

  // Per-instance attributes: x = birthTime, y = lifeSpan, z = footSide (-1 right, +1 left), w = depth
  const printData = new Float32Array(capacity * 4);
  const printDataAttr = new THREE.InstancedBufferAttribute(printData, 4);
  printDataAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("aPrintData", printDataAttr);

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.86, 0.35, -0.32).normalize() },
      uShadowColor: { value: new THREE.Color(0x0c0603) },
      uRimColor: { value: new THREE.Color(0xf1bd79) },
      uLightLevel: { value: 1.0 },
    },
  ]);

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec4 aPrintData;
      varying vec2 vSole;
      varying vec4 vPrintData;
      varying vec3 vWorldRight;
      varying vec3 vWorldForward;
      varying float vDist;
      #include <fog_pars_vertex>
      void main() {
        mat4 worldMat = modelMatrix * instanceMatrix;
        // On this horizontal plane +Z is the toe. UV.y runs the other way.
        vSole = position.xz * vec2(length(worldMat[0].xyz), length(worldMat[2].xyz));
        vPrintData = aPrintData;
        vWorldRight = normalize(vec3(worldMat[0].xyz));
        vWorldForward = normalize(vec3(worldMat[2].xyz));
        vec4 worldPos = worldMat * vec4(position, 1.0);
        vec4 mvPosition = viewMatrix * worldPos;
        vDist = length(mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uShadowColor;
      uniform vec3 uRimColor;
      uniform float uLightLevel;
      varying vec2 vSole;
      varying vec4 vPrintData;
      varying vec3 vWorldRight;
      varying vec3 vWorldForward;
      varying float vDist;
      #include <fog_pars_fragment>

      // The inner arch narrows between the broad toe and the heel.
      float bootSdf(vec2 p) {
        float arch = 1.0 - smoothstep(0.0, 0.15, abs(p.y + 0.06));
        float width = 0.138 + 0.026 * smoothstep(-0.1, 0.1, p.y);
        float radius = mix(0.07, 0.12, smoothstep(0.10, 0.23, p.y));
        vec2 q = abs(vec2(p.x - 0.019 * arch, p.y))
               - vec2(width - 0.032 * arch, 0.335) + radius;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
      }

      void main() {
        float lifeSpan = vPrintData.y;
        if (lifeSpan <= 0.0) discard;
        float age = (uTime - vPrintData.x) / lifeSpan;
        if (age < 0.0 || age >= 1.0) discard;

        // Smooth wind fill-in fade over lifeSpan
        float fade = (1.0 - smoothstep(0.18, 1.0, age));
        fade *= fade;
        // Distance fade so distant prints dissolve gently into the dune grain
        float distFade = 1.0 - smoothstep(75.0, 145.0, vDist);
        float strength = fade * distFade * vPrintData.w;
        if (strength <= 0.01) discard;

        // Loose sand crumbles beyond the edge of the boot. Keep a dark
        // centre and a light ridge distinct even in the chase camera.
        vec2 p = vSole / vec2(1.23, 1.15);
        p.x *= vPrintData.z;
        float d = bootSdf(p);
        float aa = max(0.012, fwidth(d) * 0.65) + age * 0.035;
        if (d > 0.135) discard;

        // Shade the depression and its raised lip from opposite sides.
        vec2 eps = vec2(0.01, 0.0);
        vec2 grad = vec2(bootSdf(p + eps.xy) - bootSdf(p - eps.xy),
                         bootSdf(p + eps.yx) - bootSdf(p - eps.yx));
        grad.x *= vPrintData.z;
        vec2 light = vec2(dot(vWorldRight, uSunDir), dot(vWorldForward, uSunDir));
        float facing = dot(normalize(grad + vec2(1e-4)), light);
        float inside = 1.0 - smoothstep(-aa, aa, d);
        float rim = (1.0 - inside) * (1.0 - smoothstep(0.012, 0.058 + aa, d));
        float tread = smoothstep(0.1, 0.85, cos((p.y + abs(p.x) * 0.26) * 66.0));
        tread *= 1.0 - smoothstep(0.018, 0.045, aa);
        // On the shaded side of a dune the floor is already dark. Let a
        // little sky light catch the sand between the compressed treads.
        vec3 up = cross(vWorldForward, vWorldRight);
        float shelter = 1.0 - smoothstep(0.0, 0.34, dot(up, uSunDir));
        float shade = inside * (0.82 - 0.15 * tread + 0.11 * facing);
        float lip = rim * (0.085 + 0.34 * max(0.0, -facing));
        lip *= 1.0 - 0.32 * shelter;
        lip += inside * tread * 0.066 * shelter;
        lip *= uLightLevel;
        float alpha = clamp((shade + lip) * strength, 0.0, 0.92);
        if (alpha <= 0.008) discard;
        vec3 col = mix(uShadowColor, uRimColor, lip / (shade + lip));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < capacity; i += 1) {
    mesh.setMatrixAt(i, hidden);
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  const matrix = new THREE.Matrix4();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const scale = new THREE.Vector3(0.8, 1, 1.18);
  let cursor = 0;
  let clock = 0;

  // normal: unit ground normal; heading: unit travel dir (x, z); footSide: -1 right, +1 left
  function add(x, y, z, normal, headingX, headingZ, footSide = 1, depth = 0.95) {
    up.copy(normal);
    forward.set(headingX, 0, headingZ);
    right.crossVectors(up, forward);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    forward.crossVectors(right, up).normalize();
    matrix.makeBasis(right, up, forward);
    // A small depth bias handles coplanar sand. A large normal offset
    // makes the trail appear to hover when looking along the ground.
    matrix.scale(scale);
    matrix.setPosition(x, y + 0.02, z);
    mesh.setMatrixAt(cursor, matrix);
    const idx = cursor * 4;
    printData[idx] = clock;
    printData[idx + 1] = life * (0.86 + (Math.random() * 0.28)); // 18-25s natural variation
    printData[idx + 2] = footSide >= 0 ? 1 : -1;
    printData[idx + 3] = depth;
    cursor = (cursor + 1) % capacity;
    mesh.instanceMatrix.needsUpdate = true;
    printDataAttr.needsUpdate = true;
  }

  function update(delta, sunDir = null, lightLevel = 1) {
    clock += delta;
    uniforms.uTime.value = clock;
    if (sunDir) uniforms.uSunDir.value.copy(sunDir).normalize();
    uniforms.uLightLevel.value = lightLevel;
  }

  return { mesh, add, update };
}

// ── Blowing Sand Atmosphere ───────────────────────────────────────────────────

// Low-hugging wind-aligned blowing sand drift sheets skimming across dune crests
// plus sunlit ground-level airborne sand motes drifting around the player.
export function createBlowingSand(scene, { sheetCount = 68, moteCount = 210 } = {}) {
  const group = new THREE.Group();
  scene.add(group);

  // 1. Arched ribbon geometry for ground-hugging blowing sand sheets & crest plumes
  const sheetGeo = new THREE.PlaneGeometry(1, 1, 6, 1);
  sheetGeo.rotateX(-Math.PI / 2);
  const sPos = sheetGeo.attributes.position;
  for (let i = 0; i < sPos.count; i += 1) {
    const x = sPos.getX(i); // -0.5..0.5 along wind length
    // Gentle aerodynamic arch so the veil lifts slightly over crests and tapers to sand
    const arch = Math.cos(x * Math.PI) * 0.22;
    sPos.setY(i, arch);
  }
  sheetGeo.computeVertexNormals();

  // Per-instance attributes: x = phase seed, y = opacity/crest boost, z = scroll speed, w = width taper
  const sheetAttrData = new Float32Array(sheetCount * 4);
  const sheetAttr = new THREE.InstancedBufferAttribute(sheetAttrData, 4);
  sheetAttr.setUsage(THREE.DynamicDrawUsage);
  sheetGeo.setAttribute("aSheet", sheetAttr);

  const sheetUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.86, 0.35, -0.32).normalize() },
      uColor: { value: new THREE.Color(0xe8bd82) },
      uLitColor: { value: new THREE.Color(0xffdfa6) },
      uGust: { value: 0.6 },
    },
  ]);

  const sheetMat = new THREE.ShaderMaterial({
    uniforms: sheetUniforms,
    vertexShader: `
      attribute vec4 aSheet;
      varying vec2 vUv;
      varying vec4 vSheet;
      varying vec3 vWorldPos;
      varying float vDist;
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vSheet = aSheet;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        vDist = length(mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uColor;
      uniform vec3 uLitColor;
      uniform float uGust;
      varying vec2 vUv;
      varying vec4 vSheet;
      varying vec3 vWorldPos;
      varying float vDist;
      #include <fog_pars_fragment>

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - (2.0 * f));
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        float seed = vSheet.x;
        float intensity = vSheet.y;
        if (intensity <= 0.005) discard;

        // Soft oval envelope so quad edges are completely invisible
        float envX = sin(vUv.x * 3.14159265);
        float envY = sin(vUv.y * 3.14159265);
        float envelope = pow(max(0.0, envX), 1.35) * pow(max(0.0, envY), 1.5);

        // Wispy wind-streaked sand filaments scrolling rapidly downwind
        float scroll = uTime * vSheet.z;
        vec2 p1 = vec2((vUv.x * 3.2) - scroll, (vUv.y * 4.8) + seed * 7.1);
        vec2 p2 = vec2((vUv.x * 7.5) - (scroll * 1.45), (vUv.y * 9.5) - seed * 11.3);
        float wisp = (vnoise(p1) * 0.65) + (vnoise(p2) * 0.35);
        float filaments = smoothstep(0.22, 0.78, wisp);

        // Subtle forward-scatter golden glow when looking toward the low Arrakis sun
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        float sunForward = pow(clamp(dot(viewDir, normalize(uSunDir)), 0.0, 1.0), 3.0);
        vec3 col = mix(uColor, uLitColor, 0.25 + (sunForward * 0.65));

        // Keep sheets atmospheric and translucent: fade gently very close to camera & far away
        float nearFade = smoothstep(3.5, 13.0, vDist);
        float farFade = 1.0 - smoothstep(95.0, 175.0, vDist);
        float alpha = envelope * filaments * intensity * (0.34 + (uGust * 0.28)) * nearFade * farFade;
        if (alpha <= 0.004) discard;

        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });

  const sheetMesh = new THREE.InstancedMesh(sheetGeo, sheetMat, sheetCount);
  sheetMesh.frustumCulled = false;
  sheetMesh.renderOrder = 16;
  group.add(sheetMesh);

  const sheets = [];
  const FIELD_RADIUS = 105;
  for (let i = 0; i < sheetCount; i += 1) {
    sheets.push({
      ox: (Math.random() - 0.5) * FIELD_RADIUS * 2,
      oz: (Math.random() - 0.5) * FIELD_RADIUS * 2,
      seed: Math.random() * 10,
      speed: 10 + (Math.random() * 12),
      baseLen: 14 + (Math.random() * 18),
      baseWidth: 2.6 + (Math.random() * 3.8),
      baseHeight: 0.55 + (Math.random() * 1.35),
      tilt: (Math.random() - 0.5) * 0.22,
    });
  }

  // 2. Sunlit airborne sand motes drifting near ground level around the player
  const MOTE_SPAN = 64;
  const motePos = new Float32Array(moteCount * 3);
  const moteMeta = new Float32Array(moteCount * 3); // x: heightAboveGround, y: size, z: phase
  for (let i = 0; i < moteCount; i += 1) {
    motePos[i * 3] = (Math.random() - 0.5) * MOTE_SPAN;
    motePos[(i * 3) + 1] = 0;
    motePos[(i * 3) + 2] = (Math.random() - 0.5) * MOTE_SPAN;
    moteMeta[i * 3] = 0.25 + (Math.pow(Math.random(), 1.6) * 6.8);
    moteMeta[(i * 3) + 1] = 0.14 + (Math.random() * 0.24);
    moteMeta[(i * 3) + 2] = Math.random() * 6.2831;
  }
  const moteGeo = new THREE.BufferGeometry();
  const motePosAttr = new THREE.BufferAttribute(motePos, 3).setUsage(THREE.DynamicDrawUsage);
  moteGeo.setAttribute("position", motePosAttr);
  moteGeo.setAttribute("aMeta", new THREE.BufferAttribute(moteMeta, 3));
  moteGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);

  const moteUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uScale: { value: 600 },
      uColor: { value: new THREE.Color(0xf8dfb0) },
      uAlpha: { value: 0.55 },
    },
  ]);

  const moteMat = new THREE.ShaderMaterial({
    uniforms: moteUniforms,
    vertexShader: `
      attribute vec3 aMeta;
      uniform float uTime;
      uniform float uScale;
      varying float vAlpha;
      varying float vSpark;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float depth = max(0.2, -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp((aMeta.y * uScale) / depth, 1.2, 7.5);
        float nearFade = smoothstep(1.2, 4.5, depth);
        float farFade = 1.0 - smoothstep(24.0, 44.0, depth);
        vSpark = 0.65 + (0.35 * sin((uTime * 5.2) + (aMeta.z * 7.0)));
        vAlpha = nearFade * farFade * vSpark;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying float vAlpha;
      varying float vSpark;
      #include <fog_pars_fragment>
      void main() {
        vec2 c = (gl_PointCoord - 0.5) * 2.0;
        float d = dot(c, c);
        if (d > 1.0 || vAlpha <= 0.01) discard;
        float soft = (1.0 - d) * (1.0 - d);
        gl_FragColor = vec4(uColor * (0.9 + (vSpark * 0.25)), soft * vAlpha * uAlpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: true,
  });

  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  motePoints.renderOrder = 19;
  group.add(motePoints);

  const matrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const rightV = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const fwdV = new THREE.Vector3();
  let clock = 0;

  function setViewport(heightPx, fovDegrees) {
    moteUniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDegrees) * 0.5));
  }

  function wrapCoord(val, center, span) {
    const half = span * 0.5;
    let d = val - center;
    if (d > half) d -= span * Math.ceil((d - half) / span);
    else if (d < -half) d += span * Math.ceil((-half - d) / span);
    return center + d;
  }

  function update(delta, {
    centerX, centerZ, windX, windZ, gust, sunDir, sunColor, lightLevel, moonTint, moonlit = 0, sampleGroundHeight, getSurfaceType,
  }) {
    clock += delta;
    sheetUniforms.uTime.value = clock;
    sheetUniforms.uGust.value = gust;
    if (sunDir) sheetUniforms.uSunDir.value.copy(sunDir).normalize();
    sheetUniforms.uColor.value.setHex(0xe5b97d).lerp(sunColor, 0.22).multiplyScalar(lightLevel);
    // Under the moons the drifting sand takes their colour instead of a dim orange.
    if (moonTint) sheetUniforms.uColor.value.lerp(moonTint, moonlit);
    sheetUniforms.uLitColor.value.setHex(0xffe1aa).lerp(sunColor, 0.35).multiplyScalar(Math.min(1.15, lightLevel * 1.15));
    if (moonTint) sheetUniforms.uLitColor.value.lerp(moonTint, moonlit);

    moteUniforms.uTime.value = clock;
    moteUniforms.uColor.value.setHex(0xf8dfb0).lerp(sunColor, 0.3).multiplyScalar(Math.min(1.1, lightLevel * 1.1));
    if (moonTint) moteUniforms.uColor.value.lerp(moonTint, moonlit);
    moteUniforms.uAlpha.value = (0.38 + (gust * 0.32)) * THREE.MathUtils.clamp(lightLevel, 0.15, 1);

    const driftStep = delta * (0.7 + (gust * 0.9));
    const span = FIELD_RADIUS * 2;

    for (let i = 0; i < sheetCount; i += 1) {
      const s = sheets[i];
      s.ox = wrapCoord(s.ox + (windX * s.speed * driftStep), centerX, span);
      s.oz = wrapCoord(s.oz + (windZ * s.speed * driftStep), centerZ, span);

      const wx = s.ox;
      const wz = s.oz;
      if (getSurfaceType(wx, wz) !== "sand") {
        sheetAttrData[(i * 4) + 1] = 0;
        continue;
      }

      const hC = sampleGroundHeight(wx, wz);
      const hUp = sampleGroundHeight(wx - (windX * 7.5), wz - (windZ * 7.5));
      const hDn = sampleGroundHeight(wx + (windX * 7.5), wz + (windZ * 7.5));
      const hSide = sampleGroundHeight(wx - (windZ * 5.0), wz + (windX * 5.0));

      // Crest detection: ridges above upwind & downwind sand throw dramatic golden streamers
      const crestDelta = Math.max(0, (hC - hUp) + (hC - hDn));
      const crestBoost = THREE.MathUtils.clamp(crestDelta * 0.32, 0, 1.35);

      // Local slope-aligned basis with X along the wind direction
      const slopeAlong = (hDn - hUp) / 15.0;
      const slopeAcross = (hSide - hC) / 5.0;
      rightV.set(windX, slopeAlong * 0.72, windZ).normalize();
      fwdV.set(-windZ, slopeAcross * 0.55, windX).normalize();
      upV.crossVectors(fwdV, rightV).normalize();
      fwdV.crossVectors(rightV, upV).normalize();

      matrix.makeBasis(rightV, upV, fwdV);
      quat.setFromRotationMatrix(matrix);

      const len = s.baseLen * (1 + (crestBoost * 0.55) + (gust * 0.25));
      const wid = s.baseWidth * (1 + (crestBoost * 0.32));
      const lift = s.baseHeight + (crestBoost * 1.15);
      pos.set(wx, hC + lift, wz);
      scl.set(len, 1 + (crestBoost * 1.4), wid);

      sheetMesh.setMatrixAt(i, matrix.compose(pos, quat, scl));
      const idx = i * 4;
      sheetAttrData[idx] = s.seed;
      sheetAttrData[idx + 1] = 0.55 + (crestBoost * 0.95);
      sheetAttrData[idx + 2] = 0.85 + (gust * 0.95) + (crestBoost * 0.55);
      sheetAttrData[idx + 3] = 1.0;
    }
    sheetMesh.instanceMatrix.needsUpdate = true;
    sheetAttr.needsUpdate = true;

    // Update ground-hugging sunlit airborne sand motes
    const moteSpeed = (8.5 + (gust * 11.5)) * delta;
    for (let i = 0; i < moteCount; i += 1) {
      const k = i * 3;
      const phase = moteMeta[k + 2];
      const mx = wrapCoord(motePos[k] + (windX * moteSpeed) + (Math.sin((clock * 1.4) + phase) * delta * 1.1), centerX, MOTE_SPAN);
      const mz = wrapCoord(motePos[k + 2] + (windZ * moteSpeed) + (Math.cos((clock * 1.2) + phase) * delta * 1.1), centerZ, MOTE_SPAN);
      const baseH = sampleGroundHeight(mx, mz);
      const flutter = Math.sin((clock * 2.1) + (phase * 3.0)) * 0.35;
      motePos[k] = mx;
      motePos[k + 1] = baseH + moteMeta[k] + flutter;
      motePos[k + 2] = mz;
    }
    motePosAttr.needsUpdate = true;
  }

  return { group, setViewport, update };
}
