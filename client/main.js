// Entry point: builds the world in order, then runs the frame loop. Everything else is in the
// other modules. Startup order matters here: the map is drawn from one shared random sequence.
import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { createAdminPanel } from "./admin.js";
import { createStormSystem } from "./storm.js";
import { insideFloor } from "./sietch-site.js";
import { buildArrakeen } from "./arrakeen-view.js";
import { createSfxBank } from "./audio.js";
import { renderCamera, updateCameraRig } from "./camera.js";
import { createCraftFX } from "./craft-fx.js";
import { createClimbing } from "./climbing.js";
import {
  buildRockInstances, generateCollisionBVH, getPlayerSurfaceType, getWorldCollisionHitNormal, raycastWorldCollision,
  resolveRockCollisions,
} from "./collision.js";
import { CONFIG, DAY_NIGHT_KEYS, IS_MOBILE, MOON_RENDER_LAYER, PAGE_PARAMS } from "./config.js";
import { updateDesertFX } from "./desert-fx.js";
import { foldGlider } from "./glider.js";
import { createFlight } from "./flight.js";
import { flightInput } from "./flight-motion.js";
import {
  createBlowingSand, createDustSystem, createFootprints, createPostFX, createSandMaterial, createWormBody,
  createWormMaterials, installAtmosphere,
} from "./fx.js";
import { refreshDeathFeedback, refreshHud } from "./hud.js";
import { bindEvents, clearMovementInput, createMobileControlsShim, initMobileControlScheme, syncMobileLookFromCamera } from "./input.js";
import { createKnifeHitFX, updateKnifeCombat, updateKnifeHitFX } from "./knife.js";
import {
  createLasgunBeam, createLasgunRockFX, updateLasgunBeam, updateLasgunCombat, updateLasgunRockFX,
} from "./lasgun.js";
import { createMaulaDustFX, updateMaulaCombat, updateMaulaDustFX, updateMaulaProjectiles } from "./maula.js";
import { updateMovement } from "./movement.js";
import { initMultiplayer, sendMoveUpdate, tickMultiplayer } from "./multiplayer.js";
import { emitNoiseImpulse, updateNoiseHotspots, updateNoiseSystem } from "./noise.js";
import { createNpc, npcs, updateNpcs } from "./npcs.js";
import { createPlayerModels } from "./player-model.js";
import { CALADAN, caladan as planetCaladan, caladanFooting, onCaladan } from "./planets.js";
import { createPortalSystem } from "./portal.js";
import { createRaceHud } from "./race-hud.js";
import { createSandstoneMaterial } from "./scenery.js";
import { wallOverlook } from "./sietch-site.js";
import { buildSietch } from "./sietch.js";
import { createSietchDoors } from "./sietch-doors.js";
import { mulberry32, readStoredServerSeed } from "./seed.js";
import {
  createHoltzmanExplosion, createShieldVisual, updateHoltzmanDeath, updateHoltzmanExplosion,
  updateShieldSystem, updateShieldVisual,
} from "./shield.js";
import {
  createHoltzmanWarningSign, createMesaWeaponSign, createSpiceCarrySign, createWormWarningSign,
} from "./signs.js";
import { createSkyDome, createStarField, updateDayNight } from "./sky.js";
import { createSpaceSystem } from "./space.js";
import { placePlayerOnGround } from "./spawn.js";
import {
  cancelHarvest, createSpiceDepot, createSpiceObjective, updateDroppedSpice, updatePlumeEvent,
  updateSpiceObjective, loadSoloCargo, spillSoloCargo,
} from "./spice.js";
import { glider, keyState, mp, remotePlayers, state, ui, worm, wormRide } from "./state.js";
import { createTrainingDummy, updateShieldedDummy, updateTrainingDummy } from "./targets.js";
import {
  createTerrain, invalidateTerrainTiles, isTerrainVisibleAt, sampleGroundHeight, samplePlayerGroundHeight, setTerrainVisible, updateTerrainTiles,
} from "./terrain.js";
import { createThumper, updateThumper } from "./thumper.js";
import { createRaptorWeapons } from "./raptor-weapons.js";
import { updatePlayerArms } from "./weapon-pose.js";
import { createWormHazard, updateWormBreach } from "./worm-breach.js";
import { updateWormRide } from "./worm-ride.js";
import { updateWormActor, updateWormUiTimers } from "./worm.js";

if (location.protocol === "file:") {
  console.warn("Run npm start and open http://localhost:3001 to play.");
}

export const MAX_SUN_INTENSITY = DAY_NIGHT_KEYS.reduce(
  (max, key) => Math.max(max, key.sunIntensity),
  0
);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x5ab4e8);
scene.fog = new THREE.Fog(0xe2b078, 30, 1320);
// Shared haze and sun rim for every material; must exist before the first render.
export const atmosphere = installAtmosphere();

const StaticCollisionGroup = new THREE.Group();
StaticCollisionGroup.name = "StaticCollisionGroup";
scene.add(StaticCollisionGroup);

export const camera = new THREE.PerspectiveCamera(CONFIG.cameraFov, window.innerWidth / window.innerHeight, 0.1, 2600);
export const CAMERA_BASE_FOV = camera.fov;
camera.rotation.order = "YXZ";
camera.rotation.x = CONFIG.cameraPitchDown;

export let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true });
} catch (error) {
  document.body.classList.remove("spice-booting");
  ui.overlayBody.textContent = "Spice Jam needs WebGL 2 to draw the desert.";
  ui.overlayHint.textContent = "Enable hardware acceleration or try another browser, then reload.";
  ui.overlayCta.style.display = "none";
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = CONFIG.shadowEnabled;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setClearColor(scene.background, 1);
document.body.appendChild(renderer.domElement);

// Final colour pass (glow, grade, tone map). Phones and ?post=0 render directly.
export let postFX = null;
function renderFrame() {
  updateSurfaceVisibility();
  const view = renderCamera();
  if (caladanWorld?.active) {
    // Caladan's overcast is graded in its own shaders, and the sea needs its mirror pass first.
    caladanWorld.update(lastDelta, view);
    caladanWorld.reflect(view);
    renderer.render(scene, view);
    return;
  }
  if (postFX) {
    try {
      postFX.render(scene, view, performance.now() / 1000);
      return;
    } catch (error) {
      console.warn("Post-processing disabled:", error);
      postFX = null;
      renderer.setRenderTarget(null);
    }
  }
  renderer.render(scene, view);
}
export const controls = IS_MOBILE
  ? createMobileControlsShim()
  : new PointerLockControls(camera, document.body);
camera.layers.enable(MOON_RENDER_LAYER);
scene.add(camera);

export const hemiLight = new THREE.HemisphereLight(0x98887c, 0x542610, 0.30);
scene.add(hemiLight);
// Low-frequency fill so silhouettes don't collapse to black during dusk/night.
export const fillLight = new THREE.AmbientLight(0x8c7058, 0.03);
scene.add(fillLight);

export const sun = new THREE.DirectionalLight(0xffdea8, 3.65);
sun.position.set(210, 86, -78);
sun.castShadow = CONFIG.shadowEnabled;
sun.shadow.mapSize.set(CONFIG.shadowMapSize, CONFIG.shadowMapSize);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 520;
sun.shadow.camera.left = -135;
sun.shadow.camera.right = 135;
sun.shadow.camera.top = 135;
sun.shadow.camera.bottom = -135;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.6;
scene.add(sun);
scene.add(sun.target);

export const moonLight = new THREE.DirectionalLight(0xb8c9ea, 0);
moonLight.castShadow = false;
scene.add(moonLight);
scene.add(moonLight.target);

export const moonSurfaceLight = new THREE.DirectionalLight(0xfff1cf, 3.2);
moonSurfaceLight.castShadow = false;
moonSurfaceLight.layers.set(MOON_RENDER_LAYER);
scene.add(moonSurfaceLight);
scene.add(moonSurfaceLight.target);

export const moonSurfaceFill = new THREE.HemisphereLight(0xdfe8ff, 0x4c3f35, 0.85);
moonSurfaceFill.layers.set(MOON_RENDER_LAYER);
scene.add(moonSurfaceFill);

export const skyDome = createSkyDome();
export const stars = createStarField();

export const { createPlayer } = createPlayerModels({ CONFIG, scene, createShieldVisual });
export const player = createPlayer();
export const audioState = {
  enabled: false,
  footstepTimer: 0,
};
export const sfx = createSfxBank();

export const queryParams = new URLSearchParams(window.location.search);
const _urlSeed = queryParams.get("seed");
const DEFAULT_MAP_SEED = 0x758d98;

const storedServerSeed = readStoredServerSeed();
// The server's own seed (seed.js) comes first, so a first visit does not build a guessed
// map and then reload for the real one.
const serverSeed = queryParams.has("solo") || !Number.isFinite(window.SPICE_SERVER_SEED) ? null : window.SPICE_SERVER_SEED >>> 0;
export const MAP_SEED = _urlSeed
  ? (parseInt(_urlSeed, 16) >>> 0)
  : (serverSeed ?? storedServerSeed ?? DEFAULT_MAP_SEED);
export const rng = mulberry32(MAP_SEED);
export const portalInboundParams = queryParams;

// Only explicit solo sessions can use a painted map. Networked games use
// the same chart as the server, including while disconnected.
const chart = queryParams.has("solo") ? queryParams.get("chart") || "" : "";
export const terrain = GameWorld.createTerrain(MAP_SEED, rng, chart);
terrain.city = GameWorld.CONFIG.arrakeen;
export const ROCK_PATCHES = terrain.rockPatches;

export const mobileInput = {
  moveX: 0,
  moveY: 0,
  boost: false,
  magnitude: 0,
  lookYaw: camera.rotation.y,
  lookPitch: camera.rotation.x,
  active: false,
};

const frameTimer = new THREE.Timer();
frameTimer.connect(document);
export const climbing = createClimbing();
export let offlineTeam = PAGE_PARAMS.get("team"); // the admin panel can change this in solo play
export const rockMaterial = createSandstoneMaterial({ seed: MAP_SEED, drift: 0.25 });

ui.hudSeed.textContent = `Seed: ${MAP_SEED.toString(16).toUpperCase().padStart(6, "0")}`;
export const sandMaterial = createSandMaterial({ detail: IS_MOBILE ? 0 : 1 });

createTerrain();
const { visualGroup: rockMesh, collisionMesh: rockCollisionMesh, monuments: rockMonuments } = buildRockInstances();
StaticCollisionGroup.add(rockMesh);
const arrakeen = terrain.city ? buildArrakeen(terrain.city, { shadows: CONFIG.shadowEnabled }) : null;
if (arrakeen) scene.add(arrakeen.group);
export let worldCollisionMesh;
let sietch;
let heighlinerCollider = null;
export const sietchDoors = createSietchDoors({ player, radius: CONFIG.playerCollisionRadius });
function placeSietch() {
  if (queryParams.has("solo")) {
    terrain.overlook = Object.assign(terrain.overlook ?? {}, wallOverlook(terrain));
  }
  const site = terrain.overlook?.site;
  if (site) sietch ??= buildSietch(sandMaterial.userData.uniforms.uNoise, sandMaterial.userData.uniforms.uSietchOpen);
  if (sietch) {
    const origin = sandMaterial.userData.uniforms.uSietch.value;
    if (site) origin.set(site.x, site.y, site.z);
    else origin.set(1e6, 0, 0);
    sietch.model.position.copy(origin);
    sietch.collider.position.copy(origin);
    sietch.model.visible = !!site;
    StaticCollisionGroup.add(sietch.model);
  }
  if (worldCollisionMesh) {
    scene.remove(worldCollisionMesh);
    worldCollisionMesh.geometry.dispose();
    worldCollisionMesh.material.dispose();
  }
  const shapes = new THREE.Group().add(rockCollisionMesh);
  if (arrakeen) shapes.add(arrakeen.collisionMesh);
  if (site) shapes.add(sietch.collider);
  if (heighlinerCollider) shapes.add(heighlinerCollider);
  sietchDoors.attach(site ? sietch : null, site);
  worldCollisionMesh = generateCollisionBVH(shapes);
}
placeSietch();
export const wormMaterials = createWormMaterials();
export const wormHazard = createWormHazard();
export const dustFX = createDustSystem(scene, { capacity: IS_MOBILE ? 900 : 2600 });
export const craftFX = createCraftFX({
  scene, camera, dustFX, groundAt: sampleGroundHeight, noise: sandMaterial.userData.uniforms.uNoise.value,
});
export const wormBody = createWormBody(scene, {
  materials: wormMaterials,
  groundHeight: sampleGroundHeight,
  shadows: CONFIG.shadowEnabled,
  segments: IS_MOBILE ? 14 : 20,
});
export const breachStyle = { kind: "rise", dirX: 1, dirZ: 0, lean: 0 };
// Raptor Scout ornithopters (flight.js). Declared here because animate() reads it.
export const flight = createFlight({
  scene, camera, player,
  touch: IS_MOBILE,
  loadCargo: loadSoloCargo,
  bag: () => state.spiceCarry,
  spill: spillSoloCargo,
  pads: GameWorld.aircraftPads(terrain),
  shadows: CONFIG.shadowEnabled,
  // Over Caladan a craft stays above the sea, not the sea bed.
  groundAt: (x, z) => (onCaladan(x, z) ? Math.max(0, sampleGroundHeight(x, z)) : sampleGroundHeight(x, z)),
  raycast: (origin, direction, maxDistance) => raycastWorldCollision(origin, direction, maxDistance),
  pushOut: (delta, velocity) => resolveRockCollisions(delta, velocity),
  worldHalf: (CONFIG.worldSize * 0.5) - 12,
  onSand: (x, z) => !onCaladan(x, z) && !GameWorld.isBedrock(terrain, x, z) &&
    !ROCK_PATCHES.some((patch) => Math.hypot(x - patch.x, z - patch.z) <= patch.radius),
  online: () => mp.connected,
  team: () => mp.team,
  localId: () => mp.socket?.id,
  emit: (event, data) => mp.emit(event, data),
  sendMove: () => sendMoveUpdate(),
  normalOf: (hit, out) => getWorldCollisionHitNormal(hit, out),
  onDamaged: () => {
    state.damageFlashTimer = Math.max(state.damageFlashTimer, 0.16);
    sfx.armorHit.play();
    craftFX.shock(0.3);
  },
  onDestroyed: (position, craft, wasOurs) => {
    if (!mp.connected) spillSoloCargo(craft);
    craftFX.explode(position);
    sfx.craftBlast.play({ volumeMultiplier: Math.min(1, 240 / (60 + camera.position.distanceTo(position))) });
    if (wasOurs && !mp.connected) { // solo: the pilot goes down with the craft
      state.playerHealth = 0;
      state.holtzmanDeathTimer = 2.0;
    }
  },
  remotePlayers,
  blocked: () => isPlayerDown() || glider.active || glider.wormLeap || wormRide.active || climbing.state.mode !== "none",
  onBoard: () => { cancelHarvest(); state.shieldActive = false; climbing.reset(); },
});

// Orbit hides the surface altogether. During descent the city can still be
// beyond the loaded tiles even after the ground under the camera returns.
function updateSurfaceVisibility() {
  const site = terrain.city;
  if (arrakeen) arrakeen.group.visible = isTerrainVisibleAt(site.x, site.z, site.halfX, site.halfZ);
  for (const { model, mode, down, skidOffset } of flight.crafts) {
    const { x, y, z } = model.group.position;
    const parked = mode === "landed" && !GameWorld.isOnHeighlinerDeck(x, y - skidOffset, z);
    const inCity = arrakeen && Math.abs(x - site.x) <= site.halfX && Math.abs(z - site.z) <= site.halfZ;
    model.group.visible = !down && (!parked || (inCity ? arrakeen.group.visible : isTerrainVisibleAt(x, z)));
  }
}

function isPlayerDown() {
  return state.wormPhase === "devour" || state.wormPhase === "recover" || state.holtzmanDeathTimer > 0 || state.pvpDead;
}
// The pilot's frame: flight replaces walking, and wings are loud but leave no footprints.
function updateFlight(delta) {
  if (isPlayerDown()) {
    if (state.wormPhase === "devour") flight.swallowed();
    else flight.forceExit();
    return;
  }
  const key = (code) => (keyState[code] ? 1 : 0);
  const active = controls.isLocked && !state.paused;
  const result = flight.fly(delta, flightInput(key, active, IS_MOBILE ? mobileInput : null, flight.pilot.armed));
  state.surfaceType = result.airborne ? "air" : getPlayerSurfaceType(player.position.y, 0);
  updateNoiseSystem(delta, { horizSpeed: 0, crouchActive: false, runActive: false });
  if (result.noise > 0) emitNoiseImpulse(result.noise);
}
// Reins: two ropes from the rider's hand to hooks set in the worm ahead of them.
export const rideReins = (() => {
  const ropeMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2c1e, roughness: 0.95 });
  const hookMaterial = new THREE.MeshStandardMaterial({ color: 0x8d8674, roughness: 0.45, metalness: 0.7 });
  const ropeGeometry = new THREE.CylinderGeometry(0.07, 0.07, 1, 6);
  const hookGeometry = new THREE.ConeGeometry(0.22, 0.9, 6);
  const ropes = [];
  const hooks = [];
  for (let i = 0; i < 2; i += 1) {
    const rope = new THREE.Mesh(ropeGeometry, ropeMaterial);
    const hook = new THREE.Mesh(hookGeometry, hookMaterial);
    rope.visible = false;
    hook.visible = false;
    rope.frustumCulled = false;
    scene.add(rope, hook);
    ropes.push(rope);
    hooks.push(hook);
  }
  return { ropes, hooks, hand: new THREE.Vector3(), anchor: new THREE.Vector3(), span: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), figure: null, pose: 0 };
})();
export const footprints = createFootprints(scene, { capacity: IS_MOBILE ? 120 : 240, life: 22 });
export const blowingSand = createBlowingSand(scene, {
  sheetCount: IS_MOBILE ? 36 : 72,
  moteCount: IS_MOBILE ? 90 : 220,
});

dustFX.setViewport(window.innerHeight, CAMERA_BASE_FOV);
blowingSand.setViewport(window.innerHeight, CAMERA_BASE_FOV);
if (!IS_MOBILE && queryParams.get("post") !== "0"
    && (renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float"))) {
  try {
    // High-density screens need less multisampling for the same edge quality.
    postFX = createPostFX(renderer, { samples: window.devicePixelRatio > 1.5 ? 2 : 4 });
  } catch (error) {
    console.warn("Post-processing unavailable:", error);
  }
}
export const spaceSystem = createSpaceSystem({
  scene,
  camera,
  player,
  skyDome,
  stars,
  atmosphere,
  setTerrainVisible,
  surfaceGroup: StaticCollisionGroup,
  blowingSand,
  heighlinerConfig: GameWorld.HEIGHLINER,
});
// The Heighliner is solid exactly where it is drawn: its hull, hold and cargo join the world collider.
heighlinerCollider = spaceSystem.heighliner.collider;
placeSietch();
// The Coriolis storm (storm.js): called from the admin panel, or online with the server's key.
export const stormSystem = createStormSystem({
  scene, camera, player, sun, hemiLight, skyDome, atmosphere, state, audioState, terrain,
  raycast: (origin, direction, distance) => raycastWorldCollision(origin, direction, distance),
  online: () => mp.connected,
  emit: (event, data) => mp.emit(event, data),
  piloting: () => flight.piloting,
  flying: () => flight.piloting && flight.mode !== "landed",
  indoors: () => {
    const site = terrain.overlook?.site;
    return Boolean(site && Number.isFinite(insideFloor(site, player.position.x, player.position.z))
      && player.position.y < insideFloor(site, player.position.x, player.position.z) + 16);
  },
  groundAt: (x, z) => samplePlayerGroundHeight(x, z),
  spaceFactor: () => spaceSystem.spaceFactor,
  adminKey: queryParams.get("stormkey"),
});
export const thumper = createThumper();
export const raptorWeapons = createRaptorWeapons();
export const spiceObjective = createSpiceObjective();
export const updateRaceHud = createRaceHud(scene);
// One bank per team base (rock patches 0 and 1). Offline play uses the first.
export const spiceDepots = { fremen: createSpiceDepot(ROCK_PATCHES[0]), harkonnen: createSpiceDepot(ROCK_PATCHES[1]) };
export const spiceDepot = spiceDepots.fremen;
export function homeDepot() {
  return (mp.connected && spiceDepots[mp.team]) || spiceDepot;
}
export const portalSystem = createPortalSystem();
export const trainingDummy = createTrainingDummy();
export const shieldedDummies = [
  createTrainingDummy({ offsetX: -16, offsetZ: 3, hasShield: true }),
  createTrainingDummy({ offsetX: -25, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -50, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -80, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -110, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -150, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -200, offsetZ: 0, hasShield: true }),
  createTrainingDummy({ offsetX: -250, offsetZ: 0, hasShield: true }),
];

const mesaWeaponSign = createMesaWeaponSign();
const holtzmanWarningSign = createHoltzmanWarningSign();
const wormWarningSign = createWormWarningSign();
const spiceCarrySign = createSpiceCarrySign();
export const lasgunBeam = createLasgunBeam();
export const holtzmanExplosion = createHoltzmanExplosion();
export const lasgunRockFX = createLasgunRockFX();
export const maulaDustFX = createMaulaDustFX();
export const knifeHitFX = createKnifeHitFX();
placePlayerOnGround();
portalSystem.applyInitialSpawn();
const mesaNpcSpawns = [
  {
    dx: 48, dz: 18, shielded: false,
    patrol: { type: "line", dirX: 1, dirZ: 0, range: 11, speed: 0.9 },
  },   // near lateral patrol
  {
    dx: -56, dz: 26, shielded: false,
    patrol: { type: "line", dirX: 0, dirZ: 1, range: 9, speed: 1.05 },
  },  // near forward/back patrol
  { dx: 74, dz: -14, shielded: false },  // mid
  { dx: -70, dz: 54, shielded: true },   // mid shielded (visible side)
  {
    dx: 102, dz: 42, shielded: false,
    patrol: { type: "circle", radius: 10, speed: 0.55 },
  },  // farther circular patrol
  { dx: 26, dz: 88, shielded: true },    // farther shielded (in front arc)
];
for (const spawn of mesaNpcSpawns) {
  npcs.push(
    createNpc(
      CONFIG.playerStart.x + spawn.dx,
      CONFIG.playerStart.z + spawn.dz,
      { hasShield: spawn.shielded, patrol: spawn.patrol }
    )
  );
}
const syncFlightButtons = await initMobileControlScheme().catch((error) => {
  console.warn("[mobile] Control init failed", error);
});
bindEvents();
updateDayNight(0);
refreshHud();
updateSurfaceVisibility();
renderer.render(scene, camera);
frameTimer.reset();
// Admin panel (admin.js): solo-play test switches.
const adminPanel = createAdminPanel({
  available: () => !mp.connected,
  team: () => (offlineTeam === "harkonnen" ? "harkonnen" : "fremen"),
  setTeam: (team) => {
    offlineTeam = team;
    climbing.reset();
    glider.enabled = PAGE_PARAMS.has("solo") && team !== "harkonnen";
    if (!glider.enabled && glider.active) foldGlider();
  },
  teleport: (x, z, yaw) => {
    foldGlider();
    player.position.set(x, samplePlayerGroundHeight(x, z) + CONFIG.playerStandHeight, z);
    player.userData.velocity.set(0, 0, 0);
    camera.rotation.y = yaw;
    state.spawnProtectionTimer = 0;
    climbing.reset();
  },
  bases: [
    { label: "Fremen", x: ROCK_PATCHES[0].x, z: ROCK_PATCHES[0].z },
    { label: "Harkonnen", x: ROCK_PATCHES[1].x, z: ROCK_PATCHES[1].z },
  ],
  monuments: rockMonuments,
  setDayTime: (value) => { state.adminDayTime = value; },
  storm: stormSystem,
  allWeapons: () => raptorWeapons.ordnance.allWeapons,
  toggleWeapons: () => raptorWeapons.ordnance.toggleWeapons(),
  boardThopter: id => {
    if (mp.connected || isPlayerDown() || wormRide.active) return;
    const craft = flight.crafts.find(c => c.id === id);
    if (!craft || craft === flight.pilot) return;
    if (craft.down) return flight.say("Waiting for " + craft.label + " to respawn");
    if (flight.piloting && flight.mode !== "landed") return flight.say("Land before switching thopters");
    if (flight.piloting) flight.exited();
    foldGlider();
    climbing.reset();
    flight.boarded(id);
    syncMobileLookFromCamera();
  },
  visitField: () => {
    if (mp.connected) return;
    if (flight.pilot?.armed) {
      flight.landAtField();
    } else if (!flight.piloting && !wormRide.active) {
      const { x, y, z } = ThopterKit.field;
      foldGlider();
      climbing.reset();
      player.position.set(x - 43, y + 0.25, z + 42);
      player.userData.velocity.set(0, 0, 0);
      camera.rotation.set(-0.12, -Math.PI / 2, 0, "YXZ");
      syncMobileLookFromCamera();
    }
  },
  callWorm: () => {
    const p = player.position;
    worm.state = "retreat";
    worm.retreatTime = 0;
    worm.position.set(p.x + 22, 0, p.z - 8);
    worm.velocity.set(6, 0, -6);
    worm.targetHotspot = new THREE.Vector3(p.x + 900, 0, p.z - 900);
  },
  restore: () => {
    state.playerHealth = CONFIG.playerMaxHealth;
    climbing.state.energy = 1;
    if (!mp.connected && flight.pilot?.armed) ThopterKit.service(flight.pilot);
  },
});
setInterval(adminPanel.refresh, 1500); // hides itself once a server connection is made

let atlasDialog, caladan;
// Caladan as part of this game (planets.js): the same character walks both worlds.
let caladanWorld = null, lastDelta = 0;
const desertFog = scene.fog;
function setPlanet(overseas) {
  caladanWorld.setActive(overseas);
  scene.fog = overseas ? caladanWorld.fog : desertFog;
  for (const item of [sun, hemiLight, fillLight, moonLight, skyDome.mesh, stars, blowingSand.group,
    ...[skyDome.moonA, skyDome.moonB].flatMap((m) => [m.moon, m.glowOuter, m.glowInner, m.aura])])
    if (item) item.visible = !overseas;
  setTerrainVisible(!overseas);
  if (overseas) {
    camera.far = 4600;
    camera.near = 0.1;
    camera.updateProjectionMatrix();
  }
  if (overseas) {
    scene.background.copy(caladanWorld.sky);
    atmosphere.uniforms.atmoParams.value.w = 0; // no desert sun rim under the cloud
  }
}
let caladanLoading;
function loadCaladan() {
  return caladanLoading ??= import("./caladan-world.js").then(({ createCaladanWorld }) => {
    planetCaladan.world = caladanWorld = createCaladanWorld({ scene, renderer, mobile: IS_MOBILE });
  });
}
// Where the Guild will carry a Lighter from each Heighliner's hold. Solo for now: the server
// does not know Caladan's islands yet.
const guildRoutes = {
  arrakis: [{
    label: "CALADAN · WESTERN ARCHIPELAGO",
    name: "CALADAN ORBIT",
    prepare: loadCaladan,
    arrive: () => loadCaladan().then(() => {
      const berth = caladanWorld.toWorld(caladanWorld.orbit.berth);
      flight.arriveByLighter({ x: berth.x, y: berth.y, z: berth.z, yaw: 0 });
      camera.rotation.set(-0.084, Math.PI, 0, "YXZ");
      syncMobileLookFromCamera();
    }),
  }],
  caladan: [{
    label: "ARRAKIS · ARRAKEEN ORBIT",
    name: "ARRAKIS · ARRAKEEN ORBIT",
    arrive: () => flight.arriveByLighter(),
  }],
};
async function visitCaladan(at) {
  await loadCaladan();
  const spot = caladanWorld.toWorld(at === "hideout" ? caladanWorld.cove.start : caladanWorld.harbour.arrival);
  foldGlider();
  climbing.reset();
  player.position.set(spot.x, caladanFooting(spot.x, spot.z, spot.y) + CONFIG.playerStandHeight, spot.z);
  player.userData.velocity.set(0, 0, 0);
  player.userData.grounded = true;
  player.rotation.y = at === "hideout" ? 0 : Math.PI;
  camera.rotation.set(-0.12, at === "hideout" ? Math.PI : 0, 0, "YXZ");
  syncMobileLookFromCamera();
  state.spawnProtectionTimer = 0;
  updateCameraRig(1);
}
if (queryParams.has("solo") && queryParams.get("planet") === "caladan") await visitCaladan(queryParams.get("at"));
if (queryParams.has("solo")) {
  const { createAtlasView } = await import("./atlas-view.js");
  const { createCaladan } = await import("./caladan.js");
  const port = ThopterKit.field;
  caladan = createCaladan({
    renderer, camera, player, controls, port, sfx, mobile: IS_MOBILE, clearInput: clearMovementInput,
    arriveByLighter: flight.arriveByLighter,
  });
  if (queryParams.has("port") || queryParams.has("caladan")) {
    player.position.set(port.x, port.y + CONFIG.playerStandHeight, port.z);
    player.rotation.y = Math.PI;
    camera.rotation.set(-0.05, 0, 0, "YXZ");
    updateCameraRig(1);
    updateTerrainTiles(port.x, port.z, Infinity);
    if (queryParams.has("caladan")) caladan.preview(queryParams);
  }
  atlasDialog = createAtlasView({
    terrain, player, controls, startOpen: queryParams.has("atlas") && !queryParams.has("caladan"),
    blocked: () => {
      if (glider.active || glider.wormLeap) return "Land before changing locations.";
      if (flight.piloting || wormRide.active) return "Dismount before changing locations.";
      if (isPlayerDown()) return "Wait for respawn to explore.";
      return "";
    },
    visit: ({ x, z, yaw, pitch = -0.18 }, revised) => {
      cancelHarvest();
      if (revised) {
        terrain.atlas = revised;
        placeSietch();
        invalidateTerrainTiles();
        // Reproject the frontier fields without resetting cargo or yield.
        for (const node of spiceObjective.nodes) {
          if (node.id < GameWorld.CONFIG.frontierStart || node.type !== "small") continue;
          const spawn = GameWorld.spicePosition(MAP_SEED, node.id, node.respawnCount, node.type, spiceObjective.nodes, terrain);
          node.x = spawn.x;
          node.z = spawn.z;
          node.group.position.set(node.x, sampleGroundHeight(node.x, node.z), node.z);
          spiceObjective.refreshNodeVisual(node);
        }
      }
      climbing.reset();
      player.userData.collisionNormal.set(0, 0, 0);
      player.userData.cliff = null;
      player.position.set(x, samplePlayerGroundHeight(x, z) + CONFIG.playerStandHeight, z);
      player.userData.velocity.set(0, 0, 0);
      player.userData.grounded = true;
      player.rotation.y = yaw + Math.PI;
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      syncMobileLookFromCamera();
      updateCameraRig(1);
      updateTerrainTiles(camera.position.x, camera.position.z, Infinity);
      state.spawnProtectionTimer = 0;
    },
  });
}

animate();
initMultiplayer();

function animate() {
  requestAnimationFrame(animate);
  frameTimer.update();
  if (atlasDialog?.open) return;
  const delta = Math.min(frameTimer.getDelta(), 0.05);
  lastDelta = delta;
  if (caladan?.update(delta)) return;
  const overseas = Boolean(caladanWorld) && onCaladan(player.position.x, player.position.z);
  if (caladanWorld && overseas !== caladanWorld.active) setPlanet(overseas);
  // Offline pause (Esc/alt-tab after starting) freezes the world; the shared online world never pauses.
  if (state.paused && state.hasPlayed && !mp.connected) {
    updateCameraRig(delta);
    refreshHud();
    renderFrame();
    return;
  }
  if (!overseas) updateDayNight(delta);
  caladan?.checkPort(keyState.KeyE, !flight.piloting && !glider.active && !wormRide.active &&
    climbing.state.mode === "none" && !isPlayerDown());
  spaceSystem.update(delta, {
    overseas,
    zone: overseas ? (player.position.y > 950 ? "CALADAN ORBIT" : player.position.y > 450 ? "CALADAN · STRATOSPHERE" : "CALADAN") : "",
    routes: !queryParams.has("solo") || mp.connected ? null
      : !overseas ? guildRoutes.arrakis
      : flight.isLighter && flight.mode !== "landed" && caladanWorld.inHold(player.position) ? guildRoutes.caladan : null,
    piloting: flight.piloting,
    isLighter: flight.isLighter,
    landed: flight.mode === "landed",
    interact: keyState.KeyE && !state.paused && controls.isLocked,
    locked: controls.isLocked,
  });
  if (!overseas) stormSystem.update(delta); // after the sky and space have set this frame's fog and light
  arrakeen?.update(sun.intensity);
  updateWormUiTimers(delta);
  updateShieldSystem(delta);
  flight.syncRemoteCrafts();
  if (flight.piloting) updateFlight(delta);
  else if (glider.active || glider.wormLeap || !updateWormRide(delta)) updateMovement(delta);
  flight.update(delta, { interact: state.flightInteractQueued && !state.paused && controls.isLocked });
  state.flightInteractQueued = false;
  syncFlightButtons?.();
  sietchDoors.update(delta, keyState.KeyE && !state.paused && controls.isLocked && !flight.piloting);
  if (sietchDoors.prompt && !flight.piloting) flight.say(sietchDoors.prompt, 0.12);
  raptorWeapons.update(delta);
  updateKnifeCombat(delta);
  updateMaulaCombat(delta);
  updateMaulaProjectiles(delta);
  updatePlayerArms(delta);
  updateShieldVisual(delta);
  updateThumper(delta);
  updateTrainingDummy(delta);
  for (const sd of shieldedDummies) updateShieldedDummy(delta, sd);
  updateLasgunBeam(delta);
  updateLasgunCombat(delta); // draws the beam, so it follows the update that aims it
  updateLasgunRockFX(delta);
  updateMaulaDustFX(delta);
  updateKnifeHitFX(delta);
  updateHoltzmanExplosion(delta);
  updateHoltzmanDeath(delta);
  updateNoiseHotspots(delta);
  if (!mp.connected) updateWormActor(delta);
  updateWormBreach(delta);
  craftFX.update(delta, flight.crafts);
  if (!overseas) updateDesertFX(delta);
  updateTerrainTiles(camera.position.x, camera.position.z);
  updateSpiceObjective(delta);
  portalSystem.update(delta);
  updatePlumeEvent(delta);
  updateDroppedSpice(delta);
  updateNpcs(delta);
  tickMultiplayer(delta);
  updateCameraRig(delta);
  refreshHud();
  refreshDeathFeedback();
  renderFrame();
}
