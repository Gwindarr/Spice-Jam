// The Coriolis storm as the player meets it: a wall of sand crossing the map, the light and
// fog inside it, the wind's sound, the warning line and (in solo play) the damage. Where the
// storm is and how hard it blows comes from storm.js, which the server shares.
import * as THREE from "three";
import { startDeath } from "../../player/death.js";

const Storm = window.GameStorm;
const WHITE = new THREE.Color(1, 1, 1), OCHRE = new THREE.Color(0x8a5a2c), MURK = new THREE.Color(0x6a431f);

const STYLE = `
  #stormHud { position: fixed; left: 50%; top: 96px; transform: translateX(-50%); z-index: 24; padding: 7px 14px;
    border-radius: 10px; font: 700 12px/1.3 "Trebuchet MS", sans-serif; letter-spacing: 0.1em; text-transform: uppercase;
    color: #f4dcae; background: rgba(40, 22, 8, 0.78); border: 1px solid rgba(240, 190, 110, 0.4);
    pointer-events: none; opacity: 0; transition: opacity 0.4s; white-space: nowrap; }
  #stormHud.show { opacity: 1; }
  #stormHud.danger { color: #fff1d8; background: rgba(140, 40, 12, 0.85); border-color: rgba(255, 170, 110, 0.8); }
  #stormKeys { position: fixed; right: 96px; top: 64px; z-index: 40; display: flex; gap: 5px; }
  #stormKeys button { padding: 6px 8px; border-radius: 7px; border: 1px solid rgba(240, 200, 120, 0.3);
    background: rgba(70, 48, 26, 0.85); color: #f0d9a8; font: 600 11px/1.2 "Trebuchet MS", sans-serif;
    letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; }
`;

const NOISE = `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0.0, scale = 0.5;
    for (int i = 0; i < 5; i++) { sum += scale * noise(p); p = p * 2.03 + 17.0; scale *= 0.5; }
    return sum;
  }
  vec2 turn(vec2 p, float angle) { float c = cos(angle), s = sin(angle); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
  // Noise on the storm's flank, blended from the two side-on views so nothing stretches or joins.
  float flank(vec2 q, float y, float scale) {
    vec2 n = normalize(q + 0.0001);
    float wx = n.x * n.x;
    return wx * fbm(vec2(q.y, y) * scale) + (1.0 - wx) * fbm(vec2(q.x, y) * scale + 31.0);
  }
`;
// The storm is one rounded mound. Its surface is pushed in and out in great slow lumps, so
// its outline is a bank of cloud and never a clean curve.
const wallVertex = `
  uniform float uTime;
  uniform float uTop;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  ${NOISE}
  void main() {
    vLocal = position;
    float crown = smoothstep(0.6 * uTop, 0.95 * uTop, position.y);
    vec2 q = turn(position.xz, uTime * 0.035);
    float side = flank(q, position.y - uTime * 6.0, 1.0 / 340.0) - 0.5;
    float top = fbm(q / 420.0 + 3.0) - 0.5;
    vec3 moved = position + normalize(vec3(position.x, 0.0, position.z) + 0.0001) * side * 300.0 * (1.0 - crown)
      + vec3(0.0, top * 170.0 * crown, 0.0);
    vec4 world = modelMatrix * vec4(moved, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vView = cameraPosition - world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
// Billowing sand: rolling upward on the flanks, a slow spiral on the crown, light on the
// billows' tops and shadow beneath. The surface thins where it turns away from the eye.
const wallFragment = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uRadius;
  uniform float uTop;
  uniform float uCut;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform vec3 uSun;
  varying vec3 vLocal;
  varying vec3 vNormal;
  varying vec3 vView;
  ${NOISE}
  void main() {
    if (vLocal.y < uCut) discard;
    float along = length(vLocal.xz) / uRadius;
    float crown = smoothstep(0.6 * uTop, 0.95 * uTop, vLocal.y);
    // Flank.
    vec2 q = turn(vLocal.xz, uTime * 0.035);
    float y = vLocal.y - uTime * 9.0;
    float billow = flank(q, y, 1.0 / 190.0);
    float sideBody = billow * 0.65 + flank(q, y * 1.3, 1.0 / 55.0) * 0.35;
    // Crown: the further out, the further the pattern is wound round.
    vec2 w = turn(vLocal.xz, uTime * 0.035 - along * 4.2) / 230.0;
    float topBody = fbm(w + 7.0) * 0.65 + fbm(w * 3.3) * 0.35;
    float arms = 0.5 + 0.5 * sin(atan(vLocal.z, vLocal.x) * 3.0 + along * 13.0 - uTime * 0.105);
    topBody = clamp(topBody * (0.75 + 0.5 * arms), 0.0, 1.0);
    float body = mix(sideBody, topBody, crown);
    float height = mix(clamp(vLocal.y / uTop, 0.0, 1.0), 0.85, crown);
    float lit = clamp(0.5 + (body - 0.5) * 2.2, 0.0, 1.0);
    vec3 colour = mix(uLow, uHigh, clamp(height * 0.5 + lit * 0.75 - 0.1, 0.0, 1.0));
    colour *= (0.5 + 0.8 * lit) * uSun;
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float alpha = uOpacity * (0.8 + 0.2 * body) * smoothstep(0.02, 0.3 + 0.25 * body, facing);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(colour, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// deps: scene, camera, player, sun, hemiLight, skyDome, atmosphere, state, audioState,
//       raycast(origin, direction, distance), terrain, online(), emit(event, data),
//       piloting(), flying(), indoors(), groundAt(x, z), spaceFactor(), adminKey
export function createStormSystem(deps) {
  const { scene, camera, player, sun, hemiLight, skyDome, atmosphere, state } = deps;
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.appendChild(style);
  const hud = document.createElement("div");
  hud.id = "stormHud";
  document.body.appendChild(hud);

  let storm = null, startedAt = 0, age = 0, count = 0;
  const now = () => performance.now() / 1000;
  const here = {}, wind = {}, middle = {}, origin = new THREE.Vector3(), upwind = new THREE.Vector3();
  const status = { active: false, intensity: 0, wall: Infinity, sheltered: false, exposed: false };

  // ── The storm's body: three rounded mounds one inside another ──
  const group = new THREE.Group();
  group.name = "CoriolisStorm";
  group.visible = false;
  scene.add(group);
  const FOOT = -260; // well under the lowest sand
  const materials = [];
  let builtRadius = 0;
  function build(radius) {
    if (radius === builtRadius) return;
    builtRadius = radius;
    for (const mesh of group.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
    group.clear();
    materials.length = 0;
    const T = Storm.TOP;
    [[0, 0.97, 5], [140, 0.85, 4], [340, 0.75, 3]].forEach(([inset, opacity, order]) => {
      const r = radius - inset;
      // Side view of half the storm: a flank that swells toward a shoulder, then rolls over
      // into a low crown.
      const outline = new THREE.SplineCurve([
        [r - 60, FOOT], [r, 0], [r + 70, 0.3 * T], [r + 120, 0.55 * T], [r + 90, 0.74 * T], [r - 30, 0.88 * T],
        [r - 220, 0.97 * T], [0.72 * r, 1.03 * T], [0.4 * r, 1.07 * T], [0.15 * r, 1.09 * T], [1, 1.1 * T],
      ].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(72);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uOpacity: { value: 1 }, uRadius: { value: radius + 120 }, uTop: { value: T }, uCut: { value: -1e6 },
          uLow: { value: new THREE.Color(0x6b4220) }, uHigh: { value: new THREE.Color(0xf2c888) }, uSun: { value: new THREE.Color(1, 1, 1) },
        },
        vertexShader: wallVertex, fragmentShader: wallFragment,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      });
      material.userData.opacity = opacity;
      materials.push(material);
      const mesh = new THREE.Mesh(new THREE.LatheGeometry(outline, 360), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      group.add(mesh);
    });
  }

  // ── Wind sound: filtered noise, built only once the storm is first heard ──
  let audio = null;
  function windSound() {
    if (audio || !deps.audioState.enabled) return audio;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return null;
    try {
      const context = new Context();
      const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) { // brown noise: a low, rolling roar
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        data[i] = last * 3.5;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(context.destination);
      source.start();
      audio = { context, filter, gain };
    } catch { audio = null; }
    return audio;
  }

  function set(next) {
    storm = next?.storm || null;
    age = next?.age || 0;
    startedAt = now() - age;
    if (!storm) {
      group.visible = false;
      Object.assign(status, { active: false, intensity: 0, wall: Infinity, sheltered: false, exposed: false });
    }
  }
  // Admin controls. Online they go to the server, which checks the key.
  function control(action) {
    if (deps.online()) return deps.emit("stormControl", { action, key: deps.adminKey || "" });
    if (action === "clear") return set(null);
    const p = player.position;
    const next = action === "peak" ? Storm.cellOver(p.x, p.z, { id: ++count }) : Storm.cell({ id: ++count });
    set({ storm: next, age: action === "peak" ? Storm.ageAtPeak(next, p.x, p.z) : 0 });
  }

  // Shelter: what the server can see (ground and rock upwind, the city), plus any wall close
  // upwind of the player, plus being indoors.
  function sheltered() {
    const p = player.position;
    if (deps.indoors() || Storm.sheltered(storm, window.GameWorld, deps.terrain, p.x, p.y, p.z)) return true;
    Storm.windAt(storm, p.x, p.z, wind);
    upwind.set(-wind.x, 0, -wind.z);
    for (const height of [1.2, 3]) {
      origin.set(p.x, p.y + height, p.z);
      if (deps.raycast(origin, upwind, 16)) return true;
    }
    return false;
  }

  let shown = 0, hurt = 0;
  function update(delta) {
    state.stormLocal = THREE.MathUtils.damp(state.stormLocal || 0, status.active ? status.intensity : 0, 2.5, delta);
    const sound = (status.active || state.stormLocal > 0.01) && windSound();
    if (!storm) {
      if (sound) sound.gain.gain.value = THREE.MathUtils.damp(sound.gain.gain.value, 0, 2, delta);
      hud.classList.remove("show");
      return;
    }
    // Solo play can be paused (the Admin panel pauses it), and the storm must wait with the
    // rest of the world. Online the world never pauses, so the clock is the real one.
    if (!deps.online()) startedAt = now() - (age + delta);
    age = now() - startedAt;
    if (age > Storm.lifetime(storm)) return set(null);

    // The body rides on the storm's centre. From orbit the ground is not drawn, so only the
    // top is shown, lifted a little to sit on the planet.
    group.visible = storm.kind === "cell";
    if (group.visible) {
      build(storm.radius);
      Storm.centre(storm, age, middle);
      const space = deps.spaceFactor();
      // From orbit it is drawn at under half size, so the whole disc sits on the planet.
      const shrink = THREE.MathUtils.lerp(1, 0.45, space);
      group.scale.set(shrink, 1, shrink);
      group.position.set(middle.x, 90 * space, middle.z);
      for (const material of materials) material.uniforms.uCut.value = space < 0.74 ? -1e6 : 0.62 * Storm.TOP;
    }

    const eye = camera.position, p = player.position;
    const view = Storm.sample(storm, eye.x, eye.y, eye.z, age, here).intensity;
    Storm.sample(storm, p.x, p.y, p.z, age, here);
    const onFoot = !deps.piloting();
    Object.assign(status, { active: true, intensity: here.intensity, wall: here.wall });
    status.sheltered = here.intensity > 0.02 && sheltered();
    status.exposed = onFoot && Storm.damageRate(here.intensity) > 0 && !status.sheltered;

    // Inside it: the fog closes in, the light goes brown and the sun is almost lost.
    shown = THREE.MathUtils.damp(shown, view, 3, delta);
    const fog = scene.fog;
    if (shown > 0.003) {
      fog.near = THREE.MathUtils.lerp(fog.near, 3, shown);
      fog.far = THREE.MathUtils.lerp(fog.far, 70, Math.pow(shown, 0.6));
      fog.color.lerp(OCHRE, shown * 0.92);
      scene.background.lerp(MURK, shown * 0.95);
      skyDome.mat.uniforms.uTopColor.value.copy(scene.background);
      skyDome.mat.uniforms.uHorizonColor.value.copy(fog.color);
      sun.intensity *= 1 - 0.82 * shown;
      hemiLight.intensity *= 1 + 0.5 * shown;
      atmosphere.update({
        sunDir: skyDome.mat.uniforms.uSunDir.value, sunColor: sun.color, sunIntensity: sun.intensity,
        fogColor: fog.color, skyColor: scene.background,
      });
    }
    // The body fades as you pass into it, so it is never a hard surface in your face.
    const light = THREE.MathUtils.clamp(sun.intensity / 2.4, 0.16, 1.5);
    for (const material of materials) {
      material.uniforms.uTime.value = age;
      material.uniforms.uSun.value.copy(sun.color).lerp(WHITE, 0.5).multiplyScalar(light);
      material.uniforms.uOpacity.value = material.userData.opacity * (1 - shown);
    }

    // Craft are shoved downwind and buffeted; low in the storm that is hard to fly through.
    if (deps.flying() && here.intensity > 0.05) {
      Storm.windAt(storm, p.x, p.z, wind);
      const t = now(), gust = Math.sin(t * 1.7) + 0.6 * Math.sin(t * 4.3 + 1.2);
      const along = here.intensity * (7 + 3 * gust), across = here.intensity * 5 * Math.sin(t * 2.6 + 0.7);
      p.x += (wind.x * along - wind.z * across) * delta;
      p.z += (wind.z * along + wind.x * across) * delta;
      p.y = Math.max(deps.groundAt(p.x, p.z) + 2, p.y + here.intensity * 5 * Math.sin(t * 3.1) * delta);
    }

    // Solo play has no server to apply the damage.
    if (!deps.online() && status.exposed && state.playerHealth > 0 && state.spawnProtectionTimer <= 0 && state.holtzmanDeathTimer <= 0) {
      state.playerHealth = Math.max(0, state.playerHealth - Storm.damageRate(here.intensity) * delta);
      hurt -= delta;
      if (hurt <= 0) { hurt = 0.5; state.damageFlashTimer = Math.max(state.damageFlashTimer, 0.14); }
      if (state.playerHealth <= 0) {
        state.holtzmanDeathTimer = 2.0;
        state.deathByFall = false;
        state.deathByStorm = true;
        startDeath(player, "storm", { way: Storm.windAt(storm, p.x, p.z, wind), velocity: player.userData.velocity });
        player.userData.velocity.set(0, 0, 0);
      }
    }

    // The roar is heard well before the wall arrives, and is duller behind shelter.
    if (sound) {
      const near = THREE.MathUtils.clamp(1 - here.wall / 1800, 0, 1);
      const loud = Math.max(here.intensity, 0.3 * near * near) * (status.sheltered ? 0.5 : 1);
      sound.gain.gain.value = THREE.MathUtils.damp(sound.gain.gain.value, 0.55 * loud, 3, delta);
      sound.filter.frequency.value = THREE.MathUtils.damp(sound.filter.frequency.value,
        status.sheltered ? 320 : 180 + 1500 * here.intensity, 3, delta);
    }

    // One line of warning: where it is, then what to do.
    let text = "";
    if (status.exposed) text = "Exposed to the storm — find shelter";
    else if (here.intensity > 0.05) text = onFoot ? (status.sheltered ? "Sheltered from the storm" : "In the storm") : "In the storm — climb above it";
    else if (here.wall > 0 && here.wall < 2600) {
      const compass = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
      // Which way the storm lies. North is -z on the map, east is +x.
      Storm.centre(storm, age, middle);
      const bearing = (Math.round(Math.atan2(middle.x - p.x, p.z - middle.z) / (Math.PI / 4)) + 8) % 8;
      const away = here.wall >= 1000 ? `${(here.wall / 1000).toFixed(1)} km` : `${Math.round(here.wall / 10) * 10} m`;
      text = `Coriolis storm to the ${compass[bearing]} · ${away}`;
    }
    hud.textContent = text;
    hud.classList.toggle("show", Boolean(text));
    hud.classList.toggle("danger", status.exposed);
  }

  // Someone who opened the page with the admin key gets three buttons, online as well as solo.
  if (deps.adminKey) {
    const keys = document.createElement("div");
    keys.id = "stormKeys";
    for (const [label, action] of [["Call storm", "call"], ["Storm peak", "peak"], ["Clear storm", "clear"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      for (const type of ["pointerdown", "pointerup", "click"]) button.addEventListener(type, event => event.stopPropagation());
      button.addEventListener("click", () => control(action));
      keys.appendChild(button);
    }
    document.body.appendChild(keys);
  }

  return {
    set, control, update, status,
    wind: at => storm && { ...Storm.windAt(storm, at.x, at.z, wind) },
    get storm() { return storm; },
    get age() { return storm ? age : 0; },
    describe() {
      if (!storm) return "No storm";
      // Worked out here, not read from the last frame: the panel is read while the game is paused.
      const p = player.position, at = Storm.sample(storm, p.x, p.y, p.z, age, {});
      const wall = at.wall > 0 ? `wall ${Math.round(at.wall)} m away` : `${Math.round(-at.wall)} m inside the wall`;
      const state = at.intensity < 0.02 ? "clear here" : sheltered() ? "sheltered" : Storm.damageRate(at.intensity) > 0 ? "exposed" : "safe";
      return `Intensity ${at.intensity.toFixed(2)} · ${wall} · ${state}${deps.online() ? "" : " · resume to let it move"}`;
    },
  };
}
