// The Coriolis storm as the player meets it: a wall of sand crossing the map, the light and
// fog inside it, the wind's sound, the warning line and (in solo play) the damage. Where the
// storm is and how hard it blows comes from storm.js, which the server shares.
import * as THREE from "three";

const Storm = window.GameStorm;
const WHITE = new THREE.Color(1, 1, 1), OCHRE = new THREE.Color(0x8a5a2c), MURK = new THREE.Color(0x6a431f);
const ACROSS = 9000; // how far the wall reaches either way across the wind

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

const wallVertex = `
  varying vec2 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
// Billowing sand: layered noise that rolls upward and along the wall, dark at the foot and
// sunlit at the crest, thinning to nothing at its top and ends so it never reads as a sheet.
const wallFragment = `
  uniform float uTime;
  uniform float uOpacity;
  uniform float uLid;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform vec3 uSun;
  varying vec2 vUv;
  varying vec3 vWorld;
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
  void main() {
    vec2 p = uLid > 0.5 ? vWorld.xz / 220.0 : vec2(vUv.x * 80.0, vWorld.y / 110.0);
    float billow = fbm(p + vec2(uTime * 0.05, -uTime * 0.11));
    float detail = fbm(p * 3.1 + vec2(-uTime * 0.09, -uTime * 0.2));
    float body = billow * 0.7 + detail * 0.3;
    float height = uLid > 0.5 ? 1.0 : vUv.y;
    // A ragged crest: the top edge rises and falls with the billows.
    float crest = uLid > 0.5 ? 1.0 : 1.0 - smoothstep(0.62 + 0.3 * billow, 0.86 + 0.14 * billow, height);
    float ends = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
    float lidEdge = uLid > 0.5 ? smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.7, vUv.y) : 1.0;
    // Billows catch the light on top and hold shadow underneath.
    float above = fbm(p + vec2(uTime * 0.05, -uTime * 0.11 + 0.35));
    float lit = clamp(0.5 + (body - 0.5) * 1.6 + (billow - above) * 3.0, 0.0, 1.0);
    vec3 colour = mix(uLow, uHigh, clamp(height * 0.55 + lit * 0.7 - 0.1, 0.0, 1.0));
    colour *= 0.55 + 0.75 * lit;
    colour *= uSun;
    float alpha = uOpacity * crest * ends * lidEdge * (0.72 + 0.28 * body);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(colour, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// deps: scene, camera, player, sun, hemiLight, skyDome, atmosphere, state, audioState,
//       raycast(origin, direction, distance), terrain, online(), emit(event, data),
//       piloting(), flying(), indoors(), groundAt(x, z), adminKey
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
  const here = {}, wind = {}, origin = new THREE.Vector3(), upwind = new THREE.Vector3();
  const status = { active: false, intensity: 0, wall: Infinity, sheltered: false, exposed: false };

  // ── The wall: three curtains one behind another, and a lid seen from above ──
  const group = new THREE.Group();
  group.name = "CoriolisStorm";
  group.visible = false;
  scene.add(group);
  const uniforms = () => ({
    uTime: { value: 0 }, uOpacity: { value: 1 }, uLid: { value: 0 },
    uLow: { value: new THREE.Color(0x6b4220) }, uHigh: { value: new THREE.Color(0xf2c888) }, uSun: { value: new THREE.Color(1, 1, 1) },
  });
  const materials = [];
  function sheet(geometry, lid, opacity) {
    const material = new THREE.ShaderMaterial({
      uniforms: uniforms(), vertexShader: wallVertex, fragmentShader: wallFragment,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    material.uniforms.uLid.value = lid ? 1 : 0;
    material.userData.opacity = opacity;
    materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    group.add(mesh);
    return mesh;
  }
  // A curtain across the wind (local x), standing from below the dunes to the storm's top,
  // bowed so its middle leads. Local z points down the wind.
  function curtain(back, opacity) {
    const geometry = new THREE.PlaneGeometry(2 * ACROSS, Storm.TOP + 60, 48, 6);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i) + (Storm.TOP + 60) / 2 - 60;
      const lean = 70 * (y / Storm.TOP) * (y / Storm.TOP); // the crest overhangs the foot
      position.setXYZ(i, x, y, -back - 520 * (x / ACROSS) * (x / ACROSS) + lean);
    }
    return sheet(geometry, false, opacity);
  }
  const curtains = [curtain(0, 0.96), curtain(140, 0.8), curtain(380, 0.7)];
  const lid = sheet(new THREE.PlaneGeometry(2 * ACROSS, 1, 1, 1).rotateX(-Math.PI / 2), true, 0.9);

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
    const next = Storm.sweep({ id: ++count });
    set({ storm: next, age: action === "peak" ? Math.max(0, Storm.ageAtPeak(next, player.position.x, player.position.z)) : 0 });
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

    // Place the wall on the storm's front, lying across the wind.
    const front = Storm.front(storm, age);
    group.visible = storm.kind === "sweep";
    if (group.visible) {
      group.position.set(storm.dirX * front, 0, storm.dirZ * front);
      group.rotation.y = Math.atan2(storm.dirX, storm.dirZ);
      lid.scale.z = storm.depth;
      lid.position.set(0, Storm.CEILING_CLEAR - 30, -storm.depth / 2);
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
    // The curtains fade as you pass through them, so the wall is never a hard plane in your face.
    const light = THREE.MathUtils.clamp(sun.intensity / 2.4, 0.16, 1.5);
    for (const material of materials) {
      material.uniforms.uTime.value = age;
      material.uniforms.uSun.value.copy(sun.color).lerp(WHITE, 0.5).multiplyScalar(light);
      const lidFade = material.uniforms.uLid.value > 0.5 ? THREE.MathUtils.smoothstep(eye.y, Storm.CEILING_CLEAR, Storm.CEILING_CLEAR + 260) : 1;
      material.uniforms.uOpacity.value = material.userData.opacity * (1 - shown) * lidFade;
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
      Storm.windAt(storm, p.x, p.z, wind);
      // The wall comes from upwind. North is -z on the map.
      const bearing = Math.round((Math.atan2(-wind.x, wind.z) / (Math.PI / 4)) + 8) % 8;
      const away = here.wall >= 1000 ? `${(here.wall / 1000).toFixed(1)} km` : `${Math.round(here.wall / 10) * 10} m`;
      text = `Coriolis storm from the ${compass[bearing]} · ${away}`;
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
    get storm() { return storm; },
    get age() { return storm ? age : 0; },
    describe() {
      if (!storm) return "No storm";
      // Worked out here, not read from the last frame: the panel is read while the game is paused.
      const p = player.position, at = Storm.sample(storm, p.x, p.y, p.z, age, {});
      const wall = at.wall > 0 ? `wall ${Math.round(at.wall)} m away` : `wall passed ${Math.round(-at.wall)} m ago`;
      const state = at.intensity < 0.02 ? "clear here" : sheltered() ? "sheltered" : Storm.damageRate(at.intensity) > 0 ? "exposed" : "safe";
      return `Intensity ${at.intensity.toFixed(2)} · ${wall} · ${state}${deps.online() ? "" : " · resume to let it move"}`;
    },
  };
}
