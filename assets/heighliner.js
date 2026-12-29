// Spice Jam Guild Heighliner: a closed hull kilometres long, one lit docking bay,
// a cargo hold of racked frigates and the Navigator's sealed tank.
// ES module for Three.js: createHeighliner(THREE, config).
import { buildHold } from "./heighliner-hold.js";

function makeDeckTexture(THREE) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#1b1f26";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle steel deck plating grid
  ctx.strokeStyle = "rgba(110, 128, 150, 0.22)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
  }
  // Darker magnetic clamp strips
  ctx.fillStyle = "rgba(10, 12, 16, 0.55)";
  ctx.fillRect(92, 0, 24, 512);
  ctx.fillRect(396, 0, 24, 512);

  // Subtle amber hazard chevrons along edges
  ctx.fillStyle = "rgba(235, 162, 68, 0.35)";
  for (let y = 0; y < 512; y += 32) {
    ctx.fillRect(14, y, 8, 16);
    ctx.fillRect(490, y, 8, 16);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHullTexture(THREE) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#222730";
  ctx.fillRect(0, 0, 512, 512);

  // Brutalist monolithic armor plates
  for (let y = 0; y < 512; y += 32) {
    for (let x = 0; x < 512; x += 64) {
      const shade = 26 + ((x * 7 + y * 13) % 18);
      ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 8})`;
      ctx.fillRect(x + 2, y + 2, 60, 28);
    }
  }
  ctx.strokeStyle = "rgba(8, 10, 14, 0.7)";
  ctx.lineWidth = 2;
  for (let y = 0; y <= 512; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftParticleTexture(THREE, inner, mid) {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, inner);
  g.addColorStop(0.4, mid);
  g.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// Concatenate non-indexed geometries into one.
function mergeGeometries(THREE, geometries, names) {
  const total = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
  const merged = new THREE.BufferGeometry();
  for (const name of names) {
    const size = name === "uv" ? 2 : 3;
    const data = new Float32Array(total * size);
    let at = 0;
    for (const g of geometries) {
      data.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return merged;
}

export function createHeighliner(THREE, cfg) {
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  const group = new THREE.Group();
  group.name = "GuildHeighliner";
  group.position.set(cfg.x, cfg.y, cfg.z);

  // Everything below is in the ship's own frame: x to starboard, y up, z toward the bow.
  const HALF = cfg.length / 2;            // 1500
  const W = cfg.halfWidth;                // 300
  const TOP = cfg.top - cfg.y;            // 430
  const BOTTOM = cfg.bottom - cfg.y;      // -90
  const deckY = cfg.deckY - cfg.y;        // -34
  const bay = cfg.bay;                    // the one way in, through the port flank
  const bayTop = deckY + bay.height;

  const hullTex = track(makeHullTexture(THREE));
  const deckTex = track(makeDeckTexture(THREE));
  const standard = (options) => track(new THREE.MeshStandardMaterial(options));
  const glow = (color, opacity = 1) => track(new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
  const mats = {
    // A little light of its own keeps the night side readable as a shape against the stars.
    hull: standard({ map: hullTex, color: 0x6a7282, roughness: 0.62, metalness: 0.55, side: THREE.DoubleSide, emissive: 0x0b0e14 }),
    plate: standard({ map: hullTex, color: 0x4d5462, roughness: 0.6, metalness: 0.6, emissive: 0x10141c, side: THREE.DoubleSide }),
    dark: standard({ color: 0x1b2029, roughness: 0.52, metalness: 0.76 }),
    wall: standard({ map: hullTex, color: 0x59606c, roughness: 0.66, metalness: 0.5 }),
    rib: standard({ color: 0x626e82, roughness: 0.4, metalness: 0.7 }),
    brass: standard({ color: 0xa48046, roughness: 0.34, metalness: 0.85 }),
    bronze: standard({ color: 0x3a2c1c, roughness: 0.42, metalness: 0.88, side: THREE.DoubleSide }),
    deck: standard({ map: deckTex, color: 0x9aa3b2, roughness: 0.55, metalness: 0.58 }),
    dais: standard({ color: 0x201c19, roughness: 0.36, metalness: 0.68 }),
    shipA: standard({ color: 0x2c3530, roughness: 0.5, metalness: 0.7 }),
    shipB: standard({ color: 0x272b36, roughness: 0.5, metalness: 0.7 }),
    shipC: standard({ color: 0x3a3028, roughness: 0.5, metalness: 0.7 }),
    green: standard({ color: 0x2f6b46, roughness: 0.5, metalness: 0.4 }),
    red: standard({ color: 0x8a2f24, roughness: 0.5, metalness: 0.4 }),
    ochre: standard({ color: 0xb08a3a, roughness: 0.5, metalness: 0.4 }),
    amber: glow(0xffb85c),
    strip: glow(0xffcc7a, 0.9),
    cool: glow(0x8cc8ff),
    engine: glow(0x5f86ff, 0.7),
  };

  // Pieces are gathered by material and merged, so the whole ship is a handful of meshes.
  // A piece marked solid also goes into the collider: what is drawn is what stops you.
  const pieces = new Map(), solids = [];
  function put(geometry, material, solid = true) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!pieces.has(material)) pieces.set(material, []);
    pieces.get(material).push(g);
    if (solid) solids.push(g);
    return g;
  }
  // A box centred at (x, y, z). Textured boxes repeat their texture every `tile` metres.
  function box(x, y, z, w, h, d, material, { solid = true, tile = 60, rotX = 0, rotY = 0, shape } = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (material.map) {
      const uv = g.attributes.uv, spans = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let i = 0; i < uv.count; i++) {
        const [su, sv] = spans[Math.floor(i / 4)];
        uv.setXY(i, uv.getX(i) * su / tile, uv.getY(i) * sv / tile);
      }
    }
    if (shape) {
      const p = g.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        shape(v.fromBufferAttribute(p, i));
        p.setXYZ(i, v.x, v.y, v.z);
      }
      g.deleteAttribute("normal");
    }
    if (rotX) g.rotateX(rotX);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    return put(g, material, solid);
  }
  // A cylinder along y, or along z when `along` is "z".
  function drum(x, y, z, radius, height, material, { solid = true, along = "y", top = radius, sides = 20, open = false, start = 0, arc = Math.PI * 2 } = {}) {
    const g = new THREE.CylinderGeometry(top, radius, height, sides, 1, open, start, arc);
    if (along === "z") g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    return put(g, material, solid);
  }
  let seed = 0x51ce7a3;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b) => a + (b - a) * random();

  // ── 1. THE HULL: a slab-sided prism, tapering to a blade at the bow ───
  const MID = 170; // the height the hull narrows toward at its ends
  const profile = [
    [-200, BOTTOM], [-W, BOTTOM + 40], [-W, deckY], [-W, bayTop], [-W, 250], [-180, TOP],
    [180, TOP], [W, 250], [W, BOTTOM + 40], [200, BOTTOM],
  ];
  const BAY_SEGMENT = 2; // profile[2] to profile[3] is the height of the bay mouth
  const bayZ0 = bay.z - bay.halfWidth, bayZ1 = bay.z + bay.halfWidth;
  const stations = [
    [-HALF, 0.62, 0.62], [-HALF + 120, 0.9, 0.9], [-HALF + 350, 1, 1], [-800, 1, 1], [-420, 1, 1], [-200, 1, 1],
    [bayZ0, 1, 1], [bayZ1, 1, 1], [420, 1, 1], [700, 1, 1], [HALF - 500, 1, 1], [HALF - 200, 0.6, 0.5], [HALF, 0.16, 0.1],
  ];
  const BODY_AFT = -HALF + 350, BODY_FORE = HALF - 500;
  // Skin between stations. `grow` lifts a belt slightly proud of the hull around it.
  function skin(rows, material, { grow = 1, hole = false, caps = "end" } = {}) {
    const position = [], uv = [];
    const at = ([z, sx, sy], [x, y]) => [x * sx * grow, MID + (y - MID) * sy * grow, z];
    const girth = [0];
    for (let j = 0; j < profile.length; j++) {
      const a = profile[j], b = profile[(j + 1) % profile.length];
      girth.push(girth[j] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const tri = (a, b, c, ua, ub, uc) => { position.push(...a, ...b, ...c); uv.push(...ua, ...ub, ...uc); };
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j < profile.length; j++) {
        if (hole && j === BAY_SEGMENT && rows[i][0] === bayZ0) continue;
        const p = profile[j], q = profile[(j + 1) % profile.length];
        const a = at(rows[i], p), b = at(rows[i], q), c = at(rows[i + 1], q), d = at(rows[i + 1], p);
        const u0 = rows[i][0] / 90, u1 = rows[i + 1][0] / 90, v0 = girth[j] / 90, v1 = girth[j + 1] / 90;
        tri(a, b, c, [u0, v0], [u0, v1], [u1, v1]);
        tri(a, c, d, [u0, v0], [u1, v1], [u1, v0]);
      }
    }
    for (const row of [rows[0], rows[rows.length - 1]]) {
      for (let j = 0; j < profile.length; j++) {
        const p = profile[j], q = profile[(j + 1) % profile.length];
        const a = at(row, p), b = at(row, q);
        if (caps === "ring") {
          // A belt closes onto the hull beneath it, not across the ship.
          const flat = ([x, y]) => [x * row[1], MID + (y - MID) * row[2], row[0]];
          const c = flat(q), d = flat(p);
          tri(a, b, c, [0, 0], [1, 0], [1, 0.1]);
          tri(a, c, d, [0, 0], [1, 0.1], [0, 0.1]);
        } else {
          tri([0, MID, row[0]], a, b, [0, 0], [a[0] / 90, a[1] / 90], [b[0] / 90, b[1] / 90]);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    put(g, material);
  }
  skin(stations, mats.hull, { hole: true });
  // Raised belts round the hull.
  for (const z of [-1000, -700, -420, -200, 420, 700, 950]) {
    skin([[z - 9, 1, 1], [z + 9, 1, 1]], mats.plate, { grow: 1.012, caps: "ring" });
  }
  // Armour plates standing proud of the flanks, clear of the bay.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 46; i++) {
      const long = between(60, 220), high = between(18, 70);
      const z = between(BODY_AFT + 130, BODY_FORE - 130), y = between(BOTTOM + 60, 215);
      if (side === bay.side && z + long / 2 > bayZ0 - 40 && z - long / 2 < bayZ1 + 40 && y - high / 2 < bayTop + 30) continue;
      box(side * (W + 1.5), y, z, 3, high, long, i % 3 ? mats.plate : mats.dark);
    }
  }
  // A dorsal spine, deck houses along the roof and a keel under the belly.
  box(0, TOP + 12, -50, 56, 24, 1700, mats.plate);
  for (let i = 0; i < 26; i++) {
    const w = between(30, 110), d = between(40, 160), h = between(6, 30);
    const x = between(48, 150) * (i % 2 ? 1 : -1), z = between(BODY_AFT + 100, BODY_FORE - 100);
    box(x, TOP + h / 2, z, w, h, d, i % 4 ? mats.plate : mats.dark);
  }
  box(0, TOP + 44, -420, 34, 40, 90, mats.dark);
  box(0, TOP + 72, -420, 14, 16, 40, mats.plate);
  for (const z of [-760, -260, 240, 700]) box(0, BOTTOM - 7, z, 150, 14, 260, mats.dark);
  // Engines: six bells sunk into the stern, glowing faintly at rest.
  for (const x of [-112, 0, 112]) {
    for (const y of [MID - 76, MID + 76]) {
      drum(x, y, -HALF - 22, 48, 60, mats.dark, { along: "z", top: 36, sides: 24 });
      const disc = new THREE.CircleGeometry(40, 24).rotateY(Math.PI).translate(x, y, -HALF - 50);
      put(disc, mats.engine, false);
    }
  }
  // The bay mouth: a lit frame in the port flank and a tunnel through the hull's thickness.
  const hold = cfg.deckHalfWidth, outer = bay.side * W, inner = bay.side * hold;
  const tunnelX = (outer + inner) / 2, tunnelLong = Math.abs(outer - inner);
  box(tunnelX, deckY - 3, bay.z, tunnelLong, 6, 2 * bay.halfWidth, mats.deck, { tile: 16 });
  box(tunnelX, bayTop + 3, bay.z, tunnelLong, 6, 2 * bay.halfWidth + 12, mats.wall);
  for (const z of [bayZ0 - 3, bayZ1 + 3]) box(tunnelX, (deckY + bayTop) / 2, z, tunnelLong, bay.height, 6, mats.wall);
  const lip = outer + bay.side * 1.2;
  box(lip, bayTop + 1.5, bay.z, 2.4, 3, 2 * bay.halfWidth + 6, mats.amber);
  box(lip, deckY - 1.5, bay.z, 2.4, 3, 2 * bay.halfWidth + 6, mats.amber);
  for (const z of [bayZ0 - 1.5, bayZ1 + 1.5]) box(lip, (deckY + bayTop) / 2, z, 2.4, bay.height + 6, 3, mats.amber);
  for (let x = Math.min(outer, inner) + 20; x < Math.max(outer, inner); x += 34) {
    box(x, bayTop - 0.3, bay.z, 3, 0.6, 2 * bay.halfWidth - 16, mats.strip, { solid: false });
    for (const z of [bayZ0 + 0.3, bayZ1 - 0.3]) box(x, deckY + 7, z, 12, 1.2, 0.6, mats.strip, { solid: false });
  }
  box(tunnelX, deckY + 0.03, bay.z, tunnelLong, 0.06, 1.6, mats.amber, { solid: false });

  // Running lights: small points along the hull, for scale.
  const lightPosition = [], lightColour = [];
  for (let i = 0; i < 620; i++) {
    const side = random() < 0.5 ? -1 : 1, z = between(BODY_AFT, BODY_FORE);
    const onRoof = random() < 0.25;
    const row = Math.floor(between(0, 6));
    lightPosition.push(onRoof ? side * between(60, 176) : side * (W + 2.5), onRoof ? TOP + 1.5 : BOTTOM + 70 + row * 34, z);
    const warm = random() < 0.7;
    lightColour.push(warm ? 1 : 0.6, warm ? 0.78 : 0.82, warm ? 0.5 : 1);
  }
  const lightGeometry = track(new THREE.BufferGeometry());
  lightGeometry.setAttribute("position", new THREE.Float32BufferAttribute(lightPosition, 3));
  lightGeometry.setAttribute("color", new THREE.Float32BufferAttribute(lightColour, 3));
  const runningLights = new THREE.Points(lightGeometry, track(new THREE.PointsMaterial({
    size: 5, vertexColors: true, sizeAttenuation: true, transparent: true, opacity: 0.9, depthWrite: false, fog: false,
    map: track(makeSoftParticleTexture(THREE, "rgba(255,255,255,1)", "rgba(255,255,255,0.5)")),
  })));
  group.add(runningLights);

  // ── 2. THE HOLD, ITS SHIPS AND THE NAVIGATOR'S TANK ───────────────────
  const interior = buildHold(THREE, { cfg, mats, box, drum, put, random, between, track, group, deckY, bayTop,
    softTexture: () => track(makeSoftParticleTexture(THREE, "rgba(255,255,255,1)", "rgba(255,255,255,0.35)")) });

  // Merge everything gathered above.
  for (const [material, geometries] of pieces) {
    const mesh = new THREE.Mesh(track(mergeGeometries(THREE, geometries, ["position", "normal", "uv"])), material);
    group.add(mesh);
  }
  const collider = new THREE.Mesh(track(mergeGeometries(THREE, solids, ["position"])));
  collider.name = "GuildHeighlinerCollider";
  collider.position.copy(group.position);
  for (const geometries of pieces.values()) geometries.forEach(g => g.dispose());

  // ── 3. FOLDSPACE (ACTIVE DURING A JUMP) ───────────────────────────────
  const warpUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
  };
  const warpMat = track(new THREE.ShaderMaterial({
    uniforms: warpUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float angle = vUv.x * 6.2831853;
        float streaks = pow(sin(angle * 24.0 + uTime * 3.0) * 0.5 + 0.5, 4.0)
                      + pow(sin(angle * 37.0 - uTime * 5.0 + vUv.y * 12.0) * 0.5 + 0.5, 5.0);
        float flow = sin(vUv.y * 28.0 - uTime * 18.0) * 0.5 + 0.5;
        vec3 amber = vec3(1.0, 0.72, 0.25);
        vec3 violet = vec3(0.55, 0.32, 1.0);
        vec3 col = mix(violet, amber, flow * 0.65 + streaks * 0.25);
        float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float alpha = clamp((0.22 + streaks * 0.55) * edge * uIntensity, 0.0, 0.95);
        gl_FragColor = vec4(col * (1.2 + streaks), alpha);
      }
    `,
  }));
  const warpGeo = track(new THREE.CylinderGeometry(W * 1.9, W * 1.9, cfg.length + 500, 40, 1, true));
  warpGeo.rotateX(Math.PI / 2);
  warpGeo.translate(0, MID, 0);
  const warpMesh = new THREE.Mesh(warpGeo, warpMat);
  warpMesh.visible = false;
  group.add(warpMesh);

  let elapsed = 0;
  function update(delta, { warpFactor = 0, nearFactor = 0 } = {}) {
    elapsed += delta;
    interior.update(elapsed, { warpFactor, nearFactor });
    warpMesh.visible = warpFactor > 0.01;
    if (warpMesh.visible) {
      warpUniforms.uTime.value = elapsed;
      warpUniforms.uIntensity.value = warpFactor;
    }
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  return { group, collider, update, dispose };
}
