// Rock scenery for Spice Jam: every plateau, boulder and ridge fin is baked into one
// sandstone mesh so it shares the banded material, haze and lighting of the monuments.
// Rendering only: collision and walkable volumes are still decided by the caller.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { boulderSoup, buildRockPatch, createRockMaterial, noise3 } from "./rocks.js";
import { bindAtmosphere } from "../../effects/fx.js";

// Banded sandstone, bound to the shared atmosphere. `drift` is how much sand settles on it.
export function createSandstoneMaterial({ seed = 0, drift = 0.6 } = {}) {
  const material = createRockMaterial({ seed, drift });
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    bindAtmosphere(shader);
    inner.call(this, shader, renderer);
  };
  // Sits a hair in front of the dune surface it is sunk into, so the two never flicker.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

// Unit plateau (radius about 1, height 1, centred on the origin). The rim wanders and the
// wall steps in and out in layers, so a mesa reads as weathered rock and not a drum.
export function createPlateauGeometry(seed = 1) {
  const geometry = new THREE.CylinderGeometry(1, 1.06, 1, 40, 6, false);
  const position = geometry.attributes.position;
  const s = (seed % 977) + 3;
  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const radius = Math.hypot(x, z);
    if (radius < 0.001) continue;
    const ux = x / radius;
    const uz = z / radius;
    const rim = noise3(ux * 1.6, 0.5, uz * 1.6, s) * 0.09 + noise3(ux * 5.2, 1.5, uz * 5.2, s) * 0.035;
    const layer = Math.round((y + 0.5) * 6);
    const ledge = y > 0.49 ? 0 : noise3(layer * 3.1, ux * 2.4, uz * 2.4, s + 7) * 0.05;
    // Only ever shrinks, so the walkable top stays inside the plateau's registered radius.
    const scale = 1 - Math.abs(rim) - Math.abs(ledge);
    position.setXYZ(i, x * scale, y, z * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// Unit boulder with about the footprint of the old rock (radius ~1.2, height ~1).
export function createBoulderGeometry(variant = 0) {
  const soup = boulderSoup(variant);
  const pos = new Float32Array(soup.pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = soup.pos[i] * 1.5;
    pos[i + 1] = soup.pos[i + 1] * 0.8;
    pos[i + 2] = soup.pos[i + 2] * 1.5;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// Bakes placed rocks into a single mesh. Each entry is { geometry, inst, plateau }, where
// inst carries x, y, z, sx, sy, sz and optional rotY, tiltX, tiltZ (the same fields the
// collision builder uses, so the picture matches what players bump into).
export function bakeRockMesh(entries, { groundHeight, material, shadows = true }) {
  const flat = new Map();
  let vertexCount = 0;
  for (const entry of entries) {
    if (!flat.has(entry.geometry)) {
      flat.set(entry.geometry, entry.geometry.index ? entry.geometry.toNonIndexed() : entry.geometry);
    }
    vertexCount += flat.get(entry.geometry).attributes.position.count;
  }

  const pos = new Float32Array(vertexCount * 3);
  const nrm = new Float32Array(vertexCount * 3);
  const dat = new Float32Array(vertexCount * 2);
  const transform = new THREE.Object3D();
  const normalMatrix = new THREE.Matrix3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  let v = 0;
  for (const { geometry, inst, plateau } of entries) {
    const source = flat.get(geometry);
    const sp = source.attributes.position;
    const sn = source.attributes.normal;
    transform.position.set(inst.x, inst.y, inst.z);
    transform.rotation.set(inst.tiltX ?? 0, inst.rotY ?? 0, inst.tiltZ ?? 0);
    transform.scale.set(inst.sx, inst.sy, inst.sz);
    transform.updateMatrix();
    normalMatrix.getNormalMatrix(transform.matrix);
    for (let i = 0; i < sp.count; i += 1, v += 1) {
      p.fromBufferAttribute(sp, i).applyMatrix4(transform.matrix);
      n.fromBufferAttribute(sn, i).applyMatrix3(normalMatrix).normalize();
      pos.set([p.x, p.y, p.z], v * 3);
      nrm.set([n.x, n.y, n.z], v * 3);
      // Second value is height above the sand; the material piles drift where it is low.
      // Plateaus are walked on, so their tops stay bare rock.
      dat[v * 2] = 0.95;
      dat[(v * 2) + 1] = plateau ? 8 : p.y - groundHeight(p.x, p.z);
    }
  }

  const baked = new THREE.BufferGeometry();
  baked.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  baked.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  baked.setAttribute("rockData", new THREE.BufferAttribute(dat, 2));
  baked.computeBoundingSphere();
  const mesh = new THREE.Mesh(baked, material);
  mesh.name = "RockScenery";
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// Places every rock in the world from the shared rock patches: base plateaus, boulders,
// ridge fins and the monuments. Returns the visible group and one merged collision mesh.
// The page supplies its terrain samplers and collider registry; nothing here is global.
export function buildRockField({
  CONFIG,
  MAP_SEED,
  ROCK_PATCHES,
  terrain,
  ROCK_PLATFORMS,
  ROCK_COLLIDERS,
  rockMaterial,
  getRockPatchBaseHeight,
  getRockPatchTopY,
  isInStartZone,
  mulberry32,
  randomRange,
  registerRockVolume,
  sampleDuneHeight,
  sampleGroundHeight,
  sampleRockPatchHeight,
  sampleSlopeAngle,
  shortestAngleDelta,
}) {
  ROCK_PLATFORMS.length = 0;
  ROCK_COLLIDERS.length = 0;

  const visualGroup = new THREE.Group();
  visualGroup.name = "RockVisualGroup";
  const collisionGeometries = [];
  const collisionTransform = new THREE.Object3D();
  const slabGeometry = createPlateauGeometry(MAP_SEED);
  const rockGeometry = createBoulderGeometry(0);
  const slabInstances = [];
  const rockInstances = [];

  // Clear a tapering path from each spawn area to its actual starter field.
  // Filter after rolling each instance so the rest of the seeded map stays put.
  const approaches = GameWorld.initialNodes(MAP_SEED, terrain)
    .slice(0, 2).map((node, i) => {
      const base = ROCK_PATCHES[i];
      const dx = node.x - base.x, dz = node.z - base.z;
      const lengthSq = dx * dx + dz * dz;
      return (inst) => {
        const x = inst.x - base.x, z = inst.z - base.z;
        const t = THREE.MathUtils.clamp((x * dx + z * dz) / lengthSq, 0, 1);
        const clearance = 18 * (1 - t) + 3 + Math.max(inst.sx, inst.sz);
        return (x - dx * t) ** 2 + (z - dz * t) ** 2 < clearance ** 2;
      };
    });

  function addRockInstance(inst, options = {}) {
    if (!options.baseMesa && approaches.some(blocks => blocks(inst))) return;
    // Keep the same seeded rock rolls, but leave room for folded wings and landing gear.
    const radius = 1.2 * Math.max(inst.sx, inst.sz);
    if (!options.baseMesa && GameWorld.RAPTOR_PADS.some(pad =>
      Math.abs(inst.x - pad.x) < 9 + radius && Math.abs(inst.z - pad.z) < 15 + radius)) return;
    const shape = options.shape ?? "rock";
    const geometry = shape === "slab" ? slabGeometry : rockGeometry;
    const targetList = shape === "slab" ? slabInstances : rockInstances;
    targetList.push({
      geometry,
      inst: { ...inst },
      plateau: shape === "slab",
    });

    collisionTransform.position.set(inst.x, inst.y, inst.z);
    collisionTransform.rotation.set(inst.tiltX ?? 0, inst.rotY ?? 0, inst.tiltZ ?? 0);
    collisionTransform.scale.set(inst.sx, inst.sy, inst.sz);
    collisionTransform.updateMatrix();

    const collisionGeometry = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    collisionGeometry.deleteAttribute("normal");
    if (collisionGeometry.getAttribute("uv")) collisionGeometry.deleteAttribute("uv");
    collisionGeometry.applyMatrix4(collisionTransform.matrix);
    collisionGeometries.push(collisionGeometry);
    registerRockVolume(inst, options);
  }

  function overlapsExistingRock(inst, padding = 1.6) {
    const reach = Math.max(inst.sx, inst.sz);
    for (const collider of ROCK_COLLIDERS) {
      const dx = inst.x - collider.x;
      const dz = inst.z - collider.z;
      const minDist = Math.max(collider.radiusX, collider.radiusZ) + (reach * 0.54) + padding;
      if ((dx * dx) + (dz * dz) < minDist * minDist) return true;
    }
    return false;
  }

  for (let patchIndex = 0; patchIndex < ROCK_PATCHES.length; patchIndex += 1) {
    const patch = ROCK_PATCHES[patchIndex];
    const patchRng = mulberry32((patch.seed ^ 0x4f1bbcdc) >>> 0);
    const isStartPatch = patchIndex === 0;
    const topY = getRockPatchTopY(patch);
    const baseY = getRockPatchBaseHeight(patch);
    const mesaHeight = Math.max(2.8, (topY - baseY) + (patch.major ? 3.2 : 1.9));
    const mesaInst = {
      x: patch.x,
      y: baseY + (mesaHeight * 0.5),
      z: patch.z,
      sx: patch.plateauRadius * (patch.major ? 1.04 : 0.98),
      sy: mesaHeight,
      sz: patch.plateauRadius * randomRange(0.86, 1.04, patchRng),
      rotY: patch.approachAngle + randomRange(-0.12, 0.12, patchRng),
      tiltX: randomRange(-0.03, 0.03, patchRng),
      tiltZ: randomRange(-0.03, 0.03, patchRng),
    };

    if (patchIndex < 2) {
      // A tall tilted slab would form a second cliff at the top of the bank ramp.
      // Keep the walkable cap just above the shared terrain and inside its flat area.
      mesaInst.sx = mesaInst.sz = patch.plateauRadius * 0.92;
      mesaInst.tiltX = mesaInst.tiltZ = 0;
      mesaInst.y = topY + 0.12 - mesaHeight * 0.5;
    }
    addRockInstance(mesaInst, {
      baseMesa: patchIndex < 2,
      shape: "slab",
      registerCollider: true,
      walkable: true,
      radiusXOverride: mesaInst.sx * 0.9,
      radiusZOverride: mesaInst.sz * 0.9,
      platformRadiusXOverride: patch.plateauRadius * 0.94,
      platformRadiusZOverride: patch.plateauRadius * 0.88,
      topYOverride: topY + 0.12,
      bottomYOverride: baseY - 0.2,
    });

    if (isStartPatch) {
      // === SIETCH FORMATION ===
      // 1. Cliff-face arc: packed slabs hugging the back and sides of the mesa,
      //    creating a solid cliff wall the player sees from afar.
      const cliffBackAngle = patch.approachAngle + Math.PI;
      const cliffArcSpread = Math.PI * 1.1; // ~200 degrees arc on back half
      for (let ci = 0; ci < 5; ci += 1) {
        const cAngle = cliffBackAngle - cliffArcSpread * 0.5
          + (ci / 4) * cliffArcSpread
          + randomRange(-0.14, 0.14, patchRng);
        const cRadial = randomRange(patch.plateauRadius * 0.88, patch.plateauRadius * 1.18, patchRng);
        const cx = patch.x + Math.cos(cAngle) * cRadial;
        const cz = patch.z + Math.sin(cAngle) * cRadial;
        const cBase = sampleDuneHeight(cx, cz);
        const cTopFrac = randomRange(0.72, 1.05, patchRng);
        const cH = Math.max(5, topY * cTopFrac - cBase);
        const cliffInst = {
          x: cx, y: cBase + cH * 0.5, z: cz,
          sx: randomRange(6, 11, patchRng),
          sy: cH,
          sz: randomRange(5, 9, patchRng),
          rotY: cAngle + randomRange(-0.22, 0.22, patchRng),
          tiltX: randomRange(-0.05, 0.05, patchRng),
          tiltZ: randomRange(-0.05, 0.05, patchRng),
        };
        addRockInstance(cliffInst, { shape: "slab", registerCollider: true, walkable: false, colliderRadiusScale: 0.86 });
      }

      // 2. Two sentinel gateway pillars flanking the approach — taller than the mesa
      for (let ti = 0; ti < 2; ti += 1) {
        const side = ti === 0 ? -1 : 1;
        const tAngle = patch.approachAngle + side * 1.25;
        const tRadial = randomRange(patch.plateauRadius * 1.0, patch.plateauRadius * 1.28, patchRng);
        const tx = patch.x + Math.cos(tAngle) * tRadial;
        const tz = patch.z + Math.sin(tAngle) * tRadial;
        const tBase = sampleDuneHeight(tx, tz);
        const tH = (topY - tBase) + randomRange(4, 9, patchRng);
        const towerInst = {
          x: tx, y: tBase + tH * 0.5, z: tz,
          sx: randomRange(3.0, 5.2, patchRng),
          sy: tH,
          sz: randomRange(2.6, 4.2, patchRng),
          rotY: tAngle + randomRange(-0.18, 0.18, patchRng),
          tiltX: randomRange(-0.04, 0.04, patchRng),
          tiltZ: randomRange(-0.04, 0.04, patchRng),
        };
        if (overlapsExistingRock(towerInst, 0.85)) continue;
        addRockInstance(towerInst, { shape: "rock", registerCollider: true, walkable: false, colliderRadiusScale: 0.80 });
      }

      // 3. Approach debris field — rocks tumbling down from the cliff toward the player
      for (let di = 0; di < 12; di += 1) {
        const dSpread = patch.approachAngle + randomRange(-1.0, 1.0, patchRng);
        const dRadial = randomRange(patch.radius * 0.85, patch.radius * 1.8, patchRng);
        const dx = patch.x + Math.cos(dSpread) * dRadial;
        const dz = patch.z + Math.sin(dSpread) * dRadial;
        const dBase = sampleDuneHeight(dx, dz);
        // Taper size with distance — big near base, small far out
        const distFrac = Math.max(0, 1.0 - (dRadial - patch.radius * 0.85) / (patch.radius * 0.95));
        const dH = randomRange(0.5, 1.8 + 2.2 * distFrac, patchRng);
        const dInst = {
          x: dx, y: dBase + dH * 0.5, z: dz,
          sx: randomRange(0.7, 1.4 + 2.0 * distFrac, patchRng),
          sy: dH,
          sz: randomRange(0.6, 1.2 + 1.6 * distFrac, patchRng),
          rotY: randomRange(0, Math.PI * 2, patchRng),
          tiltX: randomRange(-0.28, 0.28, patchRng),
          tiltZ: randomRange(-0.28, 0.28, patchRng),
        };
        if (overlapsExistingRock(dInst, 0.5)) continue;
        addRockInstance(dInst, { shape: "rock", registerCollider: true, walkable: false, colliderRadiusScale: 0.78 });
      }

      // 4. Interior plateau rocks — cover and visual interest on top
      for (let ii = 0; ii < 8; ii += 1) {
        const iAngle = randomRange(0, Math.PI * 2, patchRng);
        const iRadial = randomRange(2, patch.plateauRadius * 0.80, patchRng);
        const ix = patch.x + Math.cos(iAngle) * iRadial;
        const iz = patch.z + Math.sin(iAngle) * iRadial;
        const iH = randomRange(1.2, 4.2, patchRng);
        const iInst = {
          x: ix, y: topY + iH * 0.44, z: iz,
          sx: randomRange(1.0, 4.0, patchRng),
          sy: iH,
          sz: randomRange(0.9, 3.2, patchRng),
          rotY: randomRange(0, Math.PI * 2, patchRng),
          tiltX: randomRange(-0.10, 0.10, patchRng),
          tiltZ: randomRange(-0.10, 0.10, patchRng),
        };
        if (overlapsExistingRock(iInst, 0.7)) continue;
        addRockInstance(iInst, { shape: "rock", registerCollider: true, walkable: false, colliderRadiusScale: 0.82 });
      }
    }


    const wallCount = patch.major ? (isStartPatch ? 7 : 6) : 3;
    for (let i = 0; i < wallCount; i += 1) {
      const angle = patch.approachAngle + ((i / wallCount) * Math.PI * 2) + randomRange(-0.35, 0.35, patchRng);
      if (isStartPatch) {
        const escapeDelta = Math.abs(shortestAngleDelta(angle, patch.approachAngle));
        const oppositeDelta = Math.abs(shortestAngleDelta(angle, patch.approachAngle + Math.PI));
        if (escapeDelta < 0.62 || oppositeDelta < 0.62) continue;
      }
      const radial = isStartPatch
        ? randomRange(patch.plateauRadius * 0.92, patch.plateauRadius * 1.22, patchRng)
        : randomRange(patch.plateauRadius * 1.08, patch.radius * 0.92, patchRng);
      const x = patch.x + (Math.cos(angle) * radial);
      const z = patch.z + (Math.sin(angle) * radial);
      if (isStartPatch && isInStartZone(x, z)) continue;

      const duneY = sampleDuneHeight(x, z);
      const topTarget = topY - randomRange(0.8, 2.8, patchRng);
      const height = isStartPatch
        ? Math.max(3.5, (topTarget - duneY) + randomRange(2.0, 5.0, patchRng))
        : Math.max(3, (topTarget - duneY) + randomRange(2.2, 4.8, patchRng));
      const inst = {
        x,
        y: duneY + (height * 0.5),
        z,
        sx: randomRange(isStartPatch ? 3.1 : 3.1, isStartPatch ? 5.5 : patch.major ? 5.9 : 4.4, patchRng),
        sy: height,
        sz: randomRange(isStartPatch ? 2.8 : 2.8, isStartPatch ? 4.8 : patch.major ? 5.2 : 4, patchRng),
        rotY: angle + randomRange(-0.25, 0.25, patchRng),
        tiltX: randomRange(-0.11, 0.11, patchRng),
        tiltZ: randomRange(-0.11, 0.11, patchRng),
      };
      if (overlapsExistingRock(inst, 1.1)) continue;
      addRockInstance(inst, {
        shape: "rock",
        registerCollider: true,
        walkable: false,
        colliderRadiusScale: 0.86,
      });
    }


    // Scattered small rocks at the base for visual grounding
    const baseRockCount = isStartPatch ? 14 : (patch.major ? 6 : 4);
    for (let bi = 0; bi < baseRockCount; bi += 1) {
      const bAngle = randomRange(0, Math.PI * 2, patchRng);
      const bDist = randomRange(patch.plateauRadius * 1.1, patch.radius * 1.25, patchRng);
      const bx = patch.x + (Math.cos(bAngle) * bDist);
      const bz = patch.z + (Math.sin(bAngle) * bDist);
      const bDuneY = sampleDuneHeight(bx, bz);
      const bH = randomRange(0.5, isStartPatch ? 2.2 : 1.6, patchRng);
      const bInst = {
        x: bx,
        y: bDuneY + (bH * 0.5),
        z: bz,
        sx: randomRange(0.8, isStartPatch ? 2.8 : 2.0, patchRng),
        sy: bH,
        sz: randomRange(0.7, isStartPatch ? 2.4 : 1.8, patchRng),
        rotY: randomRange(0, Math.PI * 2, patchRng),
        tiltX: randomRange(-0.22, 0.22, patchRng),
        tiltZ: randomRange(-0.22, 0.22, patchRng),
      };
      if (overlapsExistingRock(bInst, 0.6)) continue;
      addRockInstance(bInst, {
        shape: "rock",
        registerCollider: true,
        walkable: false,
        colliderRadiusScale: 0.78,
      });
    }

    const topPieces = patch.major ? 4 : 2;
    for (let i = 0; i < topPieces; i += 1) {
      const angle = randomRange(0, Math.PI * 2, patchRng);
      const radial = randomRange(0, patch.plateauRadius * 0.52, patchRng);
      const x = patch.x + (Math.cos(angle) * radial);
      const z = patch.z + (Math.sin(angle) * radial);
      const height = randomRange(1, patch.major ? 2.1 : 1.5, patchRng);
      const inst = {
        x,
        y: topY + (height * 0.44),
        z,
        sx: randomRange(patch.plateauRadius * 0.22, patch.plateauRadius * 0.42, patchRng),
        sy: height,
        sz: randomRange(patch.plateauRadius * 0.18, patch.plateauRadius * 0.34, patchRng),
        rotY: randomRange(0, Math.PI * 2, patchRng),
        tiltX: randomRange(-0.06, 0.06, patchRng),
        tiltZ: randomRange(-0.06, 0.06, patchRng),
      };
      addRockInstance(inst, {
        shape: "slab",
        registerCollider: true,
        walkable: true,
        platformRadiusScale: 0.84,
        colliderRadiusScale: 0.92,
      });
    }
  }

  const slopeRockRng = mulberry32((MAP_SEED ^ 0x7f4a7c15) >>> 0);
  const scatterHalfWorld = (GameWorld.CONFIG.raceSize * 0.5) - 30;
  const slopeThreshold = CONFIG.slopeSpeedAngleMax * 0.93;
  const slopeSpawnAttempts = 480;
  let slopeRockCount = 0;

  for (let attempt = 0; attempt < slopeSpawnAttempts; attempt += 1) {
    const x = randomRange(-scatterHalfWorld, scatterHalfWorld, slopeRockRng);
    const z = randomRange(-scatterHalfWorld, scatterHalfWorld, slopeRockRng);
    if (isInStartZone(x, z)) continue;
    if (sampleRockPatchHeight(x, z) > -Infinity) continue;

    const slopeAngle = sampleSlopeAngle(x, z);
    if (slopeAngle < slopeThreshold) continue;
    const steepness = THREE.MathUtils.clamp(
      (slopeAngle - slopeThreshold) / Math.max(0.001, 90 - slopeThreshold),
      0,
      1
    );
    const baseScale = THREE.MathUtils.lerp(1.9, 4.4, steepness);
    const inst = {
      x,
      y: sampleGroundHeight(x, z) + (baseScale * randomRange(0.5, 0.72, slopeRockRng)),
      z,
      sx: baseScale * randomRange(0.7, 1.14, slopeRockRng),
      sy: baseScale * randomRange(0.55, 0.95, slopeRockRng),
      sz: baseScale * randomRange(0.72, 1.1, slopeRockRng),
      rotY: randomRange(0, Math.PI * 2, slopeRockRng),
      tiltX: randomRange(-0.16, 0.16, slopeRockRng),
      tiltZ: randomRange(-0.16, 0.16, slopeRockRng),
    };
    if (overlapsExistingRock(inst, 1.4)) continue;

    addRockInstance(inst, {
      shape: "rock",
      registerCollider: true,
      walkable: false,
      colliderRadiusScale: 0.84,
    });
    slopeRockCount += 1;
    if (slopeRockCount >= 22) break;
  }

  // ── Arrakeen Ridge Pass ──────────────────────────────────────────────
  // Scattered tectonic fin-rocks in the open sand. Elongated, tilted,
  // partially buried. Not safe zones — just cover and visual texture.
  const ridgeRng = mulberry32((MAP_SEED ^ 0xd3a1b2c4) >>> 0);
  const ridgeHalfWorld = (GameWorld.CONFIG.raceSize * 0.5) - 40;
  const ridgeClusterCount = 110;

  for (let ci = 0; ci < ridgeClusterCount; ci += 1) {
    const hubX = randomRange(-ridgeHalfWorld, ridgeHalfWorld, ridgeRng);
    const hubZ = randomRange(-ridgeHalfWorld, ridgeHalfWorld, ridgeRng);

    // Skip if near start area or inside an existing rock patch
    if (isInStartZone(hubX, hubZ)) continue;
    let nearPatch = false;
    for (const p of ROCK_PATCHES) {
      const pdx = hubX - p.x, pdz = hubZ - p.z;
      if ((pdx * pdx) + (pdz * pdz) < (p.radius + 18) * (p.radius + 18)) { nearPatch = true; break; }
    }
    if (nearPatch) continue;

    // Shared ridge strike direction for this cluster
    const strikeAngle = randomRange(0, Math.PI, ridgeRng);
    const rockCount = 3 + Math.floor(ridgeRng() * 3); // 3-5 per cluster

    for (let ri = 0; ri < rockCount; ri += 1) {
      // Spread along the strike axis so the cluster looks like a continuous ridge
      const along = randomRange(-14, 14, ridgeRng);
      const across = randomRange(-4, 4, ridgeRng);
      const rx = hubX + Math.cos(strikeAngle) * along - Math.sin(strikeAngle) * across;
      const rz = hubZ + Math.sin(strikeAngle) * along + Math.cos(strikeAngle) * across;

      if (isInStartZone(rx, rz)) continue;

      const duneY = sampleDuneHeight(rx, rz);
      const sY = randomRange(1.6, 3.8, ridgeRng);
      const inst = {
        x: rx,
        y: duneY - sY * 0.18,   // center slightly below surface — 30% pokes up
        z: rz,
        sx: randomRange(2.8, 6.0, ridgeRng),
        sy: sY,
        sz: randomRange(7, 16, ridgeRng),  // long axis aligned to strike
        rotY: strikeAngle + randomRange(-0.22, 0.22, ridgeRng),
        tiltX: randomRange(-0.32, 0.32, ridgeRng),
        tiltZ: randomRange(-0.28, 0.28, ridgeRng),
      };
      if (overlapsExistingRock(inst, 0.55)) continue;
      addRockInstance(inst, {
        shape: "rock",
        registerCollider: true,
        walkable: false,
        colliderRadiusScale: 0.80,
      });
    }
  }
  // ── End Arrakeen Ridge Pass ──────────────────────────────────────────

  visualGroup.add(bakeRockMesh([...slabInstances, ...rockInstances], {
    groundHeight: sampleGroundHeight,
    material: rockMaterial,
    shadows: CONFIG.shadowEnabled,
  }));

  // Monuments: the far landmark patches carry a towering sandstone formation (a wall, spires,
  // a horseshoe, an arch, a mesa, a pinnacle, an outcrop or stacks) built from the patch seed, so every client gets the same shape and collision.
  const monuments = [];
  for (let patchIndex = 2; patchIndex < ROCK_PATCHES.length; patchIndex += 1) {
    const patch = ROCK_PATCHES[patchIndex];
    if (!patch.formation) continue;
    // world.js chose the formation, so the server knows the same thing.
    const { kind: archetype, radius, height, facing } = patch.formation;
    const formation = buildRockPatch(patch, {
      groundHeight: sampleGroundHeight,
      archetype,
      radius,
      facing,
      heightScale: (archetype === "arch" ? 1.5 : 1.25) * height,
      material: createSandstoneMaterial({ seed: patch.seed }),
    });
    formation.mesh.matrixAutoUpdate = false;
    formation.mesh.updateMatrix();
    visualGroup.add(formation.mesh);
    collisionGeometries.push(formation.collisionGeometry);
    monuments.push({ x: patch.x, z: patch.z, radius, archetype, height: formation.maxHeight });
  }

  const fallbackGeometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const mergedCollisionGeometry = collisionGeometries.length > 1
    ? (mergeGeometries(collisionGeometries, false) ?? collisionGeometries[0])
    : (collisionGeometries[0] ?? fallbackGeometry);
  const collisionMesh = new THREE.Mesh(
    mergedCollisionGeometry,
    new THREE.MeshBasicMaterial({ visible: false })
  );
  collisionMesh.name = "RockCollisionMesh";

  return { visualGroup, collisionMesh, monuments };
}
