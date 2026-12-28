// Spice Jam Colossal Spacing Guild Heighliner & Navigator Sanctum.
// Zero-dependency ES module for Three.js: createHeighliner(THREE, config).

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
  tex.repeat.set(3, 12);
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
  tex.repeat.set(6, 10);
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

export function createHeighliner(THREE, cfg) {
  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  const group = new THREE.Group();
  group.name = "GuildHeighliner";
  group.position.set(cfg.x, cfg.y, cfg.z);

  const L = cfg.length;             // 440
  const R_OUT = cfg.outerRadius;    // 68
  const R_IN = cfg.innerRadius;     // 54
  const deckY = cfg.deckY - cfg.y;  // -34
  const sanctumY = cfg.sanctumY - cfg.y; // -30

  const hullTex = track(makeHullTexture(THREE));
  const deckTex = track(makeDeckTexture(THREE));

  const outerHullMat = track(new THREE.MeshStandardMaterial({
    map: hullTex,
    color: 0x525c6e,
    roughness: 0.44,
    metalness: 0.72,
  }));
  const darkMetalMat = track(new THREE.MeshStandardMaterial({
    color: 0x1b2029,
    roughness: 0.52,
    metalness: 0.76,
  }));
  const innerWallMat = track(new THREE.MeshStandardMaterial({
    map: hullTex,
    color: 0x2a313d,
    roughness: 0.62,
    metalness: 0.65,
    side: THREE.BackSide,
  }));
  const ribMat = track(new THREE.MeshStandardMaterial({
    color: 0x626e82,
    roughness: 0.34,
    metalness: 0.78,
  }));
  const brassMat = track(new THREE.MeshStandardMaterial({
    color: 0xa48046,
    roughness: 0.34,
    metalness: 0.85,
  }));
  const deckMat = track(new THREE.MeshStandardMaterial({
    map: deckTex,
    color: 0x9aa3b2,
    roughness: 0.55,
    metalness: 0.58,
  }));
  const sanctumFloorMat = track(new THREE.MeshStandardMaterial({
    color: 0x201c19,
    roughness: 0.36,
    metalness: 0.68,
  }));
  const amberGlowMat = track(new THREE.MeshBasicMaterial({
    color: 0xffb85c,
  }));
  const warmStripMat = track(new THREE.MeshBasicMaterial({
    color: 0xffcc7a,
    transparent: true,
    opacity: 0.9,
  }));
  const coolBeaconMat = track(new THREE.MeshBasicMaterial({
    color: 0x8cc8ff,
  }));

  function add(geo, mat, parent = group, pos = null, rot = null) {
    track(geo);
    const m = new THREE.Mesh(geo, mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(m);
    return m;
  }

  // ── 1. EXTERIOR COLOSSAL HOLLOW CYLINDER ─────────────────────────────
  const outerCylGeo = new THREE.CylinderGeometry(R_OUT, R_OUT, L, 36, 1, true);
  outerCylGeo.rotateX(Math.PI / 2);
  add(outerCylGeo, outerHullMat);

  // Inner vaulted cavern wall
  const innerCylGeo = new THREE.CylinderGeometry(R_IN, R_IN, L, 36, 1, true);
  innerCylGeo.rotateX(Math.PI / 2);
  add(innerCylGeo, innerWallMat);

  // Concentric brutalist exterior armor rings & interior structural arches
  const ringCount = 11;
  const outerRingGeo = track(new THREE.TorusGeometry(R_OUT + 1.4, 2.4, 8, 36));
  const innerArchGeo = track(new THREE.TorusGeometry(R_IN - 0.8, 1.5, 8, 32));
  const innerLightGeo = track(new THREE.TorusGeometry(R_IN - 2.3, 0.28, 6, 32));

  for (let i = 0; i < ringCount; i++) {
    const z = -L * 0.46 + (i / (ringCount - 1)) * (L * 0.92);
    const oRing = new THREE.Mesh(outerRingGeo, i % 2 === 0 ? ribMat : darkMetalMat);
    oRing.position.set(0, 0, z);
    group.add(oRing);

    const iArch = new THREE.Mesh(innerArchGeo, ribMat);
    iArch.position.set(0, 0, z);
    group.add(iArch);

    if (i % 2 === 0) {
      const strip = new THREE.Mesh(innerLightGeo, warmStripMat);
      strip.position.set(0, 0, z);
      group.add(strip);
    }
  }

  // 8 longitudinal brutalist spine girders running the full length
  const girderGeo = track(new THREE.BoxGeometry(5.5, 4.5, L + 6));
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const g = new THREE.Mesh(girderGeo, darkMetalMat);
    g.position.set(Math.cos(angle) * (R_OUT + 1.2), Math.sin(angle) * (R_OUT + 1.2), 0);
    g.rotation.z = angle;
    group.add(g);
  }

  // Monumental chamfered end-collars framing the open front (+Z) & rear (-Z) mouths
  const collarShape = new THREE.Shape();
  collarShape.absarc(0, 0, R_OUT + 2.5, 0, Math.PI * 2, false);
  const collarHole = new THREE.Path();
  collarHole.absarc(0, 0, R_IN - 0.5, 0, Math.PI * 2, true);
  collarShape.holes.push(collarHole);
  const collarGeo = track(new THREE.ExtrudeGeometry(collarShape, {
    depth: 10,
    bevelEnabled: true,
    bevelThickness: 2.2,
    bevelSize: 2.2,
    bevelSegments: 2,
    curveSegments: 36,
  }));

  for (const end of [-1, 1]) {
    const collar = new THREE.Mesh(collarGeo, ribMat);
    collar.position.set(0, 0, end > 0 ? L * 0.5 - 10 : -L * 0.5);
    group.add(collar);

    // Glowing amber docking guide ring around each cavernous bay mouth
    const guideRingGeo = new THREE.TorusGeometry(R_IN + 2.2, 0.75, 8, 36);
    add(guideRingGeo, amberGlowMat, group, [0, 0, end * (L * 0.5 + 1.8)]);

    // 12 exterior perimeter navigation beacons
    const beaconGeo = track(new THREE.BoxGeometry(2.2, 2.2, 4.5));
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const b = new THREE.Mesh(beaconGeo, k % 3 === 0 ? coolBeaconMat : amberGlowMat);
      b.position.set(Math.cos(a) * (R_OUT + 3.2), Math.sin(a) * (R_OUT + 3.2), end * (L * 0.5 - 4));
      group.add(b);
    }
  }

  // Twin illuminated docking approach guide rails at the +Z mouth
  for (const side of [-1, 1]) {
    const railGeo = new THREE.BoxGeometry(1.2, 0.5, 58);
    add(railGeo, amberGlowMat, group, [side * 24, deckY + 0.5, L * 0.5 - 6]);
  }

  // ── 2. MAGNETIC LANDING DECK & INTERIOR HOLD ─────────────────────────
  const deckLength = cfg.deckHalfLength * 2;
  const deckWidth = cfg.deckHalfWidth * 2;
  const deckGeo = new THREE.BoxGeometry(deckWidth, 3.0, deckLength);
  add(deckGeo, deckMat, group, [0, deckY - 1.5, 0]);

  // Centerline illuminated docking guide strip leading toward the Sanctum
  const centerStripGeo = new THREE.BoxGeometry(1.1, 0.14, deckLength - 70);
  add(centerStripGeo, amberGlowMat, group, [0, deckY + 0.08, 32]);

  // Illuminated landing pad brackets on the deck
  for (const padZ of [75, -15]) {
    const padRingGeo = new THREE.RingGeometry(16.5, 18.0, 32);
    padRingGeo.rotateX(-Math.PI / 2);
    add(padRingGeo, warmStripMat, group, [0, deckY + 0.12, padZ]);
  }

  // Perimeter deck safety curbs & side catwalks
  for (const side of [-1, 1]) {
    const curbGeo = new THREE.BoxGeometry(2.2, 1.4, deckLength);
    add(curbGeo, darkMetalMat, group, [side * (cfg.deckHalfWidth - 1.1), deckY + 0.7, 0]);

    const sideStripGeo = new THREE.BoxGeometry(0.45, 0.3, deckLength - 16);
    add(sideStripGeo, amberGlowMat, group, [side * (cfg.deckHalfWidth - 2.4), deckY + 0.9, 0]);
  }

  // ── 3. THREE ANCHORED NPC HOUSE FRIGATES IN SIDE BAYS FOR SCALE ──────
  function addHouseFrigate(x, y, z, yaw, scale, accentHex) {
    const fg = new THREE.Group();
    fg.position.set(x, y, z);
    fg.rotation.y = yaw;
    fg.scale.setScalar(scale);

    const fHullMat = track(new THREE.MeshStandardMaterial({
      color: accentHex,
      roughness: 0.44,
      metalness: 0.74,
      flatShading: true,
    }));
    const bodyGeo = new THREE.BoxGeometry(9.5, 5.2, 26);
    add(bodyGeo, fHullMat, fg, [0, 3.2, 0]);

    const prowGeo = new THREE.ConeGeometry(6.8, 12, 4);
    prowGeo.rotateY(Math.PI / 4);
    prowGeo.rotateX(Math.PI / 2);
    add(prowGeo, fHullMat, fg, [0, 3.0, 18]);

    const bridgeGeo = new THREE.BoxGeometry(5.6, 2.2, 6.0);
    add(bridgeGeo, darkMetalMat, fg, [0, 6.6, 3.5]);

    const winGeo = new THREE.BoxGeometry(4.8, 0.55, 0.5);
    add(winGeo, amberGlowMat, fg, [0, 6.6, 6.6]);

    // Docking cradle struts
    for (const sz of [-8, 8]) {
      const strutGeo = new THREE.BoxGeometry(10.5, 1.4, 2.2);
      add(strutGeo, ribMat, fg, [0, 0.7, sz]);
    }
    group.add(fg);
  }

  addHouseFrigate(-29, deckY,  105,  0.10, 1.05, 0x3a453e); // House Atreides frigate
  addHouseFrigate( 30, deckY,   35, -0.10, 1.05, 0x343a48); // House Harkonnen frigate
  addHouseFrigate(-29, deckY,  -45,  0.06, 0.95, 0x483f35); // Spacing Guild tender

  // ── 4. NAVIGATOR SANCTUM & CEREMONIAL RAMP (FORWARD END) ─────────────
  const sanctumMinLocalZ = cfg.sanctumMinZ - cfg.z; // -192
  const sanctumMaxLocalZ = cfg.sanctumMaxZ - cfg.z; // -125
  const rampMaxLocalZ = cfg.rampMaxZ - cfg.z;       // -105
  const sanctumLen = sanctumMaxLocalZ - sanctumMinLocalZ; // 67
  const sanctumW = cfg.sanctumHalfWidth * 2;              // 40

  // Raised sanctum dais
  const daisGeo = new THREE.BoxGeometry(sanctumW, 4.0, sanctumLen);
  add(daisGeo, sanctumFloorMat, group, [0, sanctumY - 2.0, (sanctumMinLocalZ + sanctumMaxLocalZ) * 0.5]);

  // Ceremonial ramp connecting deckY (-34) at z=-105 to sanctumY (-30) at z=-125
  const rampLen = rampMaxLocalZ - sanctumMaxLocalZ; // 20
  const rampRise = sanctumY - deckY;                // 4
  const rampHyp = Math.hypot(rampLen, rampRise);
  const rampAngle = Math.atan2(rampRise, rampLen);
  const rampGeo = new THREE.BoxGeometry(16, 1.2, rampHyp);
  add(rampGeo, sanctumFloorMat, group, [0, (deckY + sanctumY) * 0.5 - 0.55, (rampMaxLocalZ + sanctumMaxLocalZ) * 0.5], [rampAngle, 0, 0]);

  // Amber strip lights framing the ceremonial ramp
  for (const side of [-1, 1]) {
    const rStripGeo = new THREE.BoxGeometry(0.4, 0.25, rampHyp);
    add(rStripGeo, amberGlowMat, group, [side * 7.8, (deckY + sanctumY) * 0.5 + 0.15, (rampMaxLocalZ + sanctumMaxLocalZ) * 0.5], [rampAngle, 0, 0]);
  }

  // Six monumental Guild pillars flanking the Sanctum
  for (const side of [-1, 1]) {
    for (const pz of [-132, -155, -178]) {
      const pGeo = new THREE.BoxGeometry(2.6, 26, 3.2);
      add(pGeo, darkMetalMat, group, [side * 16.5, sanctumY + 13, pz], [0, 0, side * 0.08]);

      const trimGeo = new THREE.BoxGeometry(0.5, 22, 0.5);
      add(trimGeo, brassMat, group, [side * 15.1, sanctumY + 12, pz]);

      const sconceGeo = new THREE.BoxGeometry(0.8, 3.4, 0.8);
      add(sconceGeo, amberGlowMat, group, [side * 15.0, sanctumY + 6.5, pz]);
    }
  }

  // ── 5. MELANGE SPICE-GAS CONTAINMENT TANK & GUILD NAVIGATOR ──────────
  const navLocalZ = cfg.navigatorPos.z - cfg.z; // -166
  const tankGroup = new THREE.Group();
  tankGroup.position.set(0, sanctumY, navLocalZ);
  group.add(tankGroup);

  // Heavy obsidian-and-gold pedestal base & crown manifold
  add(new THREE.CylinderGeometry(11.2, 12.6, 2.0, 24), darkMetalMat, tankGroup, [0, 1.0, 0]);
  add(new THREE.CylinderGeometry(9.6, 10.6, 1.4, 24), brassMat, tankGroup, [0, 2.5, 0]);
  add(new THREE.CylinderGeometry(9.8, 9.2, 2.4, 24), darkMetalMat, tankGroup, [0, 24.4, 0]);
  add(new THREE.TorusGeometry(9.4, 0.65, 8, 28), brassMat, tankGroup, [0, 23.2, 0], [Math.PI / 2, 0, 0]);
  add(new THREE.TorusGeometry(9.4, 0.55, 8, 28), amberGlowMat, tankGroup, [0, 3.25, 0], [Math.PI / 2, 0, 0]);

  // 4 structural brass-and-obsidian tank cage ribs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const colGeo = new THREE.BoxGeometry(0.95, 21.5, 1.1);
    add(colGeo, ribMat, tankGroup, [Math.cos(a) * 9.05, 13.4, Math.sin(a) * 9.05], [0, -a, 0]);
  }

  // Armored glass cylinder
  const glassMat = track(new THREE.MeshStandardMaterial({
    color: 0xffb357,
    emissive: 0x7c3305,
    emissiveIntensity: 0.45,
    roughness: 0.14,
    metalness: 0.1,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  }));
  const glassGeo = track(new THREE.CylinderGeometry(8.5, 8.5, 20.2, 28, 1, true));
  const glassMesh = new THREE.Mesh(glassGeo, glassMat);
  glassMesh.position.set(0, 13.3, 0);
  tankGroup.add(glassMesh);

  // Swirling glowing amber-orange melange spice-gas volumetric shader cylinder
  const spiceGasUniforms = {
    uTime: { value: 0 },
    uWarp: { value: 0 },
  };
  const spiceGasMat = track(new THREE.ShaderMaterial({
    uniforms: spiceGasUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWarp;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float t = uTime * (0.45 + uWarp * 2.5);
        float swirl1 = sin(vUv.x * 18.85 + t * 1.4 + sin(vUv.y * 7.0 - t)) * 0.5 + 0.5;
        float swirl2 = cos(vUv.x * 12.56 - t * 1.1 + vUv.y * 11.0 + t * 0.8) * 0.5 + 0.5;
        float cloud = mix(swirl1, swirl2, 0.5);
        float edgeFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
        float fresnel = pow(1.0 - abs(dot(vNormal, vViewDir)), 1.5);
        vec3 deepAmber = vec3(0.95, 0.36, 0.04);
        vec3 brightGold = vec3(1.0, 0.78, 0.28);
        vec3 warpViolet = vec3(0.75, 0.45, 1.0);
        vec3 col = mix(deepAmber, brightGold, cloud * 0.75 + fresnel * 0.35);
        col = mix(col, warpViolet, uWarp * 0.45);
        float alpha = (0.11 + cloud * 0.14 + fresnel * 0.28) * edgeFade;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  }));
  const spiceGasGeo = track(new THREE.CylinderGeometry(7.9, 7.9, 19.6, 28, 12, true));
  const spiceGasMesh = new THREE.Mesh(spiceGasGeo, spiceGasMat);
  spiceGasMesh.position.set(0, 13.3, 0);
  tankGroup.add(spiceGasMesh);

  // Inner core warm glow sphere
  const coreMistGeo = track(new THREE.CylinderGeometry(5.6, 5.6, 17.8, 20, 1, true));
  const coreMistMat = track(new THREE.MeshBasicMaterial({
    color: 0xff8c24,
    transparent: true,
    opacity: 0.08,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  const coreMist = new THREE.Mesh(coreMistGeo, coreMistMat);
  coreMist.position.set(0, 13.3, 0);
  tankGroup.add(coreMist);

  // Swirling melange particles inside the tank
  const pCount = 90;
  const pPos = new Float32Array(pCount * 3);
  const pSeed = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const rad = 1.6 + Math.random() * 5.8;
    const h = 4.0 + Math.random() * 18.2;
    pPos[i * 3] = Math.cos(angle) * rad;
    pPos[i * 3 + 1] = h;
    pPos[i * 3 + 2] = Math.sin(angle) * rad;
    pSeed[i * 3] = angle;
    pSeed[i * 3 + 1] = rad;
    pSeed[i * 3 + 2] = 0.25 + Math.random() * 0.65;
  }
  const pGeo = track(new THREE.BufferGeometry());
  pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  const pTex = track(makeSoftParticleTexture(THREE, "rgba(255,235,170,1)", "rgba(255,140,30,0.55)"));
  const pMat = track(new THREE.PointsMaterial({
    map: pTex,
    size: 2.2,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const spiceParticles = new THREE.Points(pGeo, pMat);
  tankGroup.add(spiceParticles);

  // ── 6. GUILD NAVIGATOR SILHOUETTE SUSPENDED INSIDE THE TANK ──────────
  const navigatorGroup = new THREE.Group();
  navigatorGroup.position.set(0, 12.8, 0);
  tankGroup.add(navigatorGroup);

  const navSkinMat = track(new THREE.MeshStandardMaterial({
    color: 0x331d10,
    emissive: 0x1a0b03,
    emissiveIntensity: 0.42,
    roughness: 0.42,
    metalness: 0.15,
  }));
  const navFinMat = track(new THREE.MeshStandardMaterial({
    color: 0x4f2c14,
    emissive: 0x261004,
    emissiveIntensity: 0.38,
    roughness: 0.35,
    metalness: 0.1,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  }));
  const navEyeMat = track(new THREE.MeshBasicMaterial({
    color: 0xaaf4ff,
  }));

  // Vaulted elongated cranium
  const headGeo = new THREE.SphereGeometry(2.05, 16, 14);
  headGeo.scale(0.88, 1.38, 1.25);
  add(headGeo, navSkinMat, navigatorGroup, [0, 3.1, 0.35], [-0.15, 0, 0]);

  // Sculpted brow ridge & mutated lower jaw / respiratory cleft
  const browGeo = new THREE.SphereGeometry(1.4, 12, 10);
  browGeo.scale(1.05, 0.55, 0.95);
  add(browGeo, navSkinMat, navigatorGroup, [0, 2.55, 1.55]);

  // Glowing pale-blue spice-saturated eyes
  for (const side of [-1, 1]) {
    const eyeGeo = new THREE.SphereGeometry(0.24, 10, 8);
    add(eyeGeo, navEyeMat, navigatorGroup, [side * 0.62, 2.45, 2.42]);
  }

  // Sinuous elongated aquatic-humanoid torso & rib mantle
  const torsoGeo = new THREE.CylinderGeometry(1.35, 0.85, 5.2, 14);
  add(torsoGeo, navSkinMat, navigatorGroup, [0, -0.5, -0.1], [0.12, 0, 0]);

  // Undulating lower tail / vestigial aquatic fluke
  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, -3.0, -0.3);
  navigatorGroup.add(tailGroup);
  const tailGeo = new THREE.ConeGeometry(0.95, 4.4, 10);
  tailGeo.rotateX(Math.PI);
  add(tailGeo, navSkinMat, tailGroup, [0, -2.0, -0.2], [0.18, 0, 0]);

  // Translucent undulating dorsal & side mantle fins
  const navFins = [];
  for (const side of [-1, 1]) {
    const finGeo = new THREE.PlaneGeometry(3.2, 6.4, 2, 4);
    const fin = new THREE.Mesh(finGeo, navFinMat);
    track(finGeo);
    fin.position.set(side * 1.9, -0.6, -0.6);
    fin.rotation.y = side * 0.65;
    navigatorGroup.add(fin);
    navFins.push({ mesh: fin, side });

    // Slender webbed vestigial arms reaching gently forward
    const armGeo = new THREE.CylinderGeometry(0.24, 0.16, 3.2, 8);
    add(armGeo, navSkinMat, navigatorGroup, [side * 1.45, 0.2, 1.05], [0.75, 0, side * -0.45]);
  }

  // ── 7. INTERIOR LIGHTING (ENABLED WHEN NEAR / INSIDE HEIGHLINER) ─────
  const interiorLights = [];
  const lightSpecs = [
    [0,  18,  140, 0xffc682, 4800, 260],
    [0,  18,   30, 0xffb868, 4800, 260],
    [0,  18,  -70, 0xffb868, 4800, 260],
    [0,  -8, -135, 0xffaa44, 3400, 160],
    [0, -14, -166, 0xff9426, 3600, 140], // Navigator tank amber radiance
  ];
  for (const [lx, ly, lz, color, intensity, distance] of lightSpecs) {
    const pt = new THREE.PointLight(color, intensity, distance, 1.65);
    pt.position.set(lx, ly, lz);
    pt.visible = false;
    group.add(pt);
    interiorLights.push({ light: pt, baseIntensity: intensity });
  }

  // ── 8. FOLDSPACE WARP TUNNEL (ACTIVE DURING JUMP) ────────────────────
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
  const warpGeo = track(new THREE.CylinderGeometry(R_OUT + 18, R_OUT + 18, L + 340, 32, 1, true));
  warpGeo.rotateX(Math.PI / 2);
  const warpMesh = new THREE.Mesh(warpGeo, warpMat);
  warpMesh.visible = false;
  group.add(warpMesh);

  let elapsed = 0;

  function update(delta, { cameraPos, warpFactor = 0, nearFactor = 0 } = {}) {
    elapsed += delta;

    // Enable interior lighting smoothly when approaching or inside the Heighliner
    const lightsOn = nearFactor > 0.02;
    for (let i = 0; i < interiorLights.length; i++) {
      const entry = interiorLights[i];
      entry.light.visible = lightsOn;
      if (lightsOn) {
        const pulse = i === interiorLights.length - 1
          ? 1.0 + Math.sin(elapsed * 2.4) * 0.14 + warpFactor * 0.8
          : 1.0;
        entry.light.intensity = entry.baseIntensity * nearFactor * pulse;
      }
    }

    // Animate Navigator & swirling melange spice gas
    spiceGasUniforms.uTime.value = elapsed;
    spiceGasUniforms.uWarp.value = warpFactor;

    navigatorGroup.position.y = 12.8 + Math.sin(elapsed * 0.95) * 0.85;
    navigatorGroup.rotation.y = Math.sin(elapsed * 0.42) * 0.22;
    tailGroup.rotation.x = Math.sin(elapsed * 1.45) * 0.18;
    for (const f of navFins) {
      f.mesh.rotation.y = f.side * (0.62 + Math.sin(elapsed * 1.8 + f.side) * 0.24);
    }

    if (lightsOn) {
      const attr = pGeo.attributes.position;
      const speed = 1 + warpFactor * 4.5;
      for (let i = 0; i < pCount; i++) {
        const ang = pSeed[i * 3] + elapsed * pSeed[i * 3 + 2] * 0.55 * speed;
        const rad = pSeed[i * 3 + 1];
        let y = attr.getY(i) + delta * pSeed[i * 3 + 2] * 1.1 * speed;
        if (y > 22.4) y = 4.0;
        attr.setXYZ(i, Math.cos(ang) * rad, y, Math.sin(ang) * rad);
      }
      attr.needsUpdate = true;
    }

    // Foldspace warp tunnel
    warpMesh.visible = warpFactor > 0.01;
    if (warpMesh.visible) {
      warpUniforms.uTime.value = elapsed;
      warpUniforms.uIntensity.value = warpFactor;
    }
  }

  function dispose() {
    disposables.forEach((d) => d.dispose());
  }

  return { group, update, dispose };
}
