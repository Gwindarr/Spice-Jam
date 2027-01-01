// Entry point: builds the world in order, then runs the frame loop. Everything else is in the
// other modules. Startup order matters here: the map is drawn from one shared random sequence.
// The atlas supplies world geography, which the flight and patrol rules read on load.
import "../shared/tuning.js";
import "../shared/worm-attraction.js";
import "../shared/storm.js";
import "../shared/harvester.js";
import "../shared/atlas.js";
import "../shared/world.js";
import "../shared/worm-pursuit.js";
import "../shared/thopter-hitboxes.js";
import "../shared/thopter-kit.js";
import "../shared/patrol.js";
import * as THREE from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { guardLook } from "./player/look-guard.js";
import { createAdminPanel } from "./admin.js";
import { createStormSystem } from "./world/arrakis/storm.js";
import { createHarvester } from "./vehicles/harvester.js";
import { insideFloor } from "./world/arrakis/sietch-site.js";
import { buildArrakeen } from "./world/arrakis/arrakeen-view.js";
import { createAtomicFX } from "./effects/atomic-fx.js";
import { createSfxBank } from "./audio/bank.js";
import { renderCamera, updateCameraRig } from "./player/camera.js";
import { createCraftFX } from "./effects/craft-fx.js";
import { createClimbing } from "./player/climbing.js";
import {
  buildRockInstances, generateCollisionBVH, getPlayerSurfaceType, getWorldCollisionHitNormal, raycastWorldCollision,
  resolveRockCollisions,
} from "./world/collision.js";
import { CONFIG, DAY_NIGHT_KEYS, IS_MOBILE, MOON_RENDER_LAYER, OPERATION, PAGE_PARAMS, TEST_SITE } from "./config.js";
import { buildSettlements, safra, safraPad, sites } from "./world/arrakis/strongholds.js";
import { createOperation } from "./missions/operation.js";
import { updateLocalPose } from "./player/local-pose.js";
import { desertWind, windGust, updateDesertFX } from "./effects/desert-fx.js";
import { foldGlider } from "./player/glider.js";
import { createFlight } from "./vehicles/flight.js";
import { createPatrolView } from "./missions/patrol-view.js";
import { flightInput } from "./vehicles/flight-motion.js";
import {
  createBlowingSand, createDustSystem, createFootprints, createPostFX, createSandMaterial, createWormBody,
  createWormMaterials, installAtmosphere,
} from "./effects/fx.js";
import { refreshDeathFeedback, refreshHud } from "./hud.js";
import { bindEvents, clearMovementInput, createMobileControlsShim, initMobileControlScheme, syncMobileLookFromCamera } from "./player/input.js";
import { createWeaponController } from "./weapons/controller.js";
import { registerTrainingDummy } from "./weapons/training-dummies.js";
import { createKnifeHitFX, updateKnifeCombat, updateKnifeHitFX } from "./weapons/knife.js";
import { createLasgunEffects } from "./effects/lasgun.js";
import { updateLasgunBeam, updateLasgunCombat } from "./weapons/lasgun.js";
import { createMaulaDustFX, updateMaulaCombat, updateMaulaDustFX, updateMaulaProjectiles } from "./weapons/maula.js";
import { updateMovement } from "./player/movement.js";
import { initMultiplayer, sendMoveUpdate, tickMultiplayer } from "./multiplayer/connection.js";
import { emitNoiseHotspot, emitNoiseImpulse, updateNoiseHotspots, updateNoiseSystem } from "./worms/noise.js";
import { updateBlood } from "./effects/blood.js";
import { updateDeaths } from "./player/death.js";
import { updateLasgunDeaths } from "./weapons/lasgun-death.js";
import { createNpc, npcs, updateNpcs } from "./missions/npcs.js";
import { wreckBlast } from "./blast.js";
import { createPlayerModels, updateCrouch } from "./player/player-model.js";
import { CALADAN, caladan as planetCaladan, caladanFooting, onCaladan } from "./world/planets.js";
import { createPortalSystem } from "./world/space/portal.js";
import { createRaceHud } from "./missions/race-hud.js";
import { createSandstoneMaterial } from "./world/arrakis/scenery.js";
import { wallOverlook } from "./world/arrakis/sietch-site.js";
import { buildSietch } from "./world/arrakis/sietch.js";
import { createSietchDoors } from "./world/arrakis/sietch-doors.js";
import { mulberry32, readStoredServerSeed } from "./world/seed.js";
import {
  createShieldVisual, triggerHoltzmanDetonation, updateHoltzmanDeath,
  updateShieldSystem, updateShieldVisual,
} from "./shield.js";
import {
  createHoltzmanWarningSign, createMesaWeaponSign, createSpiceCarrySign, createWormWarningSign,
} from "./world/arrakis/signs.js";
import { createSkyDome, createStarField, updateDayNight } from "./effects/sky.js";
import { createSpaceSystem } from "./world/space/space.js";
import { placePlayerOnGround } from "./player/spawn.js";
import {
  cancelHarvest, createSpiceDepot, createSpiceObjective, updateDroppedSpice, updatePlumeEvent,
  updateSpiceObjective, loadSoloCargo, setSpiceNodeActive, spillSoloCargo,
} from "./missions/spice.js";
import { glider, keyState, mp, remotePlayers, state, ui, worm, wormRide } from "./state.js";
import { createTrainingDummy, updateShieldedDummy, updateTrainingDummy } from "./targets.js";
import {
  createTerrain, getSurfaceType, invalidateTerrainTiles, isTerrainVisibleAt, sampleGroundHeight, samplePlayerGroundHeight, setTerrainVisible, updateTerrainTiles,
} from "./world/arrakis/terrain.js";
import { createThumper, updateThumper } from "./worms/thumper.js";
import { createRaptorWeapons } from "./vehicles/raptor-weapons.js";
import { updatePlayerArms } from "./weapons/weapon-pose.js";
import { createWormHazard, updateWormBreach } from "./worms/worm-breach.js";
import { createRideReins, updateWormRide } from "./worms/worm-ride.js";
import { updateWormActor, updateWormHiss, updateWormUiTimers } from "./worms/worm.js";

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
// Registered after the controls, but in the capture phase, so it sees each reading first.
export const lookGlitches = [];
if (!IS_MOBILE) guardLook(document, (size) => {
  lookGlitches.push({ at: Math.round(performance.now()), size });
  if (lookGlitches.length > 50) lookGlitches.shift();
  if (TEST_SITE) console.info("Ignored a false mouse reading of " + size + " px");
});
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

// Night's key light. It shines from the brighter moon; its blue cast turns the sand silver.
export const moonLight = new THREE.DirectionalLight(0x7096ff, 0);
moonLight.castShadow = false;
scene.add(moonLight);
scene.add(moonLight.target);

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
if (OPERATION) terrain.sites = sites;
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
export let offlineTeam = PAGE_PARAMS.get("team") || (OPERATION ? "fremen" : null); // the admin panel can change this in solo play
export const rockMaterial = createSandstoneMaterial({ seed: MAP_SEED, drift: 0.25 });

ui.hudSeed.textContent = `Seed: ${MAP_SEED.toString(16).toUpperCase().padStart(6, "0")}`;
export const sandMaterial = createSandMaterial({ detail: IS_MOBILE ? 0 : 1 });

createTerrain();
const { visualGroup: rockMesh, collisionMesh: rockCollisionMesh, monuments: rockMonuments } = buildRockInstances();
StaticCollisionGroup.add(rockMesh);
const arrakeen = terrain.city ? buildArrakeen(terrain.city, { shadows: CONFIG.shadowEnabled }) : null;
if (arrakeen) scene.add(arrakeen.group);
const settlements = OPERATION ? buildSettlements(scene) : null;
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
  if (settlements) shapes.add(settlements.collision);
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
export const atomicFX = createAtomicFX({
  scene, camera, sun, dustFX, craftFX, groundAt: sampleGroundHeight, noise: sandMaterial.userData.uniforms.uNoise.value,
  sound: sfx.holtzmanBlast, flash: ui.explosionFlash, mobile: IS_MOBILE, duration: CONFIG.holtzmanExplosionDuration,
});
export const wormBody = createWormBody(scene, {
  materials: wormMaterials,
  groundHeight: sampleGroundHeight,
  shadows: CONFIG.shadowEnabled,
  segments: IS_MOBILE ? 14 : 20,
});
export const breachStyle = { kind: "rise", dirX: 1, dirZ: 0, lean: 0 };
// Raptor Scout ornithopters (flight.js). Declared here because animate() reads it.
const pads = GameWorld.aircraftPads(terrain);
if (OPERATION) {
  pads.push(safraPad);
  // Face west along the escort route so both missions launch towards the fight.
  pads.find(p => p.id === "arrakeen").yaw = -Math.PI / 2;
}
export const flight = createFlight({
  scene, camera, player,
  touch: IS_MOBILE,
  loadCargo: loadSoloCargo,
  bag: () => state.spiceCarry,
  spill: spillSoloCargo,
  detonate: triggerHoltzmanDetonation,
  onShield: active => sfx.shieldToggle.play({ volumeMultiplier: 0.8, playbackRate: active ? 1.04 : 0.86 }),
  pads,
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
  onDestroyed: (position, craft, wasOurs, cause) => {
    if (!mp.connected) spillSoloCargo(craft);
    // An atomic hit already has its own flash, pressure wave and delayed report.
    if (cause === "atomic_holtzman") craftFX.shatter(position);
    else {
      craftFX.explode(position);
      sfx.craftBlast.play({ volumeMultiplier: Math.min(1, 240 / (60 + camera.position.distanceTo(position))) });
    }
    wreckBlast(position, craft, cause);
    if (wasOurs) state.lostWithCraft = true;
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
  if (settlements) for (const { site, group } of settlements.models) {
    group.visible = isTerrainVisibleAt(site.x, site.z, site.radius, site.radius);
  }
  for (const { model, mode, down, skidOffset } of flight.crafts) {
    const { x, y, z } = model.group.position;
    const parked = mode === "landed" && !GameWorld.isOnHeighlinerDeck(x, y - skidOffset, z);
    const inCity = arrakeen && Math.abs(x - site.x) <= site.halfX && Math.abs(z - site.z) <= site.halfZ;
    const surfaceVisible = onCaladan(x, z) ? caladanWorld?.active
      : inCity ? arrakeen.group.visible : isTerrainVisibleAt(x, z);
    model.group.visible = !down && (!parked || surfaceVisible);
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
export const rideReins = createRideReins();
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
    if (settlements?.models.some(({ site }) => {
      const dx = player.position.x - site.x, dz = player.position.z - site.z;
      const inside = site.home ? dx > -35 && dx < 3 && Math.abs(dz) < 31 : dz > -17 && dz < 3 && Math.abs(dx) < 8;
      return inside && player.position.y < site.y + (site.home ? 15 : 11);
    })) return true;
    return Boolean(site && Number.isFinite(insideFloor(site, player.position.x, player.position.z))
      && player.position.y < insideFloor(site, player.position.x, player.position.z) + 16);
  },
  groundAt: (x, z) => samplePlayerGroundHeight(x, z),
  spaceFactor: () => spaceSystem.spaceFactor,
  adminKey: queryParams.get("stormkey"),
});
// The Sandcomb harvester: run by the server in a match, and by the same rules here in solo play.
export const harvester = createHarvester({
  scene,
  groundHeight: (x, z) => sampleGroundHeight(x, z),
  surfaceType: (x, z) => getSurfaceType(x, z),
  nodes: () => spiceObjective?.nodes || [],
  clearNode: node => { if (node) setSpiceNodeActive(node, false); },
  emitNoise: (at, strength) => emitNoiseHotspot("harvester", at, strength, { ttl: 2, signLevel: strength, radius: 420 }),
  connected: () => mp.connected,
});
export const thumper = createThumper();
export const raptorWeapons = createRaptorWeapons();
export const patrol = createPatrolView({
  camera, player, flight, weapons: raptorWeapons, ground: sampleGroundHeight,
  team: () => mp.connected ? mp.team : offlineTeam || "fremen",
});
export const spiceObjective = createSpiceObjective();
export const updateRaceHud = createRaceHud(scene);
// The race keeps its original two banks. Solo pilots can bank at their faction's home.
export const spiceDepots = { fremen: createSpiceDepot(ROCK_PATCHES[0]), harkonnen: createSpiceDepot(ROCK_PATCHES[1]) };
if (OPERATION) {
  spiceDepots.safra = createSpiceDepot({ x: safra.x + 13, z: safra.z - 6 }, "SAFRA STORES");
  spiceDepots.field = createSpiceDepot({ x: ThopterKit.field.x, z: ThopterKit.field.z + 52 }, "SPICE DEPOT");
}
export const spiceDepot = spiceDepots.fremen;
export function homeDepot() {
  if (OPERATION) return offlineTeam === "harkonnen" ? spiceDepots.field : spiceDepots.safra;
  return spiceDepots[mp.team ?? offlineTeam] || spiceDepot;
}
export const operation = OPERATION ? createOperation({ scene, camera, player, flight, patrol, ordnance: raptorWeapons.ordnance, dustFX, settlements, state, team: () => offlineTeam }) : null;
export const portalSystem = createPortalSystem();
export const trainingDummy = createTrainingDummy();
registerTrainingDummy(trainingDummy);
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

export const weaponController = createWeaponController({
  camera, climbing, controls, flight, player, raptorWeapons, sfx, shieldedDummies, spaceSystem,
});

const mesaWeaponSign = createMesaWeaponSign();
const holtzmanWarningSign = createHoltzmanWarningSign();
const wormWarningSign = createWormWarningSign();
const spiceCarrySign = createSpiceCarrySign();
const lasgunEffects = createLasgunEffects(scene, player, state);
export const lasgunBeam = lasgunEffects.beam;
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
const caladanStart = "solo&planet=caladan";
const adminPanel = createAdminPanel({
  available: () => !mp.connected,
  testSite: TEST_SITE,
  activity: () => operation ? "solo&mission&team=" + offlineTeam
    : onCaladan(player.position.x, player.position.z) ? caladanStart : PAGE_PARAMS.has("solo") ? "solo" : "",
  activities: [["Multiplayer", ""], ["Solo", "solo"], ["Fremen mission", "solo&mission&team=fremen"],
    ["Harkonnen mission", "solo&mission&team=harkonnen"], ["Caladan", caladanStart]],
  team: () => (offlineTeam === "harkonnen" ? "harkonnen" : "fremen"),
  setTeam: (team) => {
    if (offlineTeam !== team) {
      offlineTeam = team;
      if (operation) {
        // R reloads the current URL. Keep the selected team and map together.
        const url = new URL(location.href);
        url.searchParams.set("team", team);
        history.replaceState(history.state, "", url);
        operation.reset();
      }
    }
    state.launcher = ThopterKit.launcher(team);
    state.rockets = state.launcher.capacity;
    state.nextRocketAt = 0;
    climbing.reset();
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
  patrol,
  harvester: {
    describe: () => harvester.describe(),
    bring: () => {
      const yaw = camera.rotation.y;
      return harvester.bring(player.position.x - Math.sin(yaw) * 70, player.position.z - Math.cos(yaw) * 70, yaw + Math.PI / 2);
    },
    goTo: () => {
      if (harvester.shown.phase === "lost" || mp.connected) return;
      const x = harvester.shown.x + 50, z = harvester.shown.z;
      foldGlider();
      player.position.set(x, samplePlayerGroundHeight(x, z) + CONFIG.playerStandHeight, z);
      player.userData.velocity.set(0, 0, 0);
      camera.rotation.y = Math.PI / 2;
      climbing.reset();
    },
  },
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
    state.rockets = state.launcher.capacity;
    state.rifleAmmo = CONFIG.rifleCapacity;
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
function loadCaladan(directStart = false) {
  return caladanLoading ??= import("./world/caladan/caladan-world.js").then(({ createCaladanWorld }) => {
    planetCaladan.world = caladanWorld = createCaladanWorld({ scene, renderer, mobile: IS_MOBILE, flight, directStart: directStart === true });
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
  await loadCaladan(true);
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
if (queryParams.has("solo")) {
  const { createAtlasView } = await import("./world/arrakis/atlas-view.js");
  // Only test starts bypass the Heighliner. The standalone flight prototype
  // has its own controls and camera and must not run during normal play.
  const preview = TEST_SITE && queryParams.has("caladan");
  if (TEST_SITE && queryParams.get("planet") === "caladan") {
    await visitCaladan(queryParams.get("at"));
  } else if (queryParams.has("port") || preview) {
    const port = ThopterKit.field;
    player.position.set(port.x, port.y + CONFIG.playerStandHeight, port.z);
    player.rotation.y = Math.PI;
    camera.rotation.set(-0.05, 0, 0, "YXZ");
    updateCameraRig(1);
    updateTerrainTiles(port.x, port.z, Infinity);
    if (preview) {
      const { createCaladan } = await import("./world/caladan/caladan.js");
      caladan = createCaladan({
        renderer, camera, controls, sfx, mobile: IS_MOBILE, clearInput: clearMovementInput,
        arriveByLighter: flight.arriveByLighter,
      });
      caladan.preview(queryParams);
    }
  }
  atlasDialog = createAtlasView({
    terrain, player, controls, startOpen: queryParams.has("atlas") && !caladan,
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

// Build every shader now, behind the start screen, instead of during play.
(postFX ? postFX.warm(scene, camera) : renderer.compileAsync(scene, camera))
  .catch((error) => console.warn("Shader warm-up skipped:", error));

animate();
initMultiplayer();

function animate() {
  requestAnimationFrame(animate);
  frameTimer.update();
  if (atlasDialog?.open) return;
  const delta = Math.min(frameTimer.getDelta(), 0.05);
  lastDelta = delta;
  if (caladan?.update(delta)) {
    updateWormHiss(true);
    return;
  }
  const overseas = Boolean(caladanWorld) && onCaladan(player.position.x, player.position.z);
  if (caladanWorld && overseas !== caladanWorld.active) setPlanet(overseas);
  // Offline pause (Esc/alt-tab after starting) freezes the world; the shared online world never pauses.
  if (state.paused && state.hasPlayed && !mp.connected) {
    updateCameraRig(delta);
    updateWormHiss(true);
    refreshHud();
    renderFrame();
    return;
  }
  if (!overseas) updateDayNight(delta);
  else state.elapsed += delta;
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
  harvester.update(state.paused ? 0 : delta);
  if (!overseas) stormSystem.update(delta); // after the sky and space have set this frame's fog and light
  arrakeen?.update(sun.intensity);
  updateWormUiTimers(delta);
  updateShieldSystem(delta);
  flight.syncRemoteCrafts();
  if (flight.piloting || wormRide.active) updateCrouch(player, false, delta);
  if (flight.piloting) updateFlight(delta);
  else if (glider.active || glider.wormLeap || !updateWormRide(delta)) updateMovement(delta);
  flight.update(delta, { interact: state.flightInteractQueued && !state.paused && controls.isLocked });
  patrol.update(delta);
  operation?.update(delta);
  state.flightInteractQueued = false;
  syncFlightButtons?.();
  sietchDoors.update(delta, keyState.KeyE && !state.paused && controls.isLocked && !flight.piloting);
  if (sietchDoors.prompt && !flight.piloting) flight.say(sietchDoors.prompt, 0.12);
  raptorWeapons.update(delta);
  updateNpcs(delta);
  updateKnifeCombat(delta);
  weaponController.updateTrigger();
  updateMaulaCombat(delta);
  updateMaulaProjectiles(delta);
  updatePlayerArms(delta);
  updateShieldVisual(delta);
  updateThumper(delta);
  updateTrainingDummy(delta);
  for (const sd of shieldedDummies) updateShieldedDummy(delta, sd);
  updateLasgunBeam(delta, lasgunEffects.hitRock);
  updateLasgunCombat(delta);
  lasgunEffects.update(delta);
  updateMaulaDustFX(delta);
  updateKnifeHitFX(delta);
  atomicFX.update(delta);
  updateHoltzmanDeath(delta);
  updateNoiseHotspots(delta);
  if (!mp.connected) updateWormActor(delta);
  updateWormBreach(delta);
  craftFX.update(delta, flight.combatants);
  const wind = overseas ? caladanWorld.wind : desertWind(state.elapsed);
  const previousStep = updateLocalPose(player, climbing, delta, wind, overseas ? 0.6 : windGust);
  if (!overseas) updateDesertFX(delta, previousStep);
  updateTerrainTiles(camera.position.x, camera.position.z);
  updateSpiceObjective(delta);
  portalSystem.update(delta);
  updatePlumeEvent(delta);
  updateDroppedSpice(delta);
  updateLasgunDeaths(delta);
  tickMultiplayer(delta);
  updateBlood(delta);
  updateDeaths(delta); // last word on a dead figure's joints
  updateCameraRig(delta);
  updateWormHiss();
  patrol.draw();
  refreshHud(delta);
  refreshDeathFeedback();
  renderFrame();
}
