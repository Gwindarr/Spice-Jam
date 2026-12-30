// Spice Jam Guild Lighter / House Frigate (orbital-capable monolithic Dune shuttle).
// Zero-dependency ES module for Three.js: createGuildLighter(THREE, options).

const PRESETS = {
  glide:  { thrust: 0.42, burn: 0.12, gear: 0, hoverBob: 0.08, pitch: -0.02 },
  jet:    { thrust: 1.0,  burn: 1.0,  gear: 0, hoverBob: 0.02, pitch: -0.07 },
  hover:  { thrust: 0.35, burn: 0.08, gear: 0, hoverBob: 0.14, pitch: 0.0   },
  landed: { thrust: 0.0,  burn: 0.0,  gear: 1, hoverBob: 0.0,  pitch: 0.0   },
};

const GEAR_BOTTOM_Y = -1.58;

function buildBeveledWedgeGeometry(THREE, sections) {
  // Loft a closed multi-station faceted hull along Z so every bevel catches hard orbital light.
  const ringLen = sections[0].ring.length;
  const positions = [];
  const indices = [];

  for (let s = 0; s < sections.length; s++) {
    const { z, ring } = sections[s];
    for (let i = 0; i < ringLen; i++) {
      positions.push(ring[i][0], ring[i][1], z);
    }
  }

  for (let s = 0; s < sections.length - 1; s++) {
    const a0 = s * ringLen;
    const b0 = (s + 1) * ringLen;
    for (let i = 0; i < ringLen; i++) {
      const ni = (i + 1) % ringLen;
      indices.push(a0 + i, b0 + i, b0 + ni);
      indices.push(a0 + i, b0 + ni, a0 + ni);
    }
  }

  // Cap stern (section 0) and prow (last section)
  const sternCenterIdx = positions.length / 3;
  let sx = 0, sy = 0;
  for (const p of sections[0].ring) { sx += p[0]; sy += p[1]; }
  positions.push(sx / ringLen, sy / ringLen, sections[0].z);
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(sternCenterIdx, i, ni); // facing aft
  }

  const last = sections.length - 1;
  const prowCenterIdx = positions.length / 3;
  let px = 0, py = 0;
  for (const p of sections[last].ring) { px += p[0]; py += p[1]; }
  positions.push(px / ringLen, py / ringLen, sections[last].z);
  const lastBase = last * ringLen;
  for (let i = 0; i < ringLen; i++) {
    const ni = (i + 1) % ringLen;
    indices.push(prowCenterIdx, lastBase + ni, lastBase + i); // facing forward
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  const nonIndexed = geo.toNonIndexed();
  geo.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

function makePlumeTexture(THREE, innerHex, outerHex) {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0.0, innerHex);
  g.addColorStop(0.35, outerHex);
  g.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createGuildLighter(THREE, options = {}) {
  const shadows = options.shadows !== false;
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  const group = new THREE.Group();
  group.name = "GuildLighter";

  const body = new THREE.Group();
  group.add(body);

  // Materials — brutalist obsidian-titanium & brushed gunmetal with warm Guild brass accents
  const hullMat = track(new THREE.MeshStandardMaterial({
    color: 0x38414e,
    roughness: 0.36,
    metalness: 0.72,
    flatShading: true,
  }));
  const darkArmorMat = track(new THREE.MeshStandardMaterial({
    color: 0x202630,
    roughness: 0.46,
    metalness: 0.68,
    flatShading: true,
  }));
  const ribMat = track(new THREE.MeshStandardMaterial({
    color: 0x566070,
    roughness: 0.32,
    metalness: 0.80,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0x9b7a46,
    roughness: 0.38,
    metalness: 0.82,
  }));
  const bridgeMat = track(new THREE.MeshStandardMaterial({
    color: 0xffc876,
    emissive: 0xff9b38,
    emissiveIntensity: 2.2,
    roughness: 0.2,
    metalness: 0.1,
  }));
  const navLightMat = track(new THREE.MeshBasicMaterial({
    color: options.exhaustColor ?? 0xffbe66,
    toneMapped: options.exhaustColor == null,
  }));
  // Avoid washing out the selected colour where both faces of the cones overlap.
  const plumeBlend = options.exhaustColor == null ? THREE.AdditiveBlending : THREE.NormalBlending;
  const thrusterGlowMat = track(new THREE.MeshBasicMaterial({
    color: options.exhaustColor ?? 0x8fd6ff,
    toneMapped: options.exhaustColor == null,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const plumeOuterMat = track(new THREE.MeshBasicMaterial({
    color: options.exhaustColor ?? 0xff9c42,
    toneMapped: options.exhaustColor == null,
    transparent: true,
    opacity: 0.55,
    blending: plumeBlend,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const plumeInnerMat = track(new THREE.MeshBasicMaterial({
    color: options.exhaustColor ?? 0xbfeaff,
    toneMapped: options.exhaustColor == null,
    transparent: true,
    opacity: 0.85,
    blending: plumeBlend,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));

  // Rigid parts a player can stand on or climb. Gear, plumes and lights are left out.
  const hullMeshes = [];
  const solid = (mesh) => { hullMeshes.push(mesh); return mesh; };

  function addMesh(geo, mat, parent = body, pos = null, rot = null) {
    track(geo);
    const m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (shadows) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    parent.add(m);
    return m;
  }

  // 1. Monolithic stealth-wedge main hull (lofted 8-vertex octagonal cross-section)
  // Ring order: clockwise looking from +Z toward -Z
  const makeOct = (wTop, wMid, wBot, yTop, yMid, yBot) => [
    [ wTop, yTop],
    [ wMid, yMid],
    [ wBot, yBot],
    [-wBot, yBot],
    [-wMid, yMid],
    [-wTop, yTop],
  ];

  const hullGeo = buildBeveledWedgeGeometry(THREE, [
    { z: -5.4, ring: makeOct(1.45, 2.15, 1.55,  0.98,  0.12, -0.78) }, // stern transom
    { z: -4.2, ring: makeOct(1.65, 2.55, 1.85,  1.22,  0.18, -0.84) }, // rear engine bay
    { z: -1.4, ring: makeOct(1.78, 2.78, 2.02,  1.34,  0.22, -0.88) }, // midship cargo hold
    { z:  2.0, ring: makeOct(1.52, 2.45, 1.75,  1.20,  0.16, -0.82) }, // forward superstructure
    { z:  4.4, ring: makeOct(1.02, 1.65, 1.15,  0.72,  0.04, -0.62) }, // beveled prow
    { z:  5.8, ring: makeOct(0.45, 0.72, 0.50,  0.24, -0.08, -0.36) }, // blunt monolithic nose
  ]);
  solid(addMesh(hullGeo, hullMat));

  // 2. Sculpted armored side sponsons / thruster chines
  for (const side of [-1, 1]) {
    const sponsonGeo = new THREE.BoxGeometry(0.85, 0.78, 7.4);
    solid(addMesh(sponsonGeo, darkArmorMat, body, [side * 2.38, -0.18, -0.9], [0, side * 0.04, side * -0.16]));

    // Upper angled chine armor strip
    const chineGeo = new THREE.BoxGeometry(0.55, 0.28, 6.2);
    solid(addMesh(chineGeo, ribMat, body, [side * 2.15, 0.52, -0.8], [0, side * 0.03, side * -0.32]));

    // Brass Guild insignia rail along each flank
    const railGeo = new THREE.BoxGeometry(0.08, 0.14, 5.0);
    addMesh(railGeo, brassMat, body, [side * 2.82, -0.06, -0.9], [0, side * 0.04, 0]);

    // Wing-chine amber navigation beacon
    const navGeo = new THREE.BoxGeometry(0.14, 0.12, 0.36);
    const nav = new THREE.Mesh(navGeo, navLightMat);
    track(navGeo);
    nav.position.set(side * 2.86, 0.06, 2.3);
    body.add(nav);
  }

  // 3. Recessed dorsal spine ribs & command deck ridge
  const spineGeo = new THREE.BoxGeometry(1.5, 0.64, 6.6);
  solid(addMesh(spineGeo, darkArmorMat, body, [0, 1.17, -0.9]));

  for (let i = 0; i < 6; i++) {
    const zPos = -4.1 + i * 1.18;
    const ribWidth = 2.6 - Math.abs(i - 2.5) * 0.18;
    const ribGeo = new THREE.BoxGeometry(ribWidth, 0.62, 0.32);
    solid(addMesh(ribGeo, ribMat, body, [0, 1.24, zPos]));
  }

  // Forward armored bridge brow + illuminated warm-amber viewport slit
  const browGeo = new THREE.BoxGeometry(2.3, 0.42, 1.6);
  solid(addMesh(browGeo, darkArmorMat, body, [0, 1.05, 2.85], [0.16, 0, 0]));

  const slitGeo = new THREE.BoxGeometry(1.92, 0.18, 0.22);
  const slit = new THREE.Mesh(slitGeo, bridgeMat);
  track(slitGeo);
  slit.position.set(0, 0.88, 3.68);
  slit.rotation.x = 0.22;
  body.add(slit);

  // Brass bridge frame
  const frameGeo = new THREE.BoxGeometry(2.08, 0.06, 0.24);
  addMesh(frameGeo, brassMat, body, [0, 0.77, 3.70], [0.22, 0, 0]);

  // 4. Twin rear orbital impulse thruster bells + plumes
  const rearPlumes = [];
  for (const side of [-1, 1]) {
    const bellGeo = new THREE.CylinderGeometry(0.56, 0.76, 1.05, 10);
    solid(addMesh(bellGeo, darkArmorMat, body, [side * 0.92, 0.02, -5.55], [Math.PI / 2, 0, 0]));

    const collarGeo = new THREE.TorusGeometry(0.68, 0.08, 8, 12);
    addMesh(collarGeo, brassMat, body, [side * 0.92, 0.02, -5.95]);

    const coreGlowGeo = new THREE.CircleGeometry(0.56, 10);
    const coreGlow = new THREE.Mesh(coreGlowGeo, thrusterGlowMat);
    track(coreGlowGeo);
    coreGlow.position.set(side * 0.92, 0.02, -5.98);
    coreGlow.rotation.y = Math.PI;
    body.add(coreGlow);

    const plumeGroup = new THREE.Group();
    plumeGroup.position.set(side * 0.92, 0.02, -6.05);
    body.add(plumeGroup);

    const outerConeGeo = new THREE.ConeGeometry(0.68, 4.6, 10, 1, true);
    outerConeGeo.translate(0, 2.3, 0); // widest at the nozzle, tapering aft
    outerConeGeo.rotateX(-Math.PI / 2);
    const outerCone = new THREE.Mesh(outerConeGeo, plumeOuterMat);
    track(outerConeGeo);
    plumeGroup.add(outerCone);

    const innerConeGeo = new THREE.ConeGeometry(0.36, 2.9, 8, 1, true);
    innerConeGeo.translate(0, 1.45, 0);
    innerConeGeo.rotateX(-Math.PI / 2);
    const innerCone = new THREE.Mesh(innerConeGeo, plumeInnerMat);
    track(innerConeGeo);
    plumeGroup.add(innerCone);

    rearPlumes.push({ group: plumeGroup, core: coreGlow });
  }

  // 5. Four heavy ventral suspensor / VTOL thruster bells + downward plumes
  const ventralPlumes = [];
  const ventralPositions = [
    [-1.75, -0.84,  2.1],
    [ 1.75, -0.84,  2.1],
    [-1.95, -0.88, -2.5],
    [ 1.95, -0.88, -2.5],
  ];
  for (const [vx, vy, vz] of ventralPositions) {
    const vBellGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.42, 8);
    addMesh(vBellGeo, ribMat, body, [vx, vy, vz]);

    const vPlumeGeo = new THREE.ConeGeometry(0.48, 2.2, 8, 1, true);
    vPlumeGeo.rotateX(Math.PI);
    vPlumeGeo.translate(0, -1.1, 0);
    const vPlume = new THREE.Mesh(vPlumeGeo, plumeOuterMat);
    track(vPlumeGeo);
    vPlume.position.set(vx, vy - 0.18, vz);
    body.add(vPlume);
    ventralPlumes.push(vPlume);
  }

  // Glow sprite for rear orbital burn bloom
  const glowTex = track(makePlumeTexture(THREE, "rgba(210,242,255,1)", "rgba(255,154,64,0.55)"));
  const burnSpriteMat = track(new THREE.SpriteMaterial({
    map: glowTex,
    color: options.exhaustColor ?? 0xffffff,
    toneMapped: options.exhaustColor == null,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const burnSprite = new THREE.Sprite(burnSpriteMat);
  burnSprite.position.set(0, 0.02, -6.5);
  burnSprite.scale.set(5.5, 5.5, 1);
  body.add(burnSprite);

  // 6. Four heavy retractable landing struts (footpads touch GEAR_BOTTOM_Y = -1.58 when deployed)
  const struts = [];
  const strutCoords = [
    [-1.92,  2.55],
    [ 1.92,  2.55],
    [-2.08, -2.95],
    [ 2.08, -2.95],
  ];
  for (const [sx, sz] of strutCoords) {
    const strutGroup = new THREE.Group();
    strutGroup.position.set(sx, -0.78, sz);
    body.add(strutGroup);

    const legGeo = new THREE.BoxGeometry(0.28, 0.78, 0.32);
    addMesh(legGeo, ribMat, strutGroup, [0, -0.34, 0], [0, 0, Math.sign(sx) * -0.14]);

    const pistonGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.72, 6);
    addMesh(pistonGeo, brassMat, strutGroup, [Math.sign(sx) * -0.12, -0.34, 0]);

    const padGeo = new THREE.BoxGeometry(0.76, 0.14, 0.92);
    addMesh(padGeo, darkArmorMat, strutGroup, [Math.sign(sx) * 0.08, GEAR_BOTTOM_Y + 0.78 + 0.07, 0]);

    struts.push(strutGroup);
  }

  // 7. Atmospheric re-entry heat-shield glow shell around the prow
  const reentryMat = track(new THREE.MeshBasicMaterial({
    color: 0xff7b28,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const reentryGeo = track(new THREE.SphereGeometry(2.6, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45));
  const reentryShell = new THREE.Mesh(reentryGeo, reentryMat);
  reentryShell.rotation.x = Math.PI * 0.5;
  reentryShell.position.set(0, -0.1, 3.85);
  reentryShell.scale.set(1.15, 0.85, 0.65);
  reentryShell.visible = false;
  body.add(reentryShell);

  const rig = {
    mode: options.mode || "landed",
    time: 0,
    thrust: 0,
    burn: 0,
    lift: 0,
    gear: 1,
    reentry: 0,
  };

  function update(delta = 0, state = {}) {
    rig.time += delta;
    const mode = state.mode || rig.mode;
    rig.mode = mode;
    const preset = PRESETS[mode] || PRESETS.hover;
    const damp = delta > 0 ? 1 - Math.exp(-6.5 * delta) : 1;

    // The main engines burn only while the pilot is pushing forward, and the belly jets only
    // while climbing or close to a landing surface. Suspensors hold the ship up otherwise.
    const targetThrust = mode === "landed" ? 0 : state.power ?? (mode === "hover" ? 0 : preset.thrust);
    const targetBurn = targetThrust > 0.9 ? 1 : targetThrust > 0 ? preset.burn : 0;
    const settling = mode === "hover" && (state.altitude ?? Infinity) < 6;
    const targetLift = mode === "landed" ? 0 : state.climb > 0 ? 1 : settling ? 0.5 : 0;
    rig.lift += (targetLift - rig.lift) * damp;
    rig.thrust += (targetThrust - rig.thrust) * damp;
    rig.burn += (targetBurn - rig.burn) * damp;
    rig.gear += (preset.gear - rig.gear) * (delta > 0 ? 1 - Math.exp(-5.0 * delta) : 1);
    const targetReentry = state.reentry || 0;
    rig.reentry += (targetReentry - rig.reentry) * damp;

    // Subtle suspensor hum bob when hovering/flying
    body.position.y = Math.sin(rig.time * 2.6) * preset.hoverBob;
    body.rotation.z = -(state.bank || 0);
    body.rotation.x = -(state.pitch || 0) - preset.pitch; // pitch is nose-up, like the other craft

    // Retractable hydraulic landing struts
    for (const strut of struts) {
      strut.position.y = -0.78 + (1 - rig.gear) * 0.68;
      strut.scale.y = 0.25 + rig.gear * 0.75;
      strut.visible = rig.gear > 0.04;
    }

    // Rear orbital impulse plumes
    const flicker = 0.88 + Math.sin(rig.time * 47.0) * 0.08 + Math.cos(rig.time * 73.0) * 0.05;
    const rearPower = rig.thrust * flicker;
    for (const rp of rearPlumes) {
      rp.group.visible = rearPower > 0.03;
      rp.core.visible = rearPower > 0.03;
      const len = 0.35 + rig.burn * 1.45 + rig.thrust * 0.45;
      rp.group.scale.set(0.75 + rig.burn * 0.4, 0.75 + rig.burn * 0.4, len * flicker);
    }
    burnSprite.visible = rearPower > 0.05;
    burnSpriteMat.opacity = Math.min(0.9, (rig.burn * 0.7 + rig.thrust * 0.25) * flicker);
    const spriteSize = 3.2 + rig.burn * 4.5;
    burnSprite.scale.set(spriteSize, spriteSize, 1);

    // Belly jets
    const ventralPower = rig.lift * flicker;
    for (const vp of ventralPlumes) {
      vp.visible = ventralPower > 0.05;
      vp.scale.set(0.7 + ventralPower * 0.35, 0.4 + ventralPower * 0.85, 0.7 + ventralPower * 0.35);
    }

    // Atmospheric re-entry glow
    reentryShell.visible = rig.reentry > 0.02;
    if (reentryShell.visible) {
      reentryMat.opacity = rig.reentry * (0.45 + Math.sin(rig.time * 38) * 0.12);
    }
  }

  function getStats() {
    let triangles = 0;
    let drawCalls = 0;
    group.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      drawCalls++;
      const g = o.geometry;
      triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    return { mode: rig.mode, thrust: rig.thrust, burn: rig.burn, triangles, drawCalls };
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  update(0, { mode: options.mode || "landed" });
  return { group, body, update, getStats, dispose, hullMeshes };
}
