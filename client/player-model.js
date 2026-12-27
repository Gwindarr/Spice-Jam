// Player figure and hand weapons for Spice Jam: the Fremen stillsuit, dynamic desert
// cloak & shemagh scarf, survival pack, crysknife, dart pistol and lasgun models, plus
// the walk, breathing, cloth sway and climb animations. Rendering only.
import * as THREE from "three";

const _clothWindLocal = new THREE.Vector2();
const _clothColor = new THREE.Color();
const _clothDesertTint = new THREE.Color(0x9a7d58);

// Build a draped cloth sheet whose top edge (v=0) is anchored to the shoulders and whose
// body hangs down along -Y and flares gently toward -Z (back of the character).
function createCloakMesh(material, castShadow, receiveShadow) {
  const segX = 10;
  const segY = 12;
  const geo = new THREE.BufferGeometry();
  const cols = segX + 1;
  const rows = segY + 1;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = [];

  for (let iy = 0; iy < rows; iy += 1) {
    const v = iy / segY; // 0 = shoulder collar, 1 = bottom hem
    // Width tapers from shoulders (0.82 half-width) down to a sweeping hem (1.18 half-width)
    const halfWidth = 0.78 + (v * 0.42) + (Math.sin(v * Math.PI) * 0.08);
    // Arch wraps around the back of the shoulders and opens gently downward
    const wrapAngle = THREE.MathUtils.lerp(1.18, 0.78, v);
    // Vertical drape: 2.75 units long, with a subtle V-taper hem in the center
    const hemDip = (1 - Math.abs((0.5 - 0.5) * 2)) * 0; // computed per ix below
    for (let ix = 0; ix < cols; ix += 1) {
      const u = ix / segX; // 0..1 across back
      const s = (u * 2) - 1; // -1..+1
      const theta = s * wrapAngle;
      // Subtle weathered hem scallop/taper: longer toward the center back
      const centerTaper = (1 - (s * s)) * 0.24 * v;
      const y = -(v * 2.58) - centerTaper;
      // Keep well clear of back, pack, and legs (-Z is behind the player)
      const radiusX = halfWidth;
      const radiusZ = 0.46 + (v * 0.34);
      const x = Math.sin(theta) * radiusX;
      // Wrap curve behind the torso; flares slightly back as v increases so it never clips legs
      const z = -0.26 - (Math.cos(theta) * radiusZ * 0.44) - (v * 0.34) + (s * s * 0.12 * (1 - v * 0.5));
      const idx = (iy * cols) + ix;
      positions[idx * 3] = x;
      positions[(idx * 3) + 1] = y;
      positions[(idx * 3) + 2] = z;
      basePositions[idx * 3] = x;
      basePositions[(idx * 3) + 1] = y;
      basePositions[(idx * 3) + 2] = z;
      uvs[idx * 2] = u;
      uvs[(idx * 2) + 1] = v;
    }
  }

  for (let iy = 0; iy < segY; iy += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = (iy * cols) + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.userData.cloth = {
    cols,
    rows,
    basePositions,
    segX,
    segY,
  };
  return mesh;
}

// Trailing shemagh scarf tail streaming from the right-rear collar down over the cloak.
function createScarfTailMesh(material, castShadow, receiveShadow) {
  const segX = 3;
  const segY = 10;
  const geo = new THREE.BufferGeometry();
  const cols = segX + 1;
  const rows = segY + 1;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = [];

  for (let iy = 0; iy < rows; iy += 1) {
    const v = iy / segY;
    const width = 0.24 * (1 - (v * 0.25));
    const y = -(v * 1.95);
    // Drapes from right-back shoulder outward and slightly behind the cloak
    const cx = -0.46 - (v * 0.26);
    const cz = -0.58 - (v * 0.48);
    for (let ix = 0; ix < cols; ix += 1) {
      const u = ix / segX;
      const s = (u * 2) - 1;
      const x = cx + (s * width);
      const z = cz - (Math.abs(s) * 0.04);
      const idx = (iy * cols) + ix;
      positions[idx * 3] = x;
      positions[(idx * 3) + 1] = y;
      positions[(idx * 3) + 2] = z;
      basePositions[idx * 3] = x;
      basePositions[(idx * 3) + 1] = y;
      basePositions[(idx * 3) + 2] = z;
      uvs[idx * 2] = u;
      uvs[(idx * 2) + 1] = v;
    }
  }

  for (let iy = 0; iy < segY; iy += 1) {
    for (let ix = 0; ix < segX; ix += 1) {
      const a = (iy * cols) + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.userData.cloth = {
    cols,
    rows,
    basePositions,
    segX,
    segY,
  };
  return mesh;
}

export function createPlayerModels({ CONFIG, scene, createShieldVisual }) {
  function createPlayer() {
    const root = new THREE.Group();
    root.position.copy(CONFIG.playerStart);
    root.userData.velocity = new THREE.Vector3();
    root.userData.grounded = false;
    root.userData.jumpBuffer = 0;
    root.userData.coyoteTimer = 0;
    root.userData.crouchAmount = 0;
    root.userData.collisionNormal = new THREE.Vector3();

    const applyShadow = (mesh) => {
      mesh.castShadow = CONFIG.shadowEnabled;
      mesh.receiveShadow = CONFIG.shadowEnabled;
      return mesh;
    };
    const makeMesh = (geometry, material) => applyShadow(new THREE.Mesh(geometry, material));

    // Weathered Dune-faithful matte palette (no glossy plastic or neon)
    const stillsuitMaterial = new THREE.MeshStandardMaterial({
      color: 0x2b3036,
      roughness: 0.88,
      metalness: 0.08,
    });
    const catchpocketMaterial = new THREE.MeshStandardMaterial({
      color: 0x3e4246,
      roughness: 0.78,
      metalness: 0.14,
      flatShading: true,
    });
    const leatherMaterial = new THREE.MeshStandardMaterial({
      color: 0x4b3828,
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
    });
    const cloakMaterial = new THREE.MeshStandardMaterial({
      color: 0x8e795e,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const scarfMaterial = new THREE.MeshStandardMaterial({
      color: 0x6f5b46,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const metalMaterial = new THREE.MeshStandardMaterial({
      color: 0x8d8270,
      roughness: 0.42,
      metalness: 0.44,
      flatShading: true,
    });
    // Tasteful muted team accent for shoulder sash, scarf edge, and pack band
    const teamTrimMaterial = new THREE.MeshStandardMaterial({
      color: 0xb88946,
      roughness: 0.82,
      metalness: 0.08,
      flatShading: true,
    });
    const skinMaterial = new THREE.MeshLambertMaterial({ color: 0xc99674, flatShading: true });
    const goggleMaterial = new THREE.MeshStandardMaterial({
      color: 0x243640,
      emissive: 0x163848,
      emissiveIntensity: 0.25,
      roughness: 0.18,
      metalness: 0.32,
      flatShading: true,
    });
    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: 0x74c6ff,
      emissive: 0x3b9eff,
      emissiveIntensity: 1.1,
      roughness: 0.1,
      metalness: 0.28,
      flatShading: true,
    });

    root.userData.poisonMat = stillsuitMaterial;
    root.userData.teamTrimMaterial = teamTrimMaterial;
    root.userData.eyeMaterial = eyeMaterial;

    // ── Lower body (hips & legs) ────────────────────────────────────────────────
    const hips = makeMesh(new THREE.CylinderGeometry(0.49, 0.54, 0.62, 12), stillsuitMaterial);
    hips.position.y = 1.36;
    hips.scale.set(1, 1, 0.72);
    root.add(hips);

    // Utility belt with sculpted desert pouches and brushed-metal buckle
    const utilityBelt = makeMesh(new THREE.CylinderGeometry(0.55, 0.57, 0.24, 14), leatherMaterial);
    utilityBelt.position.set(0, 1.46, 0);
    utilityBelt.scale.set(1.02, 1, 0.78);
    root.add(utilityBelt);

    const beltBuckle = makeMesh(new THREE.BoxGeometry(0.24, 0.22, 0.1), metalMaterial);
    beltBuckle.position.set(0, 1.46, 0.43);
    root.add(beltBuckle);

    for (const [px, py, pz, ry] of [
      [-0.46, 1.42, 0.22, -0.35],
      [0.46, 1.42, 0.22, 0.35],
      [-0.42, 1.40, -0.26, -2.55],
      [0.42, 1.40, -0.26, 2.55],
    ]) {
      const pouch = makeMesh(new THREE.BoxGeometry(0.22, 0.3, 0.16), leatherMaterial);
      pouch.position.set(px, py, pz);
      pouch.rotation.y = ry;
      root.add(pouch);
      const flap = makeMesh(new THREE.BoxGeometry(0.23, 0.08, 0.17), catchpocketMaterial);
      flap.position.set(px, py + 0.12, pz);
      flap.rotation.y = ry;
      root.add(flap);
    }

    // ── Upper body pivot (waist at y=1.52) for breathing, sprint lean & twist ──
    const upperBody = new THREE.Group();
    upperBody.position.set(0, 1.52, 0);
    root.add(upperBody);
    root.userData.upperBody = upperBody;

    // Tapered athletic stillsuit torso (local y=0 is waist y=1.52)
    const torso = makeMesh(new THREE.CylinderGeometry(0.76, 0.48, 1.72, 14, 3), stillsuitMaterial);
    torso.position.y = 0.92;
    torso.scale.set(1, 1, 0.62);
    upperBody.add(torso);

    // Ribbed catchpocket torso plating (4 sculpted horizontal stillsuit ribs)
    for (let i = 0; i < 4; i += 1) {
      const t = i / 3;
      const ribY = 0.42 + (i * 0.32);
      const ribW = THREE.MathUtils.lerp(0.86, 1.18, t);
      const ribD = THREE.MathUtils.lerp(0.56, 0.68, t);
      const rib = makeMesh(new THREE.BoxGeometry(ribW, 0.22, ribD), catchpocketMaterial);
      rib.position.set(0, ribY, 0.06);
      rib.rotation.x = -0.05;
      upperBody.add(rib);
    }

    // Sternum filtration valve & central catchpocket spine
    const sternumValve = makeMesh(new THREE.CylinderGeometry(0.11, 0.13, 0.12, 8), metalMaterial);
    sternumValve.position.set(0, 1.24, 0.42);
    sternumValve.rotation.x = Math.PI / 2;
    upperBody.add(sternumValve);

    // Diagonal leather bandolier strap across chest & back
    const bandolier = makeMesh(new THREE.TorusGeometry(0.82, 0.065, 6, 18), leatherMaterial);
    bandolier.position.set(0, 0.96, 0.02);
    bandolier.scale.set(0.96, 1.12, 0.56);
    bandolier.rotation.set(0.12, 0, 0.62);
    upperBody.add(bandolier);

    // Layered desert mantle / shoulder cowl with tasteful team trim sash
    const mantle = makeMesh(new THREE.CylinderGeometry(0.46, 0.98, 0.54, 14, 1, true), cloakMaterial);
    mantle.position.set(0, 1.78, -0.02);
    mantle.scale.set(1.04, 1, 0.78);
    upperBody.add(mantle);

    const teamSash = makeMesh(
      new THREE.CylinderGeometry(0.68, 0.88, 0.18, 14, 1, true, -Math.PI * 0.65, Math.PI * 1.3),
      teamTrimMaterial
    );
    teamSash.position.set(0, 1.66, -0.02);
    teamSash.scale.set(1.05, 1, 0.8);
    upperBody.add(teamSash);

    // Contoured shoulder pauldrons with team accent edge
    for (const side of [-1, 1]) {
      const pauldron = makeMesh(new THREE.SphereGeometry(0.36, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), catchpocketMaterial);
      pauldron.position.set(side * 0.84, 1.68, 0.04);
      pauldron.scale.set(1.12, 0.86, 1.04);
      pauldron.rotation.z = -side * 0.34;
      upperBody.add(pauldron);

      const pauldronRim = makeMesh(new THREE.TorusGeometry(0.32, 0.038, 6, 14), teamTrimMaterial);
      pauldronRim.position.set(side * 0.86, 1.56, 0.04);
      pauldronRim.rotation.set(Math.PI / 2, -side * 0.34, 0);
      upperBody.add(pauldronRim);
    }

    // Dynamic flowing desert cloak anchored at the upper back shoulders
    const cloakMesh = createCloakMesh(cloakMaterial, CONFIG.shadowEnabled, CONFIG.shadowEnabled);
    cloakMesh.position.set(0, 1.72, 0.0);
    upperBody.add(cloakMesh);
    root.userData.cloakMesh = cloakMesh;

    // Trailing shemagh scarf tail streaming from the collar over the right-rear shoulder
    const scarfTailMesh = createScarfTailMesh(scarfMaterial, CONFIG.shadowEnabled, CONFIG.shadowEnabled);
    scarfTailMesh.position.set(0, 1.84, -0.04);
    upperBody.add(scarfTailMesh);
    root.userData.scarfTailMesh = scarfTailMesh;

    // ── Compact survival backpack (great third-person back silhouette) ─────────
    const packGroup = new THREE.Group();
    packGroup.position.set(0, 1.12, -0.68);
    upperBody.add(packGroup);

    const packMaterial = new THREE.MeshStandardMaterial({ color: 0x625546, roughness: 0.84, metalness: 0.08, flatShading: true });
    const packBody = makeMesh(new THREE.BoxGeometry(0.64, 0.92, 0.3), packMaterial);
    packGroup.add(packBody);

    const packTopRoll = makeMesh(new THREE.CylinderGeometry(0.14, 0.14, 0.68, 10), scarfMaterial);
    packTopRoll.position.set(0, 0.52, -0.02);
    packTopRoll.rotation.z = Math.PI / 2;
    packGroup.add(packTopRoll);

    const packTrimBand = makeMesh(new THREE.BoxGeometry(0.68, 0.1, 0.33), teamTrimMaterial);
    packTrimBand.position.set(0, 0.18, 0);
    packGroup.add(packTrimBand);

    for (const side of [-1, 1]) {
      const strap = makeMesh(new THREE.BoxGeometry(0.08, 0.94, 0.34), leatherMaterial);
      strap.position.set(side * 0.2, 0, 0.01);
      packGroup.add(strap);
    }

    // Literjon water canteen (left side of pack)
    const literjon = makeMesh(new THREE.CylinderGeometry(0.12, 0.13, 0.72, 10), metalMaterial);
    literjon.position.set(0.42, -0.02, -0.04);
    packGroup.add(literjon);
    const literjonCap = makeMesh(new THREE.CylinderGeometry(0.06, 0.08, 0.14, 8), leatherMaterial);
    literjonCap.position.set(0.42, 0.4, -0.04);
    packGroup.add(literjonCap);

    // Thumper cylinder (right side of pack)
    const thumperCyl = makeMesh(new THREE.CylinderGeometry(0.105, 0.115, 0.86, 10), metalMaterial);
    thumperCyl.position.set(-0.42, 0.02, -0.04);
    packGroup.add(thumperCyl);
    const thumperTip = makeMesh(new THREE.ConeGeometry(0.11, 0.22, 8), leatherMaterial);
    thumperTip.position.set(-0.42, -0.5, -0.04);
    thumperTip.rotation.x = Math.PI;
    packGroup.add(thumperTip);
    const thumperRing = makeMesh(new THREE.TorusGeometry(0.115, 0.024, 6, 12), teamTrimMaterial);
    thumperRing.position.set(-0.42, 0.24, -0.04);
    thumperRing.rotation.x = Math.PI / 2;
    packGroup.add(thumperRing);

    // Spice cargo indicator - only visible when carrying melange
    const spiceCargoMat = new THREE.MeshStandardMaterial({
      color: 0xffb12d,
      emissive: 0xffb12d,
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.12,
      flatShading: true,
    });
    const spiceCargo = new THREE.Group();
    const cargoCellGeo = new THREE.BoxGeometry(0.18, 0.5, 0.14);
    for (const x of [-0.24, 0.24]) {
      const cell = makeMesh(cargoCellGeo, spiceCargoMat);
      cell.position.x = x;
      spiceCargo.add(cell);
    }
    const cargoTop = makeMesh(new THREE.BoxGeometry(0.56, 0.15, 0.14), spiceCargoMat);
    cargoTop.position.y = 0.32;
    spiceCargo.add(cargoTop);
    spiceCargo.position.set(0, 0.16, -0.24);
    spiceCargo.visible = false;
    packGroup.add(spiceCargo);

    const spiceGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffb12d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const spiceGlow = new THREE.Mesh(new THREE.SphereGeometry(0.52, 8, 6), spiceGlowMat);
    spiceGlow.position.set(0, 0.18, -0.26);
    spiceGlow.scale.set(1.08, 0.9, 0.42);
    spiceGlow.visible = false;
    packGroup.add(spiceGlow);

    root.userData.spiceCargoMesh = spiceCargo;
    root.userData.spiceCargoMat = spiceCargoMat;
    root.userData.spiceGlowMesh = spiceGlow;
    root.userData.spiceGlowMat = spiceGlowMat;

    // ── Head, draped shemagh hood, nose-plug rebreather & Fremen eyes ──────────
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.98, 0);
    upperBody.add(headGroup);
    root.userData.headGroup = headGroup;

    // Layered wrapped shemagh scarf around neck & chin
    const neckWrap = makeMesh(new THREE.TorusGeometry(0.42, 0.16, 8, 16), scarfMaterial);
    neckWrap.position.set(0, 0.04, 0.02);
    neckWrap.rotation.x = Math.PI / 2;
    neckWrap.scale.set(1.06, 1.0, 1.15);
    headGroup.add(neckWrap);

    const neckSeal = makeMesh(new THREE.CylinderGeometry(0.36, 0.44, 0.28, 12), stillsuitMaterial);
    neckSeal.position.y = 0.06;
    headGroup.add(neckSeal);

    const head = makeMesh(new THREE.SphereGeometry(0.44, 16, 14), skinMaterial);
    head.position.y = 0.52;
    head.scale.set(0.95, 1.05, 0.98);
    headGroup.add(head);

    // Sculpted open-faced draped desert hood: wraps back, top & sides of head, leaving +Z face open
    const hood = makeMesh(new THREE.SphereGeometry(0.58, 16, 14, -Math.PI * 0.14, Math.PI * 1.28, 0, Math.PI * 0.88), scarfMaterial);
    hood.position.set(0, 0.56, -0.06);
    hood.scale.set(1.04, 1.12, 1.16);
    hood.rotation.y = Math.PI; // open gap faces +Z (front of face)
    headGroup.add(hood);

    // Top-front hood brow peak overhanging the forehead/goggles
    const hoodPeak = makeMesh(new THREE.SphereGeometry(0.55, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), scarfMaterial);
    hoodPeak.position.set(0, 0.64, 0.08);
    hoodPeak.scale.set(1.0, 0.92, 1.14);
    hoodPeak.rotation.x = 0.28;
    headGroup.add(hoodPeak);

    // Draped shemagh hood cowl rim framing the open face
    const hoodRim = makeMesh(new THREE.TorusGeometry(0.46, 0.078, 7, 16, Math.PI * 1.24), cloakMaterial);
    hoodRim.position.set(0, 0.53, 0.26);
    hoodRim.rotation.set(0.14, 0, -Math.PI * 0.12);
    headGroup.add(hoodRim);

    // Sand goggles resting at the brow/eyes
    const goggleBridge = makeMesh(new THREE.BoxGeometry(0.46, 0.14, 0.12), catchpocketMaterial);
    goggleBridge.position.set(0, 0.57, 0.39);
    headGroup.add(goggleBridge);

    for (const side of [-1, 1]) {
      const goggleRim = makeMesh(new THREE.TorusGeometry(0.11, 0.025, 6, 12), leatherMaterial);
      goggleRim.position.set(side * 0.15, 0.56, 0.44);
      headGroup.add(goggleRim);

      const goggleLens = makeMesh(new THREE.CylinderGeometry(0.095, 0.095, 0.04, 10), goggleMaterial);
      goggleLens.position.set(side * 0.15, 0.56, 0.43);
      goggleLens.rotation.x = Math.PI / 2;
      headGroup.add(goggleLens);

      // Subtle Fremen blue-within-blue Ibad glow behind the smoked glass
      const eyeGlow = makeMesh(new THREE.SphereGeometry(0.068, 8, 8), eyeMaterial);
      eyeGlow.position.set(side * 0.15, 0.56, 0.445);
      eyeGlow.scale.set(1.15, 0.65, 0.5);
      headGroup.add(eyeGlow);
    }

    // Nose-plug / rebreather mask & twin catch-tubes
    const faceMask = makeMesh(new THREE.BoxGeometry(0.42, 0.22, 0.22), catchpocketMaterial);
    faceMask.position.set(0, 0.32, 0.38);
    headGroup.add(faceMask);

    const nosePlug = makeMesh(new THREE.BoxGeometry(0.12, 0.14, 0.12), metalMaterial);
    nosePlug.position.set(0, 0.42, 0.44);
    headGroup.add(nosePlug);

    for (const side of [-1, 1]) {
      const filterPod = makeMesh(new THREE.CylinderGeometry(0.075, 0.085, 0.14, 8), metalMaterial);
      filterPod.position.set(side * 0.2, 0.3, 0.44);
      filterPod.rotation.set(Math.PI / 2, 0, side * 0.35);
      headGroup.add(filterPod);

      const catchTube = makeMesh(new THREE.CylinderGeometry(0.025, 0.025, 0.32, 6), stillsuitMaterial);
      catchTube.position.set(side * 0.18, 0.15, 0.38);
      catchTube.rotation.set(0.28, 0, -side * 0.22);
      headGroup.add(catchTube);
    }

    const headAnchor = new THREE.Object3D();
    headAnchor.position.y = 4.16;
    root.add(headAnchor);
    root.userData.headAnchor = headAnchor;

    // ── Legs, knee pads & rugged desert boots ──────────────────────────────────
    root.userData.legs = [];
    const addLeg = (side) => {
      const legGroup = new THREE.Group();
      root.userData.legs.push(legGroup);
      legGroup.position.set(side * 0.34, 1.18, 0.02);
      root.add(legGroup);

      const thigh = makeMesh(new THREE.CapsuleGeometry(0.24, 0.72, 4, 10), stillsuitMaterial);
      thigh.position.y = -0.14;
      legGroup.add(thigh);

      const thighStrap = makeMesh(new THREE.CylinderGeometry(0.26, 0.25, 0.14, 10), leatherMaterial);
      thighStrap.position.y = -0.22;
      legGroup.add(thighStrap);

      // Sculpted knee pad
      const kneePad = makeMesh(new THREE.BoxGeometry(0.28, 0.28, 0.18), catchpocketMaterial);
      kneePad.position.set(0, -0.62, 0.16);
      legGroup.add(kneePad);

      // Gaitered shin
      const shin = makeMesh(new THREE.CapsuleGeometry(0.19, 0.72, 4, 10), catchpocketMaterial);
      shin.position.y = -1.04;
      legGroup.add(shin);

      // Ankle wrap
      const ankleWrap = makeMesh(new THREE.CylinderGeometry(0.21, 0.22, 0.22, 10), scarfMaterial);
      ankleWrap.position.y = -1.42;
      legGroup.add(ankleWrap);

      // Rugged multi-part desert boot (bottom sits at y = -1.74 => 1.18 - 1.74 = -0.56, lifted +0.56 -> 0.0)
      const bootUpper = makeMesh(new THREE.BoxGeometry(0.33, 0.2, 0.56), leatherMaterial);
      bootUpper.position.set(0, -1.58, 0.08);
      legGroup.add(bootUpper);

      const bootToe = makeMesh(new THREE.BoxGeometry(0.3, 0.15, 0.22), catchpocketMaterial);
      bootToe.position.set(0, -1.61, 0.36);
      legGroup.add(bootToe);

      const bootSole = makeMesh(new THREE.BoxGeometry(0.36, 0.08, 0.68), stillsuitMaterial);
      bootSole.position.set(0, -1.7, 0.12);
      legGroup.add(bootSole);
    };
    addLeg(-1);
    addLeg(1);

    // ── Arms & gauntlets (exact pivot & weapon mount alignment preserved) ──────
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(0.88, 3.32 - 1.52, 0.26);
    leftArmPivot.rotation.set(0.04, -0.1, -0.28);
    upperBody.add(leftArmPivot);

    const leftUpperArm = makeMesh(new THREE.CapsuleGeometry(0.17, 0.9, 4, 8), stillsuitMaterial);
    leftUpperArm.position.set(0, -0.56, 0);
    leftArmPivot.add(leftUpperArm);

    const leftGauntlet = makeMesh(new THREE.CylinderGeometry(0.16, 0.19, 0.88, 8), catchpocketMaterial);
    leftGauntlet.position.set(0, -1.46, 0);
    leftArmPivot.add(leftGauntlet);

    const leftGlove = makeMesh(new THREE.SphereGeometry(0.17, 8, 8), leatherMaterial);
    leftGlove.position.set(0, -1.96, 0);
    leftArmPivot.add(leftGlove);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(-0.9, 3.36 - 1.52, 0.32);
    rightArmPivot.rotation.set(0.24, 0.12, 0.58);
    upperBody.add(rightArmPivot);

    // Right arm reaches from shoulder pivot toward the weapon hand position.
    const rightHandTarget = new THREE.Vector3(-0.9, -1.08, 0.46);
    const rightArmRadius = 0.175;
    const rightArmLen = rightHandTarget.length();
    const rightArmDir = rightHandTarget.clone().normalize();

    const rightArm = makeMesh(
      new THREE.CapsuleGeometry(rightArmRadius, Math.max(0.05, rightArmLen - 2 * rightArmRadius), 4, 8),
      stillsuitMaterial
    );
    rightArm.position.copy(rightArmDir).multiplyScalar(rightArmLen * 0.5);
    rightArm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), rightArmDir);
    rightArmPivot.add(rightArm);

    const rightGauntlet = makeMesh(new THREE.CylinderGeometry(0.16, 0.195, rightArmLen * 0.48, 8), catchpocketMaterial);
    rightGauntlet.position.copy(rightArmDir).multiplyScalar(rightArmLen * 0.68);
    rightGauntlet.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), rightArmDir);
    rightArmPivot.add(rightGauntlet);

    const knifeRoot = createCrysknife();
    knifeRoot.position.set(-0.9, -1.08, 0.46);
    knifeRoot.rotation.set(-0.04, -0.1, 0.12);
    rightArmPivot.add(knifeRoot);

    const maulaRoot = createMaulaPistol();
    maulaRoot.position.set(-0.72, -1.0, 0.34);
    maulaRoot.rotation.set(0.26, -0.02, 0.22);
    maulaRoot.visible = false;
    rightArmPivot.add(maulaRoot);

    const lasgunRoot = createLasgun();
    lasgunRoot.position.set(-0.58, -0.6, 0.18);
    lasgunRoot.rotation.set(1.38, -0.04, 0.14);
    lasgunRoot.visible = false;
    rightArmPivot.add(lasgunRoot);

    const shieldVisual = createShieldVisual();
    root.add(shieldVisual.group);

    root.userData.rightArmPivot = rightArmPivot;
    root.userData.leftArmPivot = leftArmPivot;
    root.userData.stride = 0;
    root.userData.clothTime = Math.random() * 10;
    root.userData.knifeRoot = knifeRoot;
    root.userData.maulaRoot = maulaRoot;
    root.userData.maulaMuzzle = maulaRoot.userData.muzzle;
    root.userData.maulaMuzzleLight = maulaRoot.userData.muzzleLight;
    root.userData.lasgunRoot = lasgunRoot;
    root.userData.lasgunMuzzle = lasgunRoot.userData.muzzle;
    root.userData.shieldVisual = shieldVisual;

    // Align visual baseline so boots define y=0 for grounded stance.
    const visualGroundLift = 0.56;
    for (const child of root.children) {
      child.position.y += visualGroundLift;
    }

    scene.add(root);
    return root;
  }


  function createCrysknife() {
    const group = new THREE.Group();
    const setShadow = (mesh) => {
      mesh.castShadow = CONFIG.shadowEnabled;
      mesh.receiveShadow = CONFIG.shadowEnabled;
      return mesh;
    };

    const bladeMaterial = new THREE.MeshStandardMaterial({
      color: 0xf3ead4,
      emissive: 0x6b572f,
      emissiveIntensity: 0.15,
      roughness: 0.3,
      metalness: 0.06,
      flatShading: true,
    });
    const ridgeMaterial = new THREE.MeshStandardMaterial({
      color: 0xe4d7ba,
      emissive: 0x5a4521,
      emissiveIntensity: 0.14,
      roughness: 0.24,
      metalness: 0.1,
      flatShading: true,
    });
    const gripMaterial = new THREE.MeshLambertMaterial({ color: 0x3d281b, flatShading: true });
    const trimMaterial = new THREE.MeshLambertMaterial({ color: 0x8e7655, flatShading: true });

    // Built along +Y with the grip centred on the origin, so the hand closes
    // around the handle and the blade continues straight out of the fist.
    const knife = new THREE.Group();
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.12, 0);
    bladeShape.bezierCurveTo(-0.17, 0.62, -0.1, 1.26, 0.2, 1.78); // spine sweeps to the tip
    bladeShape.bezierCurveTo(0.17, 1.2, 0.17, 0.5, 0.12, 0);      // cutting edge
    bladeShape.lineTo(-0.12, 0);
    const bladeGeometry = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.035, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.02, bevelSegments: 1,
    });
    bladeGeometry.translate(0, 0, -0.0175);
    bladeGeometry.scale(0.85, 0.46, 1);
    const blade = setShadow(new THREE.Mesh(bladeGeometry, bladeMaterial));
    blade.position.y = 0.36;
    knife.add(blade);

    const ridgeGeometry = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.075, bevelEnabled: false });
    ridgeGeometry.translate(0, 0, -0.0375);
    ridgeGeometry.scale(0.34, 0.37, 1);
    const ridge = setShadow(new THREE.Mesh(ridgeGeometry, ridgeMaterial));
    ridge.position.set(-0.035, 0.38, 0);
    knife.add(ridge);

    const handle = setShadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.42, 4, 8), gripMaterial));
    knife.add(handle);
    for (let i = 0; i < 3; i += 1) {
      const wrap = setShadow(new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 6, 12), trimMaterial));
      wrap.rotation.x = Math.PI / 2;
      wrap.position.y = -0.14 + (i * 0.13);
      knife.add(wrap);
    }
    const guard = setShadow(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.06, 0.12), trimMaterial));
    guard.position.y = 0.32;
    knife.add(guard);
    const pommel = setShadow(new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), trimMaterial));
    pommel.position.y = -0.31;
    knife.add(pommel);
    // A fist around the grip, so the knife reads as held rather than floating.
    const fist = setShadow(new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), gripMaterial));
    fist.scale.set(1, 0.85, 1.1);
    knife.add(fist);

    // Blade flat faces sideways and the point leads forward and a little up.
    // The pose is set in the figure's frame, then the arm's resting rotation is undone.
    const euler = new THREE.Euler();
    knife.quaternion
      .setFromEuler(euler.set(0.24, 0.12, 0.58)).invert()
      .multiply(new THREE.Quaternion().setFromEuler(euler.set(0, -0.4, 0)))
      .multiply(new THREE.Quaternion().setFromEuler(euler.set(1.1, Math.PI / 2, 0)));
    group.add(knife);

    return group;
  }

  function createMaulaPistol() {
    const group = new THREE.Group();
    const setShadow = (mesh) => {
      mesh.castShadow = CONFIG.shadowEnabled;
      mesh.receiveShadow = CONFIG.shadowEnabled;
      return mesh;
    };

    const gripMaterial = new THREE.MeshLambertMaterial({ color: 0x4a3728, flatShading: true });
    const metalMaterial = new THREE.MeshStandardMaterial({
      color: 0x8f836f,
      roughness: 0.68,
      metalness: 0.2,
      flatShading: true,
    });
    const brassMaterial = new THREE.MeshStandardMaterial({
      color: 0xa99466,
      roughness: 0.58,
      metalness: 0.24,
      flatShading: true,
    });
    const dartMaterial = new THREE.MeshStandardMaterial({
      color: 0xc8d4cc,
      emissive: 0x25342c,
      emissiveIntensity: 0.12,
      roughness: 0.34,
      metalness: 0.14,
      flatShading: true,
    });

    const grip = setShadow(
      new THREE.Mesh(
        new THREE.CapsuleGeometry(0.14, 0.66, 4, 8),
        gripMaterial
      )
    );
    grip.position.set(-0.12, 0.3, 0);
    grip.rotation.z = -0.24;
    group.add(grip);

    const gripPlate = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.78, 0.22),
        brassMaterial
      )
    );
    gripPlate.position.set(-0.17, 0.3, 0);
    gripPlate.rotation.z = -0.24;
    group.add(gripPlate);

    const frame = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 1.16, 0.34),
        metalMaterial
      )
    );
    frame.position.set(0.02, 0.96, 0);
    group.add(frame);

    const slide = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 0.76, 0.24),
        brassMaterial
      )
    );
    slide.position.set(0.03, 1.5, 0);
    group.add(slide);

    const barrel = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.082, 1.52, 10),
        metalMaterial
      )
    );
    barrel.position.set(0.04, 1.7, 0);
    group.add(barrel);

    const shroud = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.12, 0.84, 10),
        brassMaterial
      )
    );
    shroud.position.set(0.04, 2.02, 0);
    group.add(shroud);

    const chamber = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.42, 8),
        metalMaterial
      )
    );
    chamber.position.set(0.19, 1.2, 0);
    chamber.rotation.z = Math.PI / 2;
    group.add(chamber);

    const triggerGuard = setShadow(
      new THREE.Mesh(
        new THREE.TorusGeometry(0.13, 0.024, 6, 14),
        brassMaterial
      )
    );
    triggerGuard.position.set(0.04, 0.7, 0);
    triggerGuard.rotation.x = Math.PI / 2;
    group.add(triggerGuard);

    for (let i = 0; i < 3; i += 1) {
      const coil = setShadow(
        new THREE.Mesh(
          new THREE.TorusGeometry(0.104, 0.013, 5, 12),
          gripMaterial
        )
      );
      coil.position.set(0.04, 1.92 + (i * 0.12), 0);
      coil.rotation.x = Math.PI / 2;
      group.add(coil);
    }

    const dart = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.034, 0.045, 0.78, 7),
        dartMaterial
      )
    );
    dart.position.set(0.04, 1.72, 0);
    group.add(dart);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.04, 2.24, 0);
    const muzzleLight = new THREE.PointLight(0xaaff44, 0, 5, 2);
    muzzle.add(muzzleLight);
    group.add(muzzle);
    group.userData.muzzle = muzzle;
    group.userData.muzzleLight = muzzleLight;

    group.scale.setScalar(0.92);
    return group;
  }

  function createLasgun() {
    const group = new THREE.Group();
    const setShadow = (mesh) => {
      mesh.castShadow = CONFIG.shadowEnabled;
      mesh.receiveShadow = CONFIG.shadowEnabled;
      return mesh;
    };

    const stockMaterial = new THREE.MeshLambertMaterial({ color: 0x4f3f30, flatShading: true });
    const metalMaterial = new THREE.MeshStandardMaterial({
      color: 0x8f8067,
      roughness: 0.48,
      metalness: 0.22,
      flatShading: true,
    });
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: 0xb7a174,
      roughness: 0.42,
      metalness: 0.28,
      flatShading: true,
    });
    const lensMaterial = new THREE.MeshStandardMaterial({
      color: 0xbde8ff,
      emissive: 0x3876a0,
      emissiveIntensity: 0.28,
      roughness: 0.2,
      metalness: 0.14,
      flatShading: true,
    });

    const stock = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.3, 1.08, 0.38),
        stockMaterial
      )
    );
    stock.position.set(-0.08, 0.44, 0);
    stock.rotation.z = -0.24;
    group.add(stock);

    const buttPad = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.28, 0.28),
        accentMaterial
      )
    );
    buttPad.position.set(-0.16, -0.02, 0);
    group.add(buttPad);

    const body = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 1.8, 0.34),
        metalMaterial
      )
    );
    body.position.set(0.03, 1.08, 0);
    group.add(body);

    const ventSpine = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 1.22, 0.14),
        accentMaterial
      )
    );
    ventSpine.position.set(0.16, 1.42, 0);
    group.add(ventSpine);

    const barrel = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.086, 2.22, 10),
        metalMaterial
      )
    );
    barrel.position.set(0.04, 2.08, 0);
    group.add(barrel);

    const shroud = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.14, 1.44, 10),
        accentMaterial
      )
    );
    shroud.position.set(0.04, 2.42, 0);
    group.add(shroud);

    for (let i = 0; i < 4; i += 1) {
      const ring = setShadow(
        new THREE.Mesh(
          new THREE.TorusGeometry(0.12, 0.012, 5, 14),
          stockMaterial
        )
      );
      ring.position.set(0.04, 1.92 + (i * 0.2), 0);
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
    }

    const scopeTube = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 0.88, 8),
        metalMaterial
      )
    );
    scopeTube.position.set(-0.08, 1.92, 0);
    group.add(scopeTube);

    const scopeLens = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.076, 0.076, 0.08, 8),
        lensMaterial
      )
    );
    scopeLens.position.set(-0.08, 2.36, 0);
    group.add(scopeLens);

    const sideCell = setShadow(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.19, 0.74, 0.2),
        lensMaterial
      )
    );
    sideCell.position.set(0.24, 1.02, 0);
    group.add(sideCell);

    const muzzleCowl = setShadow(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.15, 0.3, 10),
        metalMaterial
      )
    );
    muzzleCowl.position.set(0.04, 3.1, 0);
    group.add(muzzleCowl);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.04, 3.28, 0);
    group.add(muzzle);
    group.userData.muzzle = muzzle;

    group.scale.setScalar(0.9);
    return group;
  }

  return { createPlayer };
}

// Tasteful muted team-colored shoulder/scarf/pack trim (desaturated slightly so it fits Arrakis).
export function setPlayerTeamColor(figure, colorHex) {
  const mat = figure?.userData?.teamTrimMaterial;
  if (!mat || colorHex === undefined || colorHex === null) return;
  _clothColor.setHex(colorHex).lerp(_clothDesertTint, 0.28);
  mat.color.copy(_clothColor);
}

// Deform the cloak and trailing scarf smoothly with wind + player movement + jump velocity.
function updateClothDeform(mesh, localWindX, localWindZ, speedFactor, vy, time, isScarf) {
  const cloth = mesh?.userData?.cloth;
  if (!cloth) return;
  const { cols, rows, basePositions, segX, segY } = cloth;
  const posAttr = mesh.geometry.attributes.position;
  const arr = posAttr.array;

  // Clamp forward wind push so cloth never clips forward into the torso/legs
  const pushZ = Math.min(0.14, localWindZ * (isScarf ? 0.55 : 0.34));
  const pushX = THREE.MathUtils.clamp(localWindX * (isScarf ? 0.65 : 0.36), -1.1, 1.1);
  // Trail back with movement speed and lift slightly when falling
  const backTrail = (speedFactor * (isScarf ? 0.62 : 0.44)) + THREE.MathUtils.clamp(-vy * 0.035, -0.15, 0.45);
  const waveAmp = (isScarf ? 0.14 : 0.095) * (0.55 + (speedFactor * 0.85));
  const waveFreq = (isScarf ? 5.8 : 4.2) + (speedFactor * 3.4);

  for (let iy = 1; iy < rows; iy += 1) {
    const v = iy / segY; // 0 = pinned collar, 1 = free hem
    const weight = v * v;
    const ripple = Math.sin((time * waveFreq) - (v * 5.2)) * waveAmp * weight;
    for (let ix = 0; ix < cols; ix += 1) {
      const u = ix / segX;
      const idx = ((iy * cols) + ix) * 3;
      const bx = basePositions[idx];
      const by = basePositions[idx + 1];
      const bz = basePositions[idx + 2];

      const crossWave = Math.sin((time * (waveFreq * 0.83)) - (v * 4.4) + (u * 3.1)) * waveAmp * 0.72 * weight;
      const dx = (pushX * weight) + (crossWave * (isScarf ? 0.9 : 0.55));
      const dz = (pushZ * weight) - (backTrail * weight) + (ripple * (isScarf ? 1.1 : 0.85));
      // Slight vertical lift as the cloth bills backward so length stays natural
      const billowLift = Math.min(0.45, (Math.abs(dz) * 0.28) + (Math.abs(dx) * 0.15)) * v;

      arr[idx] = bx + dx;
      arr[idx + 1] = by + billowLift;
      arr[idx + 2] = Math.min(bz + 0.12, bz + dz);
    }
  }
  posAttr.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

export function animateStride(figure, groundSpeed, grounded, delta, env = null) {
  const data = figure.userData;
  if (!data.legs) return;
  const moving = grounded ? THREE.MathUtils.clamp(groundSpeed / 12, 0, 1.45) : 0.2;
  data.stride += delta * (2.5 + (groundSpeed * 0.42)) * Math.min(1, moving * 4);
  data.strideAmount = THREE.MathUtils.damp(data.strideAmount ?? 0, moving, 10, delta);
  const swing = Math.sin(data.stride) * 0.62 * data.strideAmount;

  if (grounded) {
    data.legs[0].rotation.x = swing;
    data.legs[1].rotation.x = -swing;
  } else {
    // Athletic airborne jump/fall leg stance
    const vy = data.velocity ? data.velocity.y : 0;
    const airPose = THREE.MathUtils.clamp(vy * 0.03, -0.35, 0.35);
    data.legs[0].rotation.x = THREE.MathUtils.damp(data.legs[0].rotation.x, 0.34 - airPose, 8, delta);
    data.legs[1].rotation.x = THREE.MathUtils.damp(data.legs[1].rotation.x, -0.26 + airPose, 8, delta);
  }
  data.leftArmPivot.rotation.x = 0.04 + (swing * 0.72);

  // Subtle idle breathing, sprint forward lean, and torso counter-twist
  data.clothTime = (data.clothTime ?? 0) + delta;
  const upper = data.upperBody;
  if (upper) {
    const breath = Math.sin(data.clothTime * 2.1) * 0.025 * (1 - Math.min(1, data.strideAmount * 0.7));
    const sprintLean = grounded ? THREE.MathUtils.clamp((groundSpeed - 4) / 26, 0, 0.19) : 0.08;
    const stepBob = grounded ? Math.abs(Math.sin(data.stride)) * 0.065 * data.strideAmount : 0;
    upper.position.y = (1.52 + 0.56) + breath + stepBob;
    upper.rotation.x = THREE.MathUtils.damp(upper.rotation.x, sprintLean, 9, delta);
    upper.rotation.y = THREE.MathUtils.damp(upper.rotation.y, -swing * 0.14, 10, delta);
  }

  // Dynamic cloak and trailing shemagh scarf sway
  if (data.cloakMesh || data.scarfTailMesh) {
    const windX = env?.windX ?? 0.92;
    const windZ = env?.windZ ?? 0.39;
    const gust = env?.gust ?? 0.6;
    const vx = env?.vx ?? (data.velocity ? data.velocity.x : 0);
    const vy = env?.vy ?? (data.velocity ? data.velocity.y : 0);
    const vz = env?.vz ?? (data.velocity ? data.velocity.z : 0);

    // Relative airflow in world space: wind blowing past minus player travel velocity
    const relWorldX = (windX * (0.9 + (gust * 1.15))) - (vx * 0.09);
    const relWorldZ = (windZ * (0.9 + (gust * 1.15))) - (vz * 0.09);

    // Rotate relative airflow into the character's local space (+Z forward)
    const yaw = figure.rotation.y || 0;
    const cosY = Math.cos(-yaw);
    const sinY = Math.sin(-yaw);
    _clothWindLocal.set(
      (relWorldX * cosY) - (relWorldZ * sinY),
      (relWorldX * sinY) + (relWorldZ * cosY)
    );

    const speedFactor = THREE.MathUtils.clamp((groundSpeed / 18) + (gust * 0.45), 0.18, 1.85);
    updateClothDeform(data.cloakMesh, _clothWindLocal.x, _clothWindLocal.y, speedFactor, vy, data.clothTime, false);
    updateClothDeform(data.scarfTailMesh, _clothWindLocal.x, _clothWindLocal.y, speedFactor, vy, data.clothTime + 0.7, true);
  }
}

// Hand-over-hand pose for a figure on a rock face. `rate` is 0 when hanging still and
// 1 at full climbing speed. Call after the walk cycle so it wins while climbing.
export function applyClimbPose(figure, climbing, rate, delta) {
  const data = figure.userData;
  if (!data.legs) return;
  data.climbAmount = THREE.MathUtils.damp(data.climbAmount ?? 0, climbing ? 1 : 0, 10, delta);
  if (data.climbAmount < 0.01) {
    if (data.climbPosed) {
      data.rightArmPivot.rotation.x = data.rightArmRest;
      data.climbPosed = false;
    }
    return;
  }
  if (!data.climbPosed) {
    data.rightArmRest = data.rightArmPivot.rotation.x;
    data.climbPosed = true;
  }
  data.climbPhase = (data.climbPhase ?? 0) + (delta * 7 * rate);
  const reach = Math.sin(data.climbPhase);
  const amount = data.climbAmount;
  const mix = (from, to) => from + ((to - from) * amount);
  data.leftArmPivot.rotation.x = mix(data.leftArmPivot.rotation.x, -2.55 + (reach * 0.42));
  data.rightArmPivot.rotation.x = mix(data.rightArmRest, -2.55 - (reach * 0.42));
  data.legs[0].rotation.x = mix(data.legs[0].rotation.x, -0.35 - (reach * 0.4));
  data.legs[1].rotation.x = mix(data.legs[1].rotation.x, -0.35 + (reach * 0.4));
}

// Stowed stand-ins for holstered weapons: a sheath on one hip, a holster on the other and
// a long gun slung across the back. Built once per figure, on first use.
function buildStowed(figure) {
  const leather = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.85, flatShading: true });
  const metal = new THREE.MeshStandardMaterial({ color: 0x4b5157, roughness: 0.5, metalness: 0.35, flatShading: true });
  const bone = new THREE.MeshStandardMaterial({ color: 0xd8c9a6, roughness: 0.6, flatShading: true });
  const part = (geometry, material, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    return mesh;
  };

  const knife = new THREE.Group();
  knife.add(part(new THREE.BoxGeometry(0.11, 0.74, 0.17), leather, 0, 0, 0));
  knife.add(part(new THREE.BoxGeometry(0.09, 0.3, 0.1), bone, 0, 0.5, 0));
  knife.position.set(-0.56, 1.12 + 0.56, 0.1);
  knife.rotation.set(0.12, 0, -0.14);

  const maula = new THREE.Group();
  maula.add(part(new THREE.BoxGeometry(0.17, 0.44, 0.27), leather, 0, 0, 0));
  maula.add(part(new THREE.BoxGeometry(0.11, 0.24, 0.13), metal, 0, 0.3, -0.05));
  maula.position.set(0.56, 1.16 + 0.56, 0.08);
  maula.rotation.set(0.1, 0, 0.14);

  const lasgun = new THREE.Group();
  lasgun.add(part(new THREE.BoxGeometry(0.13, 1.7, 0.15), metal, 0, 0, 0));
  lasgun.add(part(new THREE.BoxGeometry(0.17, 0.5, 0.2), leather, 0, -0.78, 0));
  lasgun.add(part(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 6), metal, 0, 1.05, 0));
  lasgun.position.set(0.05, 2.45 + 0.56, -1.08); // outside the pack & cloak
  lasgun.rotation.set(-0.1, 0, 0.62);

  const stowed = { knife, maula, lasgun };
  for (const group of Object.values(stowed)) {
    group.visible = false;
    figure.add(group);
  }
  return stowed;
}

// Puts the equipped weapon away (or back in the hand). The page's weapon code shows the
// hand models every frame, so while holstered they are hidden again on every call.
export function applyHolster(figure, holstered, equipped) {
  const data = figure.userData;
  if (!data.knifeRoot) return;
  if (holstered) {
    data.knifeRoot.visible = false;
    data.maulaRoot.visible = false;
    data.lasgunRoot.visible = false;
  }
  const key = `${holstered ? "stowed" : "drawn"}:${equipped}`;
  if (data.holsterKey === key) return;
  if (!holstered && data.holsterKey === undefined) {
    data.holsterKey = key; // never holstered yet: nothing to undo
    return;
  }
  data.holsterKey = key;
  if (!data.stowed) data.stowed = buildStowed(figure);
  const hand = { knife: data.knifeRoot, maula: data.maulaRoot, lasgun: data.lasgunRoot };
  for (const name of Object.keys(hand)) {
    hand[name].visible = !holstered && equipped === name;
    data.stowed[name].visible = holstered && equipped === name;
  }
}
