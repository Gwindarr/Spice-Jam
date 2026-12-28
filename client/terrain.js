// Dune tiles and ground height: what is underfoot at any point.
import * as THREE from "three";
import {
  getRockPlatformSupport, sampleRockPatchSupportHeight, sampleWorldCollisionSupportHeight,
} from "./collision.js";
import { CONFIG } from "./config.js";
import { ROCK_PATCHES, TERRAIN_WORLD, sandMaterial, scene } from "./main.js";

const tempRockColor = new THREE.Color();
const terrainTiles = new Map();
const terrainPalette = {
  valley: new THREE.Color(0x9a562a), // deep warm sienna-amber trough
  crest: new THREE.Color(0xe8b97a),  // sunlit golden-ochre crest
  rock: new THREE.Color(0x76482b),   // warm iron-oxide sandstone ground
  sand: new THREE.Color(),
};
let terrainTileIndex = null;

export function sampleDuneHeight(x, z) {
  return GameWorld.duneHeight(TERRAIN_WORLD, x, z);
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

function sampleRockPatchBlend(worldX, worldZ) {
  let blend = 0;
  for (const patch of ROCK_PATCHES) {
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

export function sampleRockPatchHeight(worldX, worldZ) {
  let height = -Infinity;
  for (const patch of ROCK_PATCHES) {
    const dx = worldX - patch.x;
    const dz = worldZ - patch.z;
    const dist = Math.sqrt((dx * dx) + (dz * dz));
    if (dist > patch.radius) continue;
    height = Math.max(height, GameWorld.patchHeight(patch, dist, getRockPatchTopY(patch),
      sampleDuneHeight(worldX, worldZ)));
  }

  return height;
}

// The desert is built in square tiles around the camera. The haze hides anything
// farther than a few tiles, so distant tiles are never built and old ones are freed.
function buildTerrainTile(ix, iz) {
  const size = CONFIG.terrainTileSize;
  const segments = CONFIG.terrainTileSegments;
  const step = size / segments;
  const side = segments + 1;
  const ring = side + 2; // one extra sample all round, for seamless normals
  const heights = new Float32Array(ring * ring);
  const x0 = ix * size;
  const z0 = iz * size;
  for (let j = 0; j < ring; j += 1) {
    for (let i = 0; i < ring; i += 1) {
      heights[(j * ring) + i] = sampleGroundHeight(x0 + ((i - 1) * step), z0 + ((j - 1) * step));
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
      const nx = heights[h - 1] - heights[h + 1];
      const nz = heights[h - ring] - heights[h + ring];
      const ny = 2 * step;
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
      const blend = sampleRockPatchBlend(x, z);
      rockData[v] = blend;
      tempRockColor.copy(sand).lerp(rock, blend * 0.85);
      colors[v * 3] = tempRockColor.r;
      colors[(v * 3) + 1] = tempRockColor.g;
      colors[(v * 3) + 2] = tempRockColor.b;
    }
  }

  if (!terrainTileIndex) {
    const index = [];
    for (let j = 0; j < segments; j += 1) {
      for (let i = 0; i < segments; i += 1) {
        const a = (j * side) + i;
        const b = a + 1;
        const c = a + side;
        const d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
    terrainTileIndex = new THREE.Uint16BufferAttribute(index, 1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aRock", new THREE.BufferAttribute(rockData, 1));
  geometry.setAttribute("aRidge", new THREE.BufferAttribute(ridgeData, 1));
  geometry.setIndex(terrainTileIndex);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  const mesh = new THREE.Mesh(geometry, sandMaterial);
  mesh.receiveShadow = CONFIG.shadowEnabled;
  mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return mesh;
}

// Build missing tiles near (x, z), nearest first, and free those left far behind.
export function updateTerrainTiles(x, z, buildBudget = 1) {
  const size = CONFIG.terrainTileSize;
  const reach = CONFIG.terrainViewTiles;
  const cx = Math.floor(x / size);
  const cz = Math.floor(z / size);
  let built = 0;
  for (let ringIndex = 0; ringIndex <= reach && built < buildBudget; ringIndex += 1) {
    for (let dz = -ringIndex; dz <= ringIndex && built < buildBudget; dz += 1) {
      for (let dx = -ringIndex; dx <= ringIndex && built < buildBudget; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ringIndex) continue;
        const key = `${cx + dx},${cz + dz}`;
        if (terrainTiles.has(key)) continue;
        const mesh = buildTerrainTile(cx + dx, cz + dz);
        mesh.visible = terrainVisible;
        terrainTiles.set(key, { ix: cx + dx, iz: cz + dz, mesh });
        built += 1;
      }
    }
  }
  if (terrainTiles.size > ((reach * 2) + 3) ** 2) {
    for (const [key, tile] of terrainTiles) {
      if (Math.max(Math.abs(tile.ix - cx), Math.abs(tile.iz - cz)) <= reach + 2) continue;
      scene.remove(tile.mesh);
      tile.mesh.geometry.dispose();
      terrainTiles.delete(key);
    }
  }
}

let terrainVisible = true;
export function setTerrainVisible(visible) {
  if (terrainVisible === visible) return;
  terrainVisible = visible;
  for (const tile of terrainTiles.values()) {
    tile.mesh.visible = visible;
  }
}

export function createTerrain() {
  updateTerrainTiles(CONFIG.playerStart.x, CONFIG.playerStart.z, Infinity);
}

export function sampleGroundHeight(worldX, worldZ) {
  return Math.max(sampleDuneHeight(worldX, worldZ), sampleRockPatchHeight(worldX, worldZ));
}

export function samplePlayerGroundHeight(worldX, worldZ, feetY = Infinity, velocityY = 0) {
  let height = sampleDuneHeight(worldX, worldZ);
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

export function sampleSlopeAngle(worldX, worldZ) {
  const dx = sampleGroundHeight(worldX + 0.8, worldZ) - sampleGroundHeight(worldX - 0.8, worldZ);
  const dz = sampleGroundHeight(worldX, worldZ + 0.8) - sampleGroundHeight(worldX, worldZ - 0.8);
  const rise = Math.sqrt(dx * dx + dz * dz) / 1.6;
  return Math.atan(rise) * (180 / Math.PI);
}

// Returns slope steepness [0..1] where 1 = CONFIG.slopeSpeedAngleMax degrees.
export function sampleSlopeFactor(worldX, worldZ) {
  return THREE.MathUtils.clamp(sampleSlopeAngle(worldX, worldZ) / CONFIG.slopeSpeedAngleMax, 0, 1);
}

export function getSurfaceType(worldX, worldZ) {
  if (sampleRockPatchHeight(worldX, worldZ) > -Infinity) return "rock";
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
  const halfWorld = (CONFIG.worldSize * 0.5) - padding;
  return (
    worldX >= -halfWorld &&
    worldX <= halfWorld &&
    worldZ >= -halfWorld &&
    worldZ <= halfWorld
  );
}
