// Dune tiles and ground height: what is underfoot at any point.
import { CALADAN, caladanFooting, caladanGround, onCaladan } from "../planets.js";
import * as THREE from "three";
import {
  getRockPlatformSupport, sampleRockPatchSupportHeight, sampleWorldCollisionSupportHeight,
} from "../collision.js";
import { CONFIG } from "../../config.js";
import { duneIndices, duneTiles } from "./dune-grid.js";
import { wallHeight } from "./sietch-site.js";

let rockPatches, sandMaterial, scene, terrain;

export function configureTerrain(dependencies) {
  ({ rockPatches, sandMaterial, scene, terrain } = dependencies);
}

const tempRockColor = new THREE.Color();
const terrainTiles = new Map();
// The stitched grid fills one rectangle. Keep its old extent until the whole new grid is ready.
const terrainBounds = new THREE.Box3();
const terrainPalette = {
  valley: new THREE.Color(0x9a562a), // deep warm sienna-amber trough
  crest: new THREE.Color(0xe8b97a),  // sunlit golden-ochre crest
  rock: new THREE.Color(0x76482b),   // warm iron-oxide sandstone ground
  sand: new THREE.Color(),
  bled: new THREE.Color(0xdda268),
  erg: new THREE.Color(0xe78646),
  wall: new THREE.Color(0x91543c),
  salt: new THREE.Color(0xfaf2de),
  city: new THREE.Color(0xc39a6c), // trodden dust over levelled rock
};
const tileIndices = new Map();
let focusX, focusZ, pending;

export function sampleDuneHeight(x, z, feetY) {
  return wallHeight(terrain, x, z, undefined, feetY);
}

export function smoothstep(t) {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function shortestAngleDelta(a, b) {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

export function getRockPatchBaseHeight(patch) {
  if (patch.baseHeight === undefined) {
    patch.baseHeight = sampleDuneHeight(patch.x, patch.z);
  }
  return patch.baseHeight;
}

export function getRockPatchTopY(patch) {
  return getRockPatchBaseHeight(patch) + patch.rise;
}

function sampleRockPatchBlend(worldX, worldZ, patches) {
  let blend = 0;
  for (const patch of patches) {
    const dx = worldX - patch.x;
    const dz = worldZ - patch.z;
    const dist = Math.sqrt((dx * dx) + (dz * dz));
    const colorRadius = patch.plateauRadius + (patch.major ? 3.2 : 2.1);
    if (dist >= colorRadius) continue;
    const t = dist <= patch.plateauRadius
      ? 1
      : 1 - smoothstep((dist - patch.plateauRadius) / Math.max(0.001, colorRadius - patch.plateauRadius));
    blend = Math.max(blend, t);
  }
  return blend;
}

export function sampleRockPatchHeight(worldX, worldZ, patches = rockPatches) {
  let height = -Infinity;
  for (const patch of patches) {
    const dx = worldX - patch.x;
    const dz = worldZ - patch.z;
    const dist = Math.sqrt((dx * dx) + (dz * dz));
    if (dist > patch.radius) continue;
    height = Math.max(height, GameWorld.patchHeight(patch, dist, getRockPatchTopY(patch),
      sampleDuneHeight(worldX, worldZ)));
  }

  return height;
}

function buildTerrainTile(x0, z0, step, segments = CONFIG.terrainTileSegments) {
  const size = segments * step;
  const side = segments + 1;
  const ring = side + 2;
  const heights = new Float32Array(ring * ring);
  // Broad phase for the entire tile including its normal samples.
  const patches = rockPatches.filter(p => p.x + p.radius >= x0 - step && p.x - p.radius <= x0 + size + step
    && p.z + p.radius >= z0 - step && p.z - p.radius <= z0 + size + step);
  const layers = new Float32Array(side * side * 4);
  const erg = new Float32Array(side * side); // Only used for vertex tint.
  const city = new Float32Array(side * side);
  const surface = {};
  const ground = (x, z) => Math.max(wallHeight(terrain, x, z, surface), sampleRockPatchHeight(x, z, patches));
  for (let j = 0; j < ring; j += 1) {
    for (let i = 0; i < ring; i += 1) {
      heights[(j * ring) + i] = ground(x0 + ((i - 1) * step), z0 + ((j - 1) * step));
      if (i && j && i <= side && j <= side) {
        const k = 4 * ((j - 1) * side + i - 1);
        layers[k] = surface.stone;
        layers[k + 1] = surface.salt;
        layers[k + 2] = surface.bled;
        layers[k + 3] = surface.cliff;
        erg[k / 4] = surface.erg;
        city[k / 4] = surface.city;
      }
    }
  }

  const positions = new Float32Array(side * side * 3);
  const normals = new Float32Array(side * side * 3);
  const colors = new Float32Array(side * side * 3);
  const rockData = new Float32Array(side * side);
  const ridgeData = new Float32Array(side * side);
  const CREST_HEIGHT = 34;
  const { valley, crest, rock, sand } = terrainPalette;
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) {
      const v = (j * side) + i;
      const h = ((j + 1) * ring) + (i + 1);
      const x = x0 + (i * step);
      const z = z0 + (j * step);
      const y = heights[h];
      positions[v * 3] = x;
      positions[(v * 3) + 1] = y;
      positions[(v * 3) + 2] = z;

      // Normal from the height field itself, so neighbouring tiles agree at the seam.
      const border = (i === 0 || j === 0 || i === segments || j === segments) && step !== 0.5;
      const nx = border ? ground(x - 0.5, z) - ground(x + 0.5, z) : heights[h - 1] - heights[h + 1];
      const nz = border ? ground(x, z - 0.5) - ground(x, z + 0.5) : heights[h - ring] - heights[h + ring];
      const ny = border ? 1 : 2 * step;
      const inv = 1 / Math.hypot(nx, ny, nz);
      normals[v * 3] = nx * inv;
      normals[(v * 3) + 1] = ny * inv;
      normals[(v * 3) + 2] = nz * inv;

      // Local convexity identifies knife-edge dune crests for backlit rim glow.
      const avgNbr = 0.25 * (heights[h - 1] + heights[h + 1] + heights[h - ring] + heights[h + ring]);
      const ridge = THREE.MathUtils.clamp((y - avgNbr) * (2.6 / step), 0, 1);
      ridgeData[v] = ridge;

      // Height tint only: the lights and the sand shader do the rest, so the dunes
      // stay correct as the sun moves.
      const heightFactor = THREE.MathUtils.clamp((y - 2) / CREST_HEIGHT, 0, 1);
      sand.lerpColors(valley, crest, Math.pow(heightFactor, 0.78));
      sand.offsetHSL(0, 0, Math.sin(x * 0.008) * Math.sin(z * 0.01) * 0.02);
      const k = 4 * v;
      sand.lerp(terrainPalette.bled, layers[k + 2] * 0.75)
        .lerp(terrainPalette.erg, erg[v] * 0.53)
        .lerp(terrainPalette.wall, layers[k])
        .lerp(terrainPalette.salt, layers[k + 1])
        .lerp(terrainPalette.city, city[v]);
      const blend = sampleRockPatchBlend(x, z, patches);
      rockData[v] = blend;
      tempRockColor.copy(sand).lerp(rock, blend * 0.85);
      colors[v * 3] = tempRockColor.r;
      colors[(v * 3) + 1] = tempRockColor.g;
      colors[(v * 3) + 2] = tempRockColor.b;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aRegion", new THREE.BufferAttribute(layers, 4));
  geometry.setAttribute("aRock", new THREE.BufferAttribute(rockData, 1));
  geometry.setAttribute("aRidge", new THREE.BufferAttribute(ridgeData, 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  const mesh = new THREE.Mesh(geometry, sandMaterial);
  mesh.castShadow = CONFIG.shadowEnabled;
  mesh.receiveShadow = CONFIG.shadowEnabled;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

// Sample the same grid as the nearest dune tiles, including regional colour,
// ridge lighting and the world-space ripple map. The caller owns only the geometry.
export function createSandPatch({ x, z }) {
  const step = CONFIG.terrainSteps[0], segments = 16;
  const start = v => (Math.round(v / step) - segments / 2) * step;
  const mesh = buildTerrainTile(start(x), start(z), step, segments);
  mesh.geometry.setIndex(new THREE.Uint16BufferAttribute(duneIndices(segments, 0), 1));
  mesh.castShadow = false;
  return mesh;
}

// A low moving crest of loose sand. Reuse the terrain shader so the
// ripples stay fixed in world space as the sand heaves underneath them.
export function createSandWake(post) {
  const steps = 12;
  const mesh = buildTerrainTile(post.x - 3, post.z - 3, .5, steps);
  const geo = mesh.geometry, vertices = geo.attributes.position;
  geo.setIndex(new THREE.Uint16BufferAttribute(duneIndices(steps, 0), 1));
  mesh.name = "Disturbed sand";
  mesh.visible = false;
  scene.add(mesh);
  mesh.move = (p, yaw, surge) => {
    mesh.visible = true;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const half = steps / 2;
    let i = 0;
    for (let row = -half; row <= half; row++) {
      for (let col = -half; col <= half; col++) {
        const u = col / half, v = row / half;
        const across = 2.6 * u + .24 * Math.sin(6 * v), along = 4.5 * v - 1.4;
        const x = across * cos + along * sin, z = along * cos - across * sin;
        const crest = smoothstep(1 - u * u - v * v) * (.32 + .16 * surge + .14 * v + .04 * Math.sin(9 * v + 2 * u));
        const y = sampleDuneHeight(p.x + x, p.z + z);
        vertices.setXYZ(i++, p.x + x, y + crest - .10, p.z + z);
      }
    }
    vertices.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
  return mesh;
}

// Prepare a few tiles per frame, then swap the entire grid at once. Until
// the swap, the old grid and all its stitched edges remain visible.
export function updateTerrainTiles(x, z, budget = 4) {
  if (onCaladan(x, z)) return; // no dunes under the sea
  const { terrainSteps, terrainTileSegments } = CONFIG;
  const stride = 2 * terrainSteps[0] * terrainTileSegments;
  const cx = Math.floor(x / stride);
  const cz = Math.floor(z / stride);
  // Initial placement and teleports must have full detail immediately.
  if (Math.abs(cx - focusX) > 1 || Math.abs(cz - focusZ) > 1) budget = Infinity;
  if (cx !== focusX || cz !== focusZ) {
    focusX = cx;
    focusZ = cz;
    const layout = new Map();
    const missing = [];
    for (const tile of duneTiles(x, z, terrainSteps, terrainTileSegments)) {
      const key = tile.step + "," + tile.x + "," + tile.z;
      layout.set(key, tile);
      if (!terrainTiles.has(key)) missing.push(key);
    }
    pending = { layout, missing };
  }
  if (!pending) return;
  const { layout, missing } = pending;
  while (missing.length && budget-- > 0) {
    const key = missing.pop();
    const tile = layout.get(key);
    terrainTiles.set(key, buildTerrainTile(tile.x, tile.z, tile.step));
  }
  if (missing.length) return;

  terrainBounds.makeEmpty();
  for (const [key, mesh] of terrainTiles) {
    const tile = layout.get(key);
    if (!tile) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      terrainTiles.delete(key);
      continue;
    }
    terrainBounds.union(mesh.geometry.boundingBox);
    const { edges } = tile;
    if (mesh.userData.edges === edges) continue;
    if (!tileIndices.has(edges)) tileIndices.set(edges, duneIndices(terrainTileSegments, edges));
    const index = tileIndices.get(edges);
    if (!mesh.geometry.index) {
      mesh.geometry.setIndex(new THREE.Uint16BufferAttribute(index, 1));
      mesh.visible = terrainVisible;
      scene.add(mesh);
    } else {
      mesh.geometry.index.array.set(index);
      mesh.geometry.index.needsUpdate = true;
    }
    mesh.userData.edges = edges;
  }
  pending = null;
}

export function invalidateTerrainTiles() {
  for (const mesh of terrainTiles.values()) {
    scene.remove(mesh);
    mesh.geometry.dispose();
  }
  terrainTiles.clear();
  terrainBounds.makeEmpty();
  focusX = focusZ = pending = undefined;
}

let terrainVisible = true;
export function isTerrainVisibleAt(x, z, halfX = 0, halfZ = 0) {
  const { min, max } = terrainBounds;
  return terrainVisible && x - halfX >= min.x && x + halfX <= max.x &&
    z - halfZ >= min.z && z + halfZ <= max.z;
}

export function setTerrainVisible(visible) {
  if (terrainVisible === visible) return;
  terrainVisible = visible;
  for (const mesh of terrainTiles.values()) mesh.visible = visible;
}

export function createTerrain() {
  updateTerrainTiles(CONFIG.playerStart.x, CONFIG.playerStart.z, Infinity);
}

export function sampleGroundHeight(worldX, worldZ, feetY) {
  if (onCaladan(worldX, worldZ)) return caladanGround(worldX, worldZ, feetY);
  return Math.max(sampleDuneHeight(worldX, worldZ, feetY), sampleRockPatchHeight(worldX, worldZ));
}

export function samplePlayerGroundHeight(worldX, worldZ, feetY = Infinity, velocityY = 0) {
  if (onCaladan(worldX, worldZ)) return caladanFooting(worldX, worldZ, feetY);
  let height = sampleDuneHeight(worldX, worldZ, feetY);
  const patchSupportY = sampleRockPatchSupportHeight(worldX, worldZ, feetY, velocityY);
  if (patchSupportY > -Infinity) {
    height = Math.max(height, patchSupportY);
  }
  const platformSupport = getRockPlatformSupport(worldX, worldZ, feetY, velocityY);
  if (platformSupport) {
    height = Math.max(height, platformSupport.y);
  }
  const worldSupportY = sampleWorldCollisionSupportHeight(worldX, worldZ, feetY, velocityY);
  if (worldSupportY > -Infinity) {
    height = Math.max(height, worldSupportY);
  }
  if (typeof GameWorld !== "undefined" && GameWorld.heighlinerDeckHeight) {
    const deckY = GameWorld.heighlinerDeckHeight(worldX, worldZ);
    if (deckY > -Infinity && Number.isFinite(feetY) && feetY >= deckY - 4) {
      height = Math.max(height, deckY);
    }
  }

  return height;
}

export function sampleSlopeAngle(worldX, worldZ, feetY) {
  const dx = sampleGroundHeight(worldX + 0.8, worldZ, feetY) - sampleGroundHeight(worldX - 0.8, worldZ, feetY);
  const dz = sampleGroundHeight(worldX, worldZ + 0.8, feetY) - sampleGroundHeight(worldX, worldZ - 0.8, feetY);
  const rise = Math.sqrt(dx * dx + dz * dz) / 1.6;
  return Math.atan(rise) * (180 / Math.PI);
}

// Returns slope steepness [0..1] where 1 = CONFIG.slopeSpeedAngleMax degrees.
export function sampleSlopeFactor(worldX, worldZ, feetY) {
  return THREE.MathUtils.clamp(sampleSlopeAngle(worldX, worldZ, feetY) / CONFIG.slopeSpeedAngleMax, 0, 1);
}

// A rock patch protects the entire ramp, including the sand covering its edge.
// Use the same rock blend as the dune tiles only when the feet touch that mesh.
export function footstepSurface({ x, y, z }, surface) {
  if (surface !== "rock" || onCaladan(x, z) || GameWorld.isBedrock(terrain, x, z)) return surface;
  if (sampleRockPatchBlend(x, z, rockPatches) >= .45) return "rock";
  return Math.abs(y - sampleGroundHeight(x, z, y)) < .15 ? "sand" : "rock";
}

export function getSurfaceType(worldX, worldZ) {
  if (onCaladan(worldX, worldZ)) return "rock";
  if (GameWorld.isBedrock(terrain, worldX, worldZ) || sampleRockPatchHeight(worldX, worldZ) > -Infinity) return "rock";
  return getRockPlatformSupport(worldX, worldZ) ? "rock" : "sand";
}

export function isInStartZone(worldX, worldZ) {
  const dx = worldX - CONFIG.playerStart.x;
  const dz = worldZ - CONFIG.playerStart.z;
  const radius = 12;
  return (dx * dx) + (dz * dz) <= radius * radius;
}

export function isInsideStartMesaSafeZone(worldX, worldZ) {
  const dx = worldX - CONFIG.playerStart.x;
  const dz = worldZ - CONFIG.playerStart.z;
  const radius = 41;
  return (dx * dx) + (dz * dz) <= radius * radius;
}

export function isInsideWorldBounds(worldX, worldZ, padding = 0) {
  if (onCaladan(worldX, worldZ)) return Math.hypot(worldX - CALADAN.x, worldZ - CALADAN.z) <= CALADAN.radius - padding;
  const halfWorld = (CONFIG.worldSize * 0.5) - padding;
  return (
    worldX >= -halfWorld &&
    worldX <= halfWorld &&
    worldZ >= -halfWorld &&
    worldZ <= halfWorld
  );
}
