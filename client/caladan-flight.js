import * as THREE from "three";
import { aircraft } from "./aircraft.js";
import { createDragonflyThopter } from "../assets/dragonfly-thopter.js";
import { createRaptorScout } from "../assets/raptor-scout.js";
import { createDamageTrail, damageStage } from "./flight-damage.js";
import { crashDamage, createBlast } from "./flight-impact.js";
import { mulberry32 } from "./seed.js";
import { buildIslands, ruins, sailingRadius } from "./caladan-islands.js";
import { outerRegion, westLaunch } from "./caladan-coast.js";
import { createBoat } from "./caladan-boats.js";
import { createCaladanGuns } from "./caladan-guns.js";
import { createPatrol } from "./caladan-patrol.js";
import { createConvoy } from "./caladan-convoy.js";
import { raids } from "./caladan-routes.js";
import { createShipping, slowAlongside } from "./caladan-trade.js";
import { createSea, swellHeight, cloudDeck, horizon } from "./caladan-sea.js";
import { reflectOvercast } from "./caladan-wet.js";
import { createCaladanOrbit } from "./caladan-orbit.js";
import { FLIGHT } from "./flight.js";

const { clamp, damp } = THREE.MathUtils;
const { sin, cos, hypot, PI } = Math;
const V = THREE.Vector3;
const spawn = new V(0, 41, ruins.z + 23);
const recoveryTime = 2.5;

function weatherEffects(scene) {
  const random = mulberry32(4911);
  const streaks = new Float32Array(1200 * 6);
  for (let i = 0; i < streaks.length; i += 6) {
    const x = random() * 96 - 48,
      y = random() * 80 - 40,
      z = random() * 96 - 48;
    streaks.set([x, y, z, x + 0.34, y - 1.6, z - 0.13], i);
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute("position", new THREE.BufferAttribute(streaks, 3));
  const rain = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({
      color: 0x344450,
      toneMapped: false,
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
    const rainBand = 1 - THREE.MathUtils.smoothstep(eye.y, 310, 490);
    rain.visible = !under && rainBand > 0;
    if (under) {
      bubbles.position.copy(eye);
      bubbles.rotation.y += dt * 0.024;
    } else if (rain.visible) {
      rain.position.copy(eye);
      rain.material.opacity = (0.42 + 0.15 * amount) * rainBand;
      const count = Math.round(610 + amount * 590);
      rainGeo.setDrawRange(0, count * 2);
      for (let i = 0; i < count * 6; i += 6) {
        const y = streaks[i + 1] - dt * (78 + 24 * amount);
        streaks[i + 1] = y < -40 ? y + 80 : y;
        streaks[i + 4] = streaks[i + 1] - 1.6 - amount * 0.55;
        streaks[i] = streaks[i] > 48 ? -48 : streaks[i] + dt * (16 + amount * 18);
        streaks[i + 3] = streaks[i] + 0.34 + amount * 0.38;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
  };
}

export function createCaladanFlight(renderer, mobile, onImpact, sfx) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(56, 1, 0.18, 4600);
  const surface = new THREE.Group();
  scene.add(surface);
  const island = buildIslands(surface, mobile);
  const { harbour } = island;
  scene.add(harbour.lighter.group);
  const orbit = createCaladanOrbit(scene, harbour.pad);
  const cloud = new THREE.Color(cloudDeck);
  const orbitalSky = new THREE.Color(0xc6e1ff);
  const fog = (scene.fog = new THREE.FogExp2(horizon, 0.00255));
  const fair = new THREE.Color(horizon),
    grey = new THREE.Color(0x414f5a);
  const sunDir = new V(-0.44, 0.54, -0.96).normalize();
  const sea = createSea(scene, sunDir, island, mobile, sailingRadius);
  const ambience = new THREE.HemisphereLight(0x4a5a68, 0x181d20, 1);
  const sun = new THREE.DirectionalLight(0xc8d8e6, 1.8);
  sun.position.copy(sunDir);
  const fill = new THREE.DirectionalLight(0xa2b1c1, 0.78);
  // Keep the oblique shadows local to the harbour. The sea reflection
  // skips the shadow pass, and the island meshes don't cast into this map.
  fill.target.position.set(island.keep.x, harbour.deck + 24, island.keep.z + 68);
  fill.position.copy(fill.target.position).add(new V(290, 245, 182));
  fill.castShadow = true;
  // The only moving caster here is the Lighter. Cache its parked shadow.
  fill.shadow.autoUpdate = false;
  fill.shadow.needsUpdate = true;
  fill.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  Object.assign(fill.shadow.camera, { left: -190, right: 190, top: 172, bottom: -172, near: 100, far: 690 });
  fill.shadow.camera.updateProjectionMatrix();
  fill.shadow.bias = -0.0002;
  fill.shadow.normalBias = 0.18;
  scene.add(fill.target);
  scene.add(ambience, sun, fill);
  const hangar = {};
  const guns = createCaladanGuns(scene, island, sfx, mobile);
  const boat = createBoat("patrol");
  const shipping = createShipping(scene);
  scene.add(boat.group);
  guns.fit(boat, "boat");
  let type = "raptor";
  function selectThopter(next) {
    if (hangar[type]) {
      hangar[type].model.group.visible = false;
      hangar[type].updateDamage(0, 0);
    }
    type = next;
    if (hangar[type]) return;
    const create = type === "dragonfly" ? createDragonflyThopter : createRaptorScout;
    const model = create(THREE, { shadows: false, particles: false, exhaustColor: 0xff9436 });
    reflectOvercast(model.group);
    model.group.scale.setScalar(type === "dragonfly" ? 1.54 : 1.29);
    scene.add(model.group);
    guns.fit(model, type);
    hangar[type] = { model, updateDamage: createDamageTrail(scene, model, type) };
  }
  selectThopter(type);
  const particles = weatherEffects(scene);
  const blast = createBlast(scene);
  const lighterDamage = createDamageTrail(scene, harbour.lighter, "lighter");
  let patrol, pursuit, convoy;
  const health = {};
  const modelType = () => (mode === "boat" ? "raptor" : mode === "lighter" ? "lighter" : type);
  const canFire = () => !down && (mode === "flight" || mode === "boat") && !(patrol?.active && patrol.result);
  let gliding = false,
    fuel = 100,
    strain = 0,
    strainTick = 0,
    lastHit = "",
    loss = "",
    lossTime = 0;
  const raptor = () => mode === "flight" && type === "raptor";
  const canGlide = () => raptor() && !down && !(patrol?.active && patrol.result);
  let down = 0,
    hitWait = 0;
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
  let westStart = false,
    atEdge = false,
    boom = 1;
  let helmRate = 0,
    lookTime = 0,
    previousLook = 0,
    previousTilt = 0;
  const steering = () => mode === "boat" || (mode === "flight" && patrol?.active);
  const cruiseSpeed = (normal) => (patrol?.active && patrol.cruise) || normal;

  const atPort = () => harbour.onApron(p.x, p.z) && p.y >= harbour.deck;
  const canBoard = () => mode === "walk" && atPort() && p.y < harbour.deck + 6 && harbour.nearHull(p.x, p.z, 14);
  const canFold = () => mode === "lighter" && !down && orbit.aboard(p);
  const nearSupply = () =>
    !patrol?.active &&
    !down &&
    (mode === "boat" || mode === "flight") &&
    shipping.nearest &&
    p.distanceTo(shipping.nearest.position) < 78 &&
    (hullPercent() < 100 || (raptor() && fuel < 99));
  const alongside = () => v.length() < 12;
  let serviced = 0;
  let inbound = false,
    levelOff = false;

  function arrive(view) {
    inbound = levelOff = false;
    fuel = 100;
    mode = "walk";
    harbour.park();
    p.copy(harbour.arrival);
    view.rotation.set(0.21, 0, 0, "YXZ");
    camera.fov = 76;
  }

  function reset(view, startAtHarbour = false) {
    westStart = false;
    inbound = levelOff = false;
    fuel = 100;
    if (!down || patrol?.active) lossTime = 0;
    health.flight = aircraft[type].health;
    health.lighter = aircraft.lighter.health;
    health.boat = aircraft.raptor.health;
    boat.setCargo(false);
    guns.reset();
    strain = strainTick = 0;
    gliding = false;
    down = hitWait = 0;
    blast.clear();
    v.set(0, 0, 0);
    yaw = bank = pitch = lift = 0;
    helmRate = lookTime = 0;
    serviced = 0;
    boom = 1;
    atEdge = false;
    if (startAtHarbour) return arrive(view);
    harbour.park();
    mode = "flight";
    p.copy(spawn);
    view.rotation.set(-0.084, 0, 0, "YXZ");
    camera.fov = 56;
  }

  function boardBoat(view) {
    if (mode === "walk" && atPort()) {
      // Leave the pier facing the channel between the two harbour rocks.
      p.set(harbour.pad.x + 74, 2, harbour.pad.z + 98);
      view.rotation.y = -2.23;
    } else if (mode !== "swim" && mode !== "flight") return;
    mode = "boat";
    boat.resetRide();
    helmRate = lookTime = 0;
    yaw = view.rotation.y;
    p.y = 2;
    gliding = false;
    v.set(0, 0, 0);
    bank = pitch = 0;
    view.rotation.x = -0.12;
    previousLook = yaw;
    previousTilt = view.rotation.x;
  }

  function launchWest(view) {
    reset(view);
    westStart = true;
    p.set(westLaunch.x, 2, westLaunch.z);
    boardBoat(view);
  }

  function restart(view) {
    if (westStart) return launchWest(view);
    const afloat = mode === "boat";
    reset(view);
    if (afloat) boardBoat(view);
  }

  function arriveInOrbit(view) {
    reset(view);
    mode = "lighter";
    inbound = true;
    p.copy(orbit.berth);
    yaw = PI;
    view.rotation.set(-0.084, yaw, 0, "YXZ");
  }

  // Use one interaction for the pad, the Lighter and the Raptor. On land
  // outside the boarding area the Raptor can be recalled at any time.
  function interact(view) {
    if (nearSupply()) {
      if (!alongside()) return;
      health[mode] = aircraft[modelType()].health;
      if (raptor()) fuel = 100;
      serviced = 3;
      return;
    }
    if (mode === "lighter" && p.y > 150) {
      const target = inbound ? harbour.pad : orbit.bay;
      view.rotation.set(-0.084, Math.atan2(p.x - target.x, p.z - target.z), 0, "YXZ");
      return;
    }
    gliding = false;
    v.set(0, 0, 0);
    bank = pitch = lift = 0;
    boom = 1;
    hitWait = 0;
    if (mode === "lighter" || (mode === "flight" && atPort())) return arrive(view);
    if (canBoard()) {
      mode = "lighter";
      p.copy(harbour.pad);
      p.y = harbour.deck + 11;
      yaw = 0;
      view.rotation.set(-0.084, yaw, 0, "YXZ");
    } else if (mode === "flight" || mode === "boat") {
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
    }
  }

  // Find the velocity into the surface before the slide/clamp removes it.
  // Sample both sides of the contact so a diagonal cliff behaves the same
  // as an axis-aligned wall. Level skimming contributes no impact speed.
  function impact(surface, overhead = false) {
    const speed = v.length();
    if (hitWait > 0 || speed <= GameTuning.raptorCrashSafeSpeed) return;
    const dx = surface(p.x + 1.5, p.z) - surface(p.x - 1.5, p.z);
    const dz = surface(p.x, p.z + 1.5) - surface(p.x, p.z - 1.5);
    const normalSpeed = (v.x * dx + v.z * dz - v.y * 3) / hypot(dx, dz, 3);
    const closing = overhead ? -normalSpeed : normalSpeed;
    // Match the Arrakis nose collision allowance for steep, uneven rock.
    const damage = crashDamage(Math.min(speed, closing + (hypot(dx, dz) > 3 ? speed * 0.15 : 0)));
    if (!damage) return;
    let target = "terrain";
    if (!overhead && surface(p.x, p.z) <= (mode === "lighter" ? 8 : 5)) target = "the sea";
    else if (overhead || hypot(p.x, p.z + 86) < 90) target = "the Needle";
    else if (mode !== "lighter" && harbour.nearHull(p.x, p.z, 4)) target = "the parked Lighter";
    else if (harbour.onApron(p.x, p.z)) target = "the spaceport";
    else if (harbour.ground(p.x, p.z, p.y) > 0) target = "Headland Keep";
    damageHull(damage, "Hit " + target + " at " + Math.round(speed) + " m/s", true);
  }

  function damageHull(damage, cause, collision = false) {
    if (!damage || down) return;
    lastHit = cause;
    const before = hullPercent();
    hitWait = 0.6;
    health[mode] = Math.max(0, health[mode] - damage);
    if (health[mode] === 0) {
      loss = cause + " · Hull " + before + "% → 0%";
      lossTime = 6;
      gliding = false;
      down = recoveryTime;
      blast.at(p);
      v.set(0, 0, 0);
    } else if (collision) v.multiplyScalar(0.5);
    onImpact(down > 0);
  }

  function hullPercent() {
    return health[mode] === undefined
      ? 100
      : Math.ceil((100 * health[mode]) / aircraft[modelType()].health);
  }

  // Powered wingbeats at speed in a squall load the spars. Slowing
  // down or spreading the Raptor wings to glide sheds that load.
  function updateStorm(dt) {
    if (mode !== "flight" || !storm || down) {
      strain = strainTick = 0;
      return;
    }
    const pressure = clamp((v.length() - 30) / 55, -0.55, 1);
    const rate = gliding ? -0.42 : pressure < 0 ? pressure * 0.6 : (pressure * weather) / 9;
    strain = clamp(strain + rate * dt, 0, 1);
    if (strain < 1) strainTick = 0;
    else if ((strainTick -= dt) <= 0) {
      damageHull(12, "Storm damage at 100% wing strain");
      strainTick = 1;
    }
  }

  // Use height lost through the air to pay for drag and acceleration.
  // At low airspeed the wings lose lift, so pulling up can't sustain a climb.
  function glide(dt, trim, side) {
    const wind = weather * (8 + 3 * sin(time * 0.83));
    const airspeed = hypot(v.x - wind, v.z);
    const lift = clamp((airspeed - 15) / 20, 0, 1);
    const updraft = weather * (2.8 + 3 * sin(time * 1.3));
    const sink = 2.8 + 8 * (1 - lift);
    const climb = sin(trim) * airspeed * (trim > 0 ? lift : 1);
    v.y = damp(v.y, climb + updraft - sink, 3, dt);
    const drag = 0.9 + 1.9 * (airspeed / 42) ** 3 + Math.abs(bank);
    const gust = weather * Math.max(0, 46 - airspeed) * 1.6;
    const speed = Math.min(
      105,
      Math.sqrt(Math.max(0, airspeed ** 2 + 2 * 9.81 * dt * (updraft + gust - v.y - drag)))
    );
    const course = yaw - side * 0.19;
    v.x = -sin(course) * speed + wind;
    v.z = -cos(course) * speed;
  }

  // The helm owns the heading. Mouse look moves only the sight, with a
  // delayed return to a trailing view when the pilot stops aiming.
  function steer(dt, view, input) {
    const boat = mode === "boat";
    const agile = !boat && type === "dragonfly";
    const high = THREE.MathUtils.smoothstep(v.length(), 30, boat ? 65 : 90);
    const rate = (boat ? 1.64 : agile ? 2.2 : 1.72) * (1 - 0.26 * high);
    helmRate = damp(helmRate, -input.side * rate, boat ? 8 : agile ? 14 : 10, dt);
    yaw += helmRate * dt;
    bank = damp(bank, helmRate * (boat ? -0.16 : 0.31), 6, dt);
    const look = view.rotation;
    if (input.fire || input.look || Math.abs(look.y - previousLook) + Math.abs(look.x - previousTilt) > 0.0001)
      lookTime = 1.25;
    else lookTime = Math.max(0, lookTime - dt);
    const neutral = boat ? -0.106 : patrol?.maritime ? -0.2 : -0.09;
    if (input.center || (!lookTime && (input.side || v.length() > 2))) {
      const follow = input.center ? 17 : 7;
      const angle = yaw - look.y;
      look.y += Math.atan2(sin(angle), cos(angle)) * (1 - Math.exp(-follow * dt));
      look.x = damp(look.x, neutral, follow * 0.68, dt);
    }
    // Keep upward aim available without submerging the camera.
    look.x = clamp(look.x, -1.16, boat ? 0.47 : 0.86);
    previousLook = look.y;
    previousTilt = look.x;
  }

  function sail(dt, input) {
    const speed = input.forward * (input.forward < 0 ? 15 : input.fast ? 65 : cruiseSpeed(43));
    desired.set(-sin(yaw) * speed, 0, -cos(yaw) * speed);
    const reversing = desired.dot(v) < 0;
    if (!boat.airborne) v.lerp(desired, 1 - Math.exp(-(reversing ? 5.8 : input.forward ? 3.4 : 1.8) * dt));
    if (patrol?.active) patrol.limitApproach(p, v);
    else if (shipping.nearest) slowAlongside(p, v, shipping.nearest.position, 35);
    // Test the bow and both chines so the boat can reverse off a shoal.
    const dx = v.x * dt,
      dz = v.z * dt;
    for (const side of [-3.6, 0, 3.6]) {
      const reach = input.forward < 0 ? -9 : 9;
      const x = p.x + dx - sin(yaw) * reach + cos(yaw) * side;
      const z = p.z + dz - cos(yaw) * reach - sin(yaw) * side;
      if (island.ground(x, z, 2) > -1.6) {
        if (hitWait <= 0)
          damageHull(crashDamage(v.length()), "Ran aground at " + Math.round(v.length()) + " m/s", true);
        v.set(0, 0, 0);
        return;
      }
    }
    p.x += dx;
    p.z += dz;
  }

  function move(dt, view, input) {
    const pilotingLighter = mode === "lighter";
    const flying = mode === "flight" || pilotingLighter;
    const profile = aircraft[modelType()];
    const agile = mode === "flight" && type === "dragonfly";
    const helm = steering();
    const forward = input.forward,
      side = helm ? 0 : input.side;
    const reserve = raptor() && !fuel;
    const speed = reserve ? 23 : flying ? (input.fast ? profile.boost : cruiseSpeed(profile.cruise)) : input.fast ? 24 : 12;
    const heading = view.rotation.y,
      angle = view.rotation.x;
    const turn = Math.atan2(sin(heading - yaw), cos(heading - yaw));
    if (!helm) {
      const response = gliding ? 2.6 : flying ? profile.turn * 2.125 : 6.8;
      yaw += turn * (1 - Math.exp(-response * dt));
      bank = damp(bank, clamp(turn * 0.94 - side * 0.3, -0.65, 0.65), 5, dt);
    }
    const space = pilotingLighter ? THREE.MathUtils.smoothstep(p.y, FLIGHT.spaceFrom, FLIGHT.spaceFull) : 0;
    const limit = 1.1 + space * (FLIGHT.spaceNoseMax - 1.1);
    const climb = clamp(angle + 0.084, -limit, limit);
    const nose = mode === "walk" || helm ? 0 : climb;
    const dir = flying ? yaw : heading;
    desired.set(
      -sin(dir) * forward * cos(nose) + cos(dir) * side,
      forward * sin(nose),
      -cos(dir) * forward * cos(nose) - sin(dir) * side
    );
    desired.clampLength(0, 1).multiplyScalar(speed);
    if (input.vertical) desired.y = input.vertical * (reserve ? 12 : flying ? profile.seaClimb : 11);
    if (pilotingLighter) {
      if (input.vertical > 0 && input.fast) desired.y = FLIGHT.lighterOrbitalClimbSpeed;
      // Taper the landing jets near the deck or surface. A nose dive
      // under forward thrust still carries its full impact speed.
      if (input.vertical < 0) {
        const clearance = canFold()
          ? p.y - GameWorld.HEIGHLINER.deckY - 10
          : p.y - Math.max(0, island.ground(p.x, p.z, p.y)) - 8;
        desired.y = -clamp(clearance, 4, profile.seaClimb);
      }
      if (inbound && p.y > 150 && forward > 0 && p.z < harbour.pad.z && Math.abs(p.x - harbour.pad.x) < 30)
        desired.z = Math.min(desired.z, (harbour.pad.z - p.z) * 0.65);
      if (input.vertical <= 0) levelOff = false;
      if (levelOff) desired.y = 0;
      if (inbound && input.vertical > 0 && !canFold()) inbound = false;
      if (canFold()) {
        // The magnetic deck brakes the Lighter before the Navigator's sanctum.
        desired.clampLength(0, 46);
        desired.z = Math.max(desired.z, Math.min(0, orbit.berth.z - p.z));
      }
    }
    if (raptor() && !gliding) {
      const burn = forward || side ? (input.fast ? 1.15 : 0.44) : 0.08;
      fuel = Math.max(0, fuel - dt * (burn + 0.22 * Math.max(0, desired.y / profile.seaClimb)));
    }
    if (mode === "walk") {
      if (input.vertical > 0 && lift === 0) lift = 10;
      lift -= 26 * dt;
      desired.y = lift;
    }
    const hold = agile && !forward && !side && !input.vertical;
    const response = !flying ? 8 : hold ? 13 : profile.throttle * 1.65;
    if (gliding) glide(dt, clamp(nose + input.vertical * 0.32, -0.88, 0.6), side);
    else v.lerp(desired, 1 - Math.exp(-response * dt));
    if (hold && v.lengthSq() < 0.01) v.set(0, 0, 0);
    if (mode === "walk") v.y = lift;
    const attitude = clamp(v.y * 0.009 - forward * 0.07, -0.41, 0.38);
    pitch = damp(pitch, THREE.MathUtils.lerp(attitude, nose, space), 5, dt);
    // Test short segments so even a boosted pass cannot tunnel through a
    // ridge. Slide on the unobstructed axis when skimming the coast.
    const margin = pilotingLighter ? 8 : flying ? 5 : mode === "walk" ? 2.3 : 1.2;
    const floor = (x, z) => {
      let h = island.ground(x, z, p.y);
      if (!pilotingLighter && harbour.nearHull(x, z, flying ? 4 : 0.5)) h = Math.max(h, harbour.deck + 12);
      return Math.max(flying ? Math.max(0, swellHeight(x, z, time, weather)) : -Infinity, h) + margin;
    };
    const maxHeight = pilotingLighter ? FLIGHT.lighterHardCeiling : 450;
    const ceiling = (x, z) =>
      p.y > island.roof(x, z) && p.y >= island.ground(x, z, p.y)
        ? maxHeight
        : Math.min(maxHeight, island.roof(x, z) - margin);
    const steps = Math.max(1, Math.ceil((dt * v.length()) / 1.4));
    for (let j = 0; j < steps; j++) {
      for (const axis of ["x", "z"]) {
        const old = p[axis];
        p[axis] += (v[axis] * dt) / steps;
        const blocked = floor(p.x, p.z) > p.y + (flying ? 1.6 : 0.8);
        const overhead = !blocked && ceiling(p.x, p.z) < p.y;
        const hull = pilotingLighter && orbit.blocked(p.x, p.y, p.z, 10);
        if (blocked || overhead || hull || island.inRuins(p.x, p.y, p.z)) {
          if (hull) hitHeighliner(v[axis]);
          else if (flying) impact(overhead ? ceiling : floor, overhead);
          p[axis] = old;
          v[axis] = 0;
          if (down) return;
        }
      }
      const bottom = floor(p.x, p.z);
      const top = ceiling(p.x, p.z);
      const targetY = p.y + (v.y * dt) / steps;
      if (flying && targetY < bottom) impact(floor);
      if (flying && targetY > top && top < maxHeight) impact(ceiling, true);
      const hull = pilotingLighter && orbit.blocked(p.x, targetY, p.z, 10);
      if (hull) hitHeighliner(v.y);
      if (down) return;
      const nextY = clamp(targetY, bottom, top);
      // A straight burn from the pad levels off on the bay centreline.
      // Releasing and pressing climb again allows a higher orbit.
      if (pilotingLighter && p.y < orbit.bay.y && nextY >= orbit.bay.y && !forward && atPort()) {
        levelOff = true;
        p.y = orbit.bay.y;
        v.y = 0;
      } else if (hull || island.inRuins(p.x, nextY, p.z)) v.y = 0;
      else p.y = nextY;
      if (p.y === bottom || p.y === top) {
        if (p.y === bottom) gliding = false;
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
  }

  function hitHeighliner(component) {
    if (hitWait > 0) return;
    damageHull(crashDamage(Math.abs(component)), "Hit the Heighliner at " + Math.round(v.length()) + " m/s", true);
  }

  function draw(dt, view, input) {
    time += dt;
    if (input) {
      serviced = Math.max(0, serviced - dt);
      hitWait = Math.max(0, hitWait - dt);
      if (patrol?.active && patrol.result) v.set(0, 0, 0);
      else if (down) {
        if (down <= dt) restart(view);
        else down -= dt;
      } else {
        lossTime = Math.max(0, lossTime - dt);
        if (steering()) steer(dt, view, input);
        if (mode === "boat") sail(dt, input);
        else move(dt, view, input);
        const distance = hypot(p.x, p.z);
        atEdge = distance > sailingRadius - 90;
        if (distance > sailingRadius) {
          p.x *= sailingRadius / distance;
          p.z *= sailingRadius / distance;
        }
        updateStorm(dt);
      }
    }
    blast.update(input ? dt : 0);
    const pilotingLighter = mode === "lighter";
    const flying = mode === "flight" || pilotingLighter;
    const { model: scout, updateDamage: scoutDamage } = hangar[type];
    const afloat = mode === "boat";
    boat.group.visible = afloat && !down;
    if (afloat) boat.update(input ? dt : 0, time, weather, p, yaw + PI, v.length(), 1 - hullPercent() / 100, bank);
    const ship = scout.group;
    ship.visible = mode === "flight";
    const craft = pilotingLighter ? harbour.lighter.group : ship;
    if (flying) {
      craft.position.copy(p);
      craft.rotation.y = yaw + PI;
    }
    const highSpeed = !gliding && input?.fast && v.length() > 46;
    if (pilotingLighter) {
      harbour.lighter.update(dt, {
        mode: highSpeed ? "jet" : "hover",
        power: input?.forward > 0 ? (highSpeed ? 1 : 0.52) : 0,
        climb: v.y,
        reentry: p.y > 460 && p.y < 1060 ? clamp((-v.y - 16) / 60, 0, 1) : 0,
        altitude: p.y - Math.max(0, island.ground(p.x, p.z, p.y)),
        bank: -bank,
        pitch,
      });
    } else if (flying) {
      scout.update(dt, {
        mode: highSpeed ? "jet" : gliding || v.length() > 6 ? "glide" : "hover",
        flapSpeed: gliding ? 0 : 1,
        jetPower: gliding ? 0 : undefined,
        bank,
        pitch,
        fold: highSpeed ? 0.78 : 0,
      });
    }
    const aspect = renderer.domElement.width / Math.max(1, renderer.domElement.height);
    camera.aspect = aspect;
    camera.fov = damp(camera.fov, flying || afloat ? 56 + Math.min(12, v.length() * 0.14) : 76, 5, dt);
    camera.updateProjectionMatrix();
    camera.rotation.copy(view.rotation);
    if (flying || afloat) {
      camera.rotation.z = bank * (steering() ? 0.045 : 0.13) + 0.045 * hitWait * sin(time * 53);
      const pullback = down ? 22 * (1 - Math.exp(-4 * (recoveryTime - down))) : 0;
      // Leave the lower deck clear of the landscape touch controls.
      const boatDistance = mobile && aspect > 1.5 ? 1.62 : 1.36;
      const distance = clamp(48 / aspect, 29, 61) * (pilotingLighter ? 2.4 : afloat ? boatDistance : 1) + pullback;
      camera.getWorldDirection(chase).multiplyScalar(-distance);
      chase.y += (pilotingLighter ? 15 : afloat ? 10.5 : patrol?.active ? 8.2 : 5.8) + pullback * 0.16;
      if (afloat) chase.y += boat.height * 0.65;
      const swell = swellHeight(p.x + chase.x, p.z + chase.z, time, weather);
      if (swell > 0) chase.y = Math.max(chase.y, swell + 4 - p.y);
      if (steering()) chase.y = Math.max(chase.y, 4 - p.y);
      // Stop the boom before a wall, or before the camera dives underwater.
      let f = 1;
      for (let i = 1; i <= 20; i++) {
        sample.copy(p).addScaledVector(chase, i / 20);
        if (
          (pilotingLighter && orbit.blocked(sample.x, sample.y, sample.z)) ||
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
      if (afloat) boat.body.visible = !down && boom * distance > 12;
      else craft.visible = !down && boom * distance > (pilotingLighter ? 20 : 8);
    } else camera.position.copy(p);
    scoutDamage(input ? dt : 0, health.flight);
    lighterDamage(input ? dt : 0, health.lighter);
    const underwater = camera.position.y < 0;
    const altitude = camera.position.y;
    weather = damp(weather, storm ? 1 - THREE.MathUtils.smoothstep(altitude, 380, 620) : 0, 1.5, dt);
    const flash = weather * Math.pow(Math.max(0, sin(time * 0.755)), 480) * (0.56 + 0.35 * sin(time * 56));
    const orbitLight = THREE.MathUtils.smoothstep(altitude, 620, 1020);
    sun.intensity = underwater ? 0.48 : 1.8 - weather * 1.03 + orbitLight * 2.45;
    ambience.color.setHex(underwater ? 0x55cddf : 0x4a5a68).lerp(orbitalSky, orbitLight);
    ambience.intensity = underwater ? 2.32 : 1.05 - weather * 0.28 + flash * 7;
    fill.intensity = underwater ? 0.57 : 0.78 - weather * 0.38 + orbitLight;
    fog.color.copy(fair).lerp(grey, weather);
    fog.density = 0.00255 + weather * 0.00145;
    if (altitude > 460) {
      const haze = THREE.MathUtils.smoothstep(altitude, 460, 680);
      fog.color.lerp(cloud, haze);
      fog.density = (fog.density + haze * 0.005) * (1 - THREE.MathUtils.smoothstep(altitude, 680, 1020));
    }
    if (underwater) {
      fog.color.setHex(0x024969);
      fog.density = 0.029;
    }
    const mission = patrol?.active ? patrol : null;
    shipping.update(input ? dt : 0, time, weather, p, !!mission);
    mission?.update(input ? dt : 0, p, v, camera, down > 0, time, weather);
    if (input) {
      camera.updateMatrixWorld();
      guns.update(
        dt,
        camera,
        canFire() ? (afloat ? boat : scout) : null,
        yaw + PI,
        input.fire,
        mission,
        time,
        weather
      );
    }
    surface.visible = altitude < 680;
    if (surface.visible) island.update(time, underwater, camera.position);
    orbit.update(dt, camera);
    particles(dt, camera.position, underwater, weather);
    if (fill.shadow.autoUpdate !== pilotingLighter) {
      fill.shadow.autoUpdate = pilotingLighter;
      fill.shadow.needsUpdate = true;
    }
    sea.reflect(renderer, camera, time, weather, flash);
    renderer.render(scene, camera);
  }
  return {
    reset,
    restart,
    launchWest,
    get westStart() {
      return westStart;
    },
    arriveInOrbit,
    draw,
    interact,
    boardBoat,
    get canBoardBoat() {
      return (
        !patrol?.active && ((mode === "swim" && island.ground(p.x, p.z, 2) < -3) || (mode === "walk" && atPort()))
      );
    },
    get sight() {
      return canFire() ? guns.sight : null;
    },
    get steering() {
      return !!steering();
    },
    get heading() {
      return yaw;
    },
    canFold,
    get waypoint() {
      if (
        !down &&
        !patrol?.active &&
        (mode === "boat" || mode === "flight") &&
        shipping.nearest &&
        (nearSupply() ||
          hullPercent() < 100 ||
          (raptor() && fuel < 60) ||
          p.distanceTo(shipping.nearest.position) < 450)
      ) {
        return orbit.marker(camera, p, shipping.nearest.position, "Supply ship");
      }
      if (
        !down &&
        !patrol?.active &&
        (mode === "boat" || mode === "flight") &&
        (hypot(p.x, p.z) > 810 || (raptor() && fuel <= 15))
      )
        return orbit.waypoint(camera, p, true);
      if (down || mode !== "lighter" || p.y < 150 || canFold()) return null;
      return orbit.waypoint(camera, p, inbound);
    },
    selectThopter,
    get thopter() {
      return type;
    },
    get name() {
      return aircraft[type].name;
    },
    get gliding() {
      return gliding;
    },
    get fuel() {
      return raptor() ? Math.ceil(fuel) : null;
    },
    get loss() {
      return lossTime > 0 ? loss : "";
    },
    get canGlide() {
      return canGlide();
    },
    get strain() {
      return Math.round(strain * 100);
    },
    toggleGlide() {
      if (canGlide()) gliding = !gliding;
    },
    startPatrol(view, shell, kind, afloat) {
      reset(view);
      patrol?.stop();
      let course;
      if (kind === "convoy") {
        convoy ??= createConvoy(scene, island, shell, sfx, orbit.marker, mobile);
        patrol = convoy;
        course = convoy.start(p);
      } else {
        const { origin, yaw } = raids[kind];
        p.set(origin[0], spawn.y, origin[1]);
        course = yaw;
        pursuit ??= createPatrol(scene, island, shell, (damage, cause) => {
          damageHull(damage, cause);
          return down > 0;
        });
        patrol = pursuit;
        pursuit.start(afloat ? "boat" : type, kind);
      }
      yaw = view.rotation.y = course;
      if (afloat) boardBoat(view);
      previousLook = course;
      previousTilt = view.rotation.x = afloat ? -0.106 : patrol.maritime ? -0.2 : -0.09;
    },
    get openRoutes() {
      return shipping.count;
    },
    routeOpen(kind) {
      return shipping.has(kind);
    },
    launchRoute(view, kind) {
      if (!shipping.has(kind) || patrol?.active) return;
      const afloat = mode === "boat";
      reset(view);
      yaw = view.rotation.y = shipping.launch(kind, p);
      p.y = spawn.y;
      if (afloat) boardBoat(view);
    },
    recoverCargo() {
      if (!patrol?.active || !patrol.canRecover || !patrol.recover()) return false;
      shipping.open(patrol.kind, patrol.progress);
      if (mode === "boat") boat.setCargo(true);
      return true;
    },
    get patrol() {
      return patrol?.active ? patrol : null;
    },
    get crashed() {
      return down > 0;
    },
    get damage() {
      return damageStage(health[mode], modelType());
    },
    get hull() {
      return hullPercent();
    },
    get action() {
      if (down) return "Restart";
      if (nearSupply()) {
        if (!alongside()) return "Slow to resupply";
        return raptor() ? "Repair and refuel" : "Repair hull";
      }
      if (mode === "boat") return "Dive";
      if (canFold()) return "Passage to Arrakis";
      if (mode === "lighter" && p.y > 150) return inbound ? "Face spaceport" : "Face bay";
      if (mode === "lighter") return atPort() ? "Dock" : "Return to port";
      if (canBoard()) return "Board Guild Lighter";
      if (mode !== "flight") return "Recall " + this.name;
      if (atPort()) return "Land at spaceport";
      return island.ground(p.x, p.z, p.y) < 0 ? "Dive" : "Land";
    },
    get hint() {
      if (down)
        return (
          (mode === "boat" ? "Patrol boat" : aircraft[modelType()].name) +
          " destroyed · Returning to " +
          (westStart ? "West Sound" : "Court Shoals")
        );
      if (hitWait > 0) return lastHit + " · Hull " + this.hull + "%";
      if (serviced > 0) return "Resupplied · " + (raptor() ? "Hull and fuel restored" : "Hull restored");
      if (nearSupply()) return alongside() ? this.action : "Slow below 12 m/s for supplies";
      if (mode === "flight" && p.y < harbour.deck && harbour.onApron(p.x, p.z, 40))
        return "Climb above the landing pad to land";
      if (mode === "lighter") {
        if (inbound && canFold())
          return mobile ? "Fly forward out of the bay" : "Hold W to leave the bay · C to descend";
        if (inbound && p.y <= 150) return this.action;
        if (inbound)
          return atPort()
            ? mobile
              ? "Hold − to descend"
              : "Hold C to descend to the pad"
            : "Fly toward Caladan Spaceport";
        if (canFold()) return this.action;
        if (Math.abs(p.y - orbit.bay.y) < 20) return "Fly into the marked Heighliner bay";
        const climb = p.y < orbit.bay.y;
        const control = mobile ? (climb ? "＋" : "−") : climb ? "Space + Shift" : "C";
        return control + " · " + (climb ? "Climb" : "Descend") + " to the Heighliner at " + orbit.bay.y + " m";
      }
      if (canBoard() || (mode === "flight" && atPort())) return this.action;
      return "";
    },
    toggleWeather() {
      storm = !storm;
      strain = strainTick = 0;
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
    get place() {
      if (canFold()) return "Guild Heighliner";
      if (p.y > 950) return "Caladan orbit";
      if (p.y > 450) return "Stratosphere";
      if (atPort()) return "Caladan Spaceport";
      if (atEdge) return "Outer shoals · Turn inland";
      const region = outerRegion(p.x, p.z);
      if (region) return region;
      if (p.z < -2450) return raids.corsair.region;
      if (p.x > 2450) return raids.skiff.region;
      if (p.x < -2450) return raids.air.region;
      if (p.z > 2450) return "South Coves";
      if (hypot(p.x, p.z) > 1450) return "Outer Isles";
      if (hypot(p.x, p.z) > 860) return "Trade Straits";
      if (hypot(p.x - ruins.x, p.z - ruins.z) < 76) return p.y < 0 ? "Drowned Court" : "Court Shoals";
      if (hypot(p.x - island.keep.x, p.z - island.keep.z) < 123) return "Headland Keep";
      if (hypot(p.x - island.falls.x, p.z - island.falls.z) < 116) return "Veil Falls";
      if (hypot(p.x, p.z + 86) < 90) return "The Needle";
      return "Western Reach";
    },
  };
}
