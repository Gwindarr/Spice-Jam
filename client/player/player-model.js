// Player figure and hand weapons for Spice Jam: the Fremen stillsuit, dynamic desert
// cloak & shemagh scarf, survival pack, crysknife, dart pistol and lasgun models, plus
// the walk, breathing, cloth sway and climb animations. Rendering only.
import * as THREE from "three";
import { createArms, solveFigure } from "./arms.js";
import { rollFold } from "./roll.js";
import { createHead } from "./head.js";
import { contour } from "./figure-shape.js";
import { createLegs, HIP_Y, SOLE, WAIST_Y } from "./legs.js";
import { createLasgun, createMaulaPistol, createRifle, setLauncherModel } from "../weapons/weapon-models.js";

const _clothWindLocal = new THREE.Vector2();
const _clothColor = new THREE.Color();
const _clothDesertTint = new THREE.Color(0x9a7d58);

// Both pieces hang from the collar. Give the cloth permanent lengthwise
// folds so it still has a silhouette in still air, even at the free edge.
function createCloth(material, makeMesh, isScarf) {
  const segX = isScarf ? 6 : 24;
  const segY = 16;
  const cols = segX + 1, rows = segY + 1;
  const positions = [], colors = [], indices = [];
  for (let iy = 0; iy < rows; iy += 1) {
    const v = iy / segY;
    for (let ix = 0; ix < cols; ix += 1) {
      const u = ix / segX, s = 2 * u - 1;
      if (isScarf) {
        const x = -0.44 - 0.33 * v + s * (0.16 - 0.04 * v);
        const z = -0.438 - 0.6 * v - 0.034 * Math.cos(7 * u + 2 * v);
        positions.push(x, -v * (1.28 + u * 0.12), z);
      } else {
        const fold = Math.sin(u * 5 * Math.PI + v * (1.6 + s * 1.9)) * (0.012 + 0.025 * v)
          + 0.017 * Math.sin(u * 9 + v * 4);
        const hem = 2.04 + 0.44 * u + 0.075 * Math.sin(u * 4.1) + 0.72 * fold;
        const x = Math.sin(s * 1.12) * (0.73 + 0.18 * v);
        const z = -0.427 - 0.32 * v + s * s * (0.245 - 0.12 * v) + fold;
        positions.push(x, -hem * v, z);
      }
      const edge = ix === 0 || ix === segX || iy === segY;
      const shade = (edge ? 0.71 : 1) * (1 - 0.15 * v);
      colors.push(shade, shade, shade);
      if (ix && iy) {
        const d = iy * cols + ix, a = d - cols - 1;
        indices.push(a, a + 1, d - 1, a + 1, d, d - 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.Float32BufferAttribute(positions, 3);
  geometry.setAttribute("position", position.setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const cloth = material.clone();
  cloth.side = THREE.DoubleSide;
  cloth.vertexColors = true;
  const mesh = makeMesh(geometry, cloth);
  mesh.userData.cloth = { cols, rows, basePositions: position.array.slice(), segX, segY };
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
      color: 0x484745,
      roughness: 0.78,
      metalness: 0.14,
    });
    const leatherMaterial = new THREE.MeshStandardMaterial({
      color: 0x4b3828,
      roughness: 0.88,
      metalness: 0.06,
      flatShading: true,
    });
    const cloakMaterial = new THREE.MeshStandardMaterial({
      color: 0xb49b75,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const scarfMaterial = new THREE.MeshStandardMaterial({
      color: 0x68402b,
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
    // Shared team accent on the collar and pack.
    const teamTrimMaterial = new THREE.MeshStandardMaterial({
      color: 0xb88946,
      roughness: 0.82,
      metalness: 0.08,
      flatShading: true,
    });
    const skinMaterial = new THREE.MeshLambertMaterial({ color: 0xb87a55 });
    const goggleMaterial = new THREE.MeshStandardMaterial({
      color: 0x243640,
      emissive: 0x163848,
      emissiveIntensity: 0.25,
      roughness: 0.18,
      metalness: 0.32,
      flatShading: true,
    });
    const eyeMaterial = new THREE.MeshStandardMaterial({
      color: 0x529eee,
      emissive: 0x3b9eff,
      emissiveIntensity: 0.75,
      roughness: 0.1,
      metalness: 0.28,
      flatShading: true,
    });

    root.userData.poisonMat = stillsuitMaterial;
    root.userData.teamTrimMaterial = teamTrimMaterial;
    root.userData.eyeMaterial = eyeMaterial;

    const fabric = new THREE.MeshStandardMaterial({ color: 0x594e43, roughness: 0.96 });
    // Keep the belt, holsters and the two leg sockets on a common pelvis.
    const pelvis = new THREE.Group();
    pelvis.position.y = HIP_Y;
    root.add(pelvis);
    root.userData.pelvis = pelvis;
    pelvis.add(makeMesh(contour([
      [-0.27, 0.15, 0.13], [-0.21, 0.4, 0.26, -0.03], [-0.08, 0.51, 0.34, -0.04],
      [0.06, 0.52, 0.35, -0.03], [0.21, 0.47, 0.33], [0.33, 0.44, 0.31],
    ]), fabric));

    const belt = makeMesh(contour([
      [0.08, 0.49, 0.34], [0.09, 0.54, 0.38], [0.22, 0.51, 0.37], [0.24, 0.47, 0.33],
    ]), leatherMaterial);
    pelvis.add(belt);
    const buckle = makeMesh(new THREE.BoxGeometry(0.19, 0.125, 0.05), metalMaterial);
    buckle.position.set(0, 0.16, 0.38);
    pelvis.add(buckle);

    for (const side of [-1, 1]) {
      const pouch = makeMesh(new THREE.BoxGeometry(0.2, 0.23, 0.11), leatherMaterial);
      pouch.position.set(side * 0.37, 0.09, 0.28);
      pouch.rotation.y = side * 0.58;
      const flap = makeMesh(new THREE.BoxGeometry(0.21, 0.075, 0.135), catchpocketMaterial);
      flap.position.y = 0.075;
      pouch.add(flap);
      pelvis.add(pouch);
    }

    // Waist pivot. The rib cage is deepest at the sternum and narrows
    // again above the shoulder sockets as it meets the neck.
    const upperBody = new THREE.Group();
    upperBody.position.y = WAIST_Y;
    root.add(upperBody);
    root.userData.upperBody = upperBody;
    upperBody.add(makeMesh(contour([
      [-0.12, 0.47, 0.33], [0.14, 0.46, 0.32], [0.32, 0.44, 0.31],
      [0.56, 0.48, 0.33], [0.77, 0.55, 0.36], [0.98, 0.6, 0.38, 0.01],
      [1.16, 0.62, 0.39, 0.02], [1.34, 0.68, 0.35], [1.45, 0.7, 0.29],
      [1.54, 0.58, 0.25], [1.65, 0.3, 0.22], [1.77, 0.22, 0.2, 0.04],
    ]), stillsuitMaterial));

    // Flexible stillsuit channels run around the chest, dipping towards the sternum.
    const ribs = [];
    for (let i = 0; i < 4; i += 1) {
      const y = 0.2 + i * 0.225, w = 0.455 + i * 0.05, d = 0.325 + i * 0.028;
      ribs.push([y, w - 0.025, d - 0.03], [y + 0.04, w, d + 0.015],
        [y + 0.17, w + 0.027, d + 0.03], [y + 0.205, w, d - 0.015]);
    }
    upperBody.add(makeMesh(contour(ribs, (p, a) => {
      const center = Math.max(0, Math.cos(a)) ** 8;
      p.y -= 0.095 * center;
      p.z -= 0.03 * center;
    }), catchpocketMaterial));
    const valve = makeMesh(new THREE.CylinderGeometry(0.075, 0.09, 0.09, 12), metalMaterial);
    valve.position.set(0, 1.04, 0.41);
    valve.rotation.x = Math.PI / 2;
    upperBody.add(valve);
    for (const side of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.27, 0.02, 0.27),
        new THREE.Vector3(side * 0.36, 0.6, 0.29),
        new THREE.Vector3(side * 0.46, 1.15, 0.31),
        new THREE.Vector3(side * 0.48, 1.47, 0.12),
      ]);
      const strap = makeMesh(new THREE.TubeGeometry(path, 14, 0.048, 8), leatherMaterial);
      upperBody.add(strap);
    }

    // Overlapping folds of the short cloak. Each crosses the collarbone
    // in the opposite direction and hangs lower in front than behind.
    const collarSides = 48;
    for (let i = 0; i < 3; i += 1) {
      const width = 0.827 - i * 0.146, depth = 0.535 - i * 0.056;
      const fold = contour([
        [0, width - 0.055, depth - 0.055], [0.018, width, depth], [0.062, width + 0.012, depth + 0.012],
        [0.14, width - 0.057, depth], [0.23, width - 0.18, depth - 0.045], [0.253, width - 0.3, depth - 0.17],
      ], (p, a) => {
        p.y += 1.335 + i * 0.116 + (i === 1 ? -0.069 : 0.073) * p.x - 0.22 * p.z;
        p.y -= Math.max(0, Math.cos(a)) ** 4 * (0.14 - i * 0.046);
        p.z += 0.014 * Math.sin(a * 7 + i);
      }, collarSides);
      const material = cloakMaterial.clone();
      material.color.setHex([0x917252, 0xb29672, 0xbfa786][i]);
      if (i === 0) {
        // The outermost fold has a narrow team-coloured hem.
        const hem = 2 * collarSides * 6; // two strips of quads
        fold.addGroup(0, hem, 1);
        fold.addGroup(hem, fold.index.count - hem, 0);
        upperBody.add(makeMesh(fold, [material, teamTrimMaterial]));
      } else {
        upperBody.add(makeMesh(fold, material));
      }
    }

    const cloakMesh = createCloth(cloakMaterial, makeMesh, false);
    cloakMesh.position.y = 1.48;
    upperBody.add(cloakMesh);
    root.userData.cloakMesh = cloakMesh;

    const scarfTailMesh = createCloth(scarfMaterial, makeMesh, true);
    scarfTailMesh.position.y = 1.57;
    upperBody.add(scarfTailMesh);
    root.userData.scarfTailMesh = scarfTailMesh;

    // ── Compact survival backpack (great third-person back silhouette) ─────────
    const packGroup = new THREE.Group();
    packGroup.position.set(0, 0.885, -0.634);
    packGroup.scale.setScalar(0.84);
    upperBody.add(packGroup);
    root.userData.packGroup = packGroup;

    const packMaterial = new THREE.MeshStandardMaterial({ color: 0x625546, roughness: 0.84, metalness: 0.08, flatShading: true });
    const packBody = makeMesh(contour([
      [-0.47, 0.21, 0.08], [-0.43, 0.3, 0.135], [-0.34, 0.34, 0.16],
      [0.25, 0.35, 0.16], [0.42, 0.3, 0.135], [0.48, 0.21, 0.11],
    ]), packMaterial);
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

    const neckSeal = makeMesh(new THREE.CylinderGeometry(0.235, 0.26, 0.28, 18), scarfMaterial);
    neckSeal.position.set(0, 1.78, 0.045);
    upperBody.add(neckSeal);

    const head = createHead({ makeMesh, skin: skinMaterial, cloth: cloakMaterial, suit: stillsuitMaterial, trim: metalMaterial, eyes: eyeMaterial, lamp: goggleMaterial });
    root.add(head);
    root.userData.head = head;

    const headAnchor = new THREE.Object3D();
    headAnchor.position.y = 0.41;
    head.add(headAnchor);
    root.userData.headAnchor = headAnchor;

    const legs = createLegs({ makeMesh, trousers: fabric, sole: leatherMaterial });
    root.add(legs.rig);
    root.userData.legRig = legs;
    root.userData.legs = legs.hips; // the walk, climb and ride poses turn these; legs.js bends the knees

    const knifeRoot = createCrysknife();
    const maulaRoot = createMaulaPistol(CONFIG.shadowEnabled);
    const lasgunRoot = createLasgun(CONFIG.shadowEnabled);
    const rifleRoot = createRifle(CONFIG.shadowEnabled);
    const launcherRoot = new THREE.Group();
    launcherRoot.visible = false;
    rifleRoot.visible = false;
    maulaRoot.visible = false;
    lasgunRoot.visible = false;
    const armState = createArms({
      makeMesh,
      sleeve: fabric,
      forearm: stillsuitMaterial,
      plate: catchpocketMaterial,
      chest: upperBody,
      glove: new THREE.MeshStandardMaterial({ color: 0x5b4231, roughness: 0.85 }),
      weapons: { knife: knifeRoot, maula: maulaRoot, lasgun: lasgunRoot, rifle: rifleRoot, launcher: launcherRoot },
    });
    root.add(armState.rig);
    root.userData.armState = armState;

    const shieldVisual = createShieldVisual();
    root.add(shieldVisual.group);

    root.userData.stride = 0;
    root.userData.clothTime = Math.random() * 10;
    root.userData.knifeRoot = knifeRoot;
    root.userData.maulaRoot = maulaRoot;
    root.userData.maulaMuzzle = maulaRoot.userData.muzzle;
    root.userData.lasgunRoot = lasgunRoot;
    root.userData.rifleRoot = rifleRoot;
    root.userData.launcherRoot = launcherRoot;
    root.userData.lasgunMuzzle = lasgunRoot.userData.muzzle;
    root.userData.shieldVisual = shieldVisual;

    // Align visual baseline so boots define y=0 for grounded stance.
    const visualGroundLift = -SOLE;
    for (const child of root.children) {
      child.position.y += visualGroundLift;
    }

    solveFigure(root);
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
    group.add(knife);

    return group;
  }

  return { createPlayer };
}

// Mute team colours on the collar and pack to fit the desert palette.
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
  const pushZ = THREE.MathUtils.clamp(localWindZ * 0.21, -0.45, 0.08);
  const pushX = THREE.MathUtils.clamp(localWindX * (isScarf ? 0.37 : 0.24), -0.65, 0.65);
  // Trail back with movement speed and lift slightly when falling
  const backTrail = (speedFactor * (isScarf ? 0.46 : 0.36)) + THREE.MathUtils.clamp(-vy * 0.035, -0.15, 0.45);
  const waveAmp = (isScarf ? 0.096 : 0.082) * (0.55 + (speedFactor * 0.85));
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
      // Slight vertical lift as the cloth billows backward so length stays natural
      const billowLift = Math.min(0.45, (Math.abs(dz) * 0.28) + (Math.abs(dx) * 0.15)) * v;

      arr[idx] = bx + dx;
      arr[idx + 1] = by + billowLift;
      arr[idx + 2] = Math.min(bz + 0.12, bz + dz);
    }
  }
  posAttr.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

export function bodyCenter(figure, out) {
  out.copy(figure.position).y += 2.56 - 0.8 * figure.userData.crouchAmount;
  return out;
}

// A single stance curve controls the collision capsule, camera and joints.
// Reversing direction mid-step keeps the current height and never overshoots.
export function updateCrouch(figure, active, delta, stayLow = false) {
  const data = figure.userData;
  data.crouching = active;
  if (!active) data.rollPhase = 0;
  data.crouchPhase = THREE.MathUtils.clamp((data.crouchPhase ?? 0) + (active ? 1 : -1) * delta / 0.25, 0, 1);
  // Begin rising on the exit footfall unless crouch is still held.
  if (!stayLow && data.rollPhase > .58) data.crouchPhase = Math.min(data.crouchPhase, (1 - data.rollPhase) / .42);
  data.crouchAmount = THREE.MathUtils.smoothstep(data.crouchPhase, 0, 1);
}

export function animateStride(figure, groundSpeed, grounded, delta, env = null) {
  const data = figure.userData;
  if (!data.legs) return;
  if (data.sailing) {
    groundSpeed = 0;
    grounded = true;
  } else if (data.swimming) {
    grounded = false;
    data.stroke = (data.stroke || 0) + delta * (groundSpeed > 1 ? 5 : 2.4);
  }
  const crouch = data.crouchAmount;
  const roll = rollFold(data.rollPhase);
  const moving = grounded ? THREE.MathUtils.clamp(groundSpeed / 12, 0, 1.45) : 0.2;
  // Each half-cycle is a footfall. Match the planted boot's backwards
  // speed to travel and keep the trail continuous at running speed.
  const stepLength = THREE.MathUtils.lerp(Math.min(4.7, 2.45 + 0.077 * groundSpeed), 2.3, crouch);
  const cadence = Math.min(5.8, groundSpeed / stepLength);
  if (!data.rollPhase) data.stride += delta * Math.PI * cadence;
  const reach = stepLength / Math.PI * Math.min(1, groundSpeed / 6);
  data.strideReach = THREE.MathUtils.damp(data.strideReach ?? 0, reach, 10, delta);
  data.strideAmount = THREE.MathUtils.damp(data.strideAmount ?? 0, moving, 10, delta);
  const swing = Math.sin(data.stride) * 0.53 * data.strideAmount * (1 - 0.5 * crouch);
  // Keep the leading foot from takeoff. Drive that knee up, fold the
  // trailing shin, then reach out for the landing with the other boot.
  const vy = env?.vy ?? data.velocity?.y ?? 0;
  if (data.swimming) {
    data.legs[0].rotation.x = .54 + .38 * Math.sin(data.stroke * 2);
    data.legs[1].rotation.x = .54 - .38 * Math.sin(data.stroke * 2);
    data.kneeFold = 0;
  } else if (grounded) {
    if (data.strideGrounded === false && data.airVy < -5)
      data.landFlex = Math.min(.36, -data.airVy * .014);
    data.legs[0].rotation.x = swing;
    data.legs[1].rotation.x = -swing;
    data.kneeFold = 0;
  } else {
    if (data.strideGrounded !== false) data.leadLeg = swing > 0 ? 1 : 0;
    const lead = data.leadLeg ?? 0;
    const drive = THREE.MathUtils.smoothstep(vy, -13, 13);
    const tuck = 1 - THREE.MathUtils.smoothstep(Math.abs(vy), 1, 19);
    data.kneeFold = .32 * drive + .58 * tuck;
    const front = data.legs[lead].rotation, back = data.legs[1 - lead].rotation;
    front.x = THREE.MathUtils.damp(front.x, .26 - 1.36 * drive - .54 * tuck, 17, delta);
    back.x = THREE.MathUtils.damp(back.x, -.35 + .93 * drive, 15, delta);
  }
  data.airVy = vy;
  data.strideGrounded = grounded;
  data.landFlex = THREE.MathUtils.damp(data.landFlex || 0, 0, 12, delta);

  // Subtle idle breathing, sprint forward lean, and torso counter-twist
  data.clothTime = (data.clothTime ?? 0) + delta;
  const upper = data.upperBody;
  if (upper) {
    const breath = Math.sin(data.clothTime * 2.1) * 0.014 * (1 - Math.min(1, data.strideAmount * 0.7));
    const sprintLean = grounded ? THREE.MathUtils.clamp((groundSpeed - 4) / 26, 0, 0.155) : 0.08;
    const stepBob = grounded ? -(0.042 + Math.cos(2 * data.stride) * 0.059) * data.strideAmount * (1 - 0.65 * crouch) : 0;
    // Sit back over the heels. The ankle targets stay on the ground and
    // the existing two-bone leg solver folds the knees to take up the drop.
    const drop = 1.14 * crouch + data.landFlex * (1 - crouch), back = -0.48 * crouch;
    const lean = THREE.MathUtils.lerp(.5 * crouch, .95, roll);
    const idle = 1 - Math.min(1, data.strideAmount * 2);
    const shift = idle * (0.045 + 0.022 * Math.sin(data.clothTime * 1.27));
    data.pelvis.position.set(shift, HIP_Y - SOLE + stepBob - drop, back);
    data.pelvis.rotation.z = shift * 0.55;
    data.pelvis.rotation.y = swing * 0.105;
    upper.position.set(shift, WAIST_Y - SOLE + breath + stepBob - drop, back);
    upper.rotation.z = -shift * 0.4;
    data.motionLean = THREE.MathUtils.damp(data.motionLean ?? 0, sprintLean, 9, delta);
    upper.rotation.x = data.swimming ? .42 : lean + (1 - crouch) * (1 - roll) * data.motionLean;
    // Move the weapon and hand targets with the shoulders, keeping aim independent of torso pitch.
    data.armState.rig.position.set(0, -SOLE - drop - 1.4 * (1 - Math.cos(lean)), back + 1.4 * Math.sin(lean));
    data.strideTwist = THREE.MathUtils.damp(data.strideTwist ?? 0, -swing * 0.14, 10, delta);
  }

  // Dynamic cloak and trailing shemagh scarf sway
  if (data.cloakMesh || data.scarfTailMesh) {
    const windX = env?.windX ?? 0.92;
    const windZ = env?.windZ ?? 0.39;
    const gust = env?.gust ?? 0.6;
    const vx = env?.vx ?? (data.velocity ? data.velocity.x : 0);
    const vz = env?.vz ?? (data.velocity ? data.velocity.z : 0);

    // Relative airflow in world space: wind blowing past minus player travel velocity
    const relWorldX = (windX * (0.9 + (gust * 1.15))) - (vx * 0.09);
    const relWorldZ = (windZ * (0.9 + (gust * 1.15))) - (vz * 0.09);

    // Rotate relative airflow into the character's local space (+Z forward)
    const yaw = figure.rotation.y || 0;
    const cosY = Math.cos(-yaw);
    const sinY = Math.sin(-yaw);
    _clothWindLocal.set(
      (relWorldX * cosY) + (relWorldZ * sinY),
      (relWorldZ * cosY) - (relWorldX * sinY)
    );

    const speedFactor = THREE.MathUtils.clamp((groundSpeed / 18) + (gust * 0.45), 0.18, 1.85);
    // Gather loose cloth against the pack as the shoulder takes the weight.
    data.cloakMesh?.scale.set(1, 1 - roll * .43, 1 - roll * .63);
    data.scarfTailMesh?.scale.set(1, 1 - roll * .33, 1 - roll * .70);
    updateClothDeform(data.cloakMesh, _clothWindLocal.x, _clothWindLocal.y, speedFactor, vy, data.clothTime, false);
    updateClothDeform(data.scarfTailMesh, _clothWindLocal.x, _clothWindLocal.y, speedFactor, vy, data.clothTime + 0.7, true);
  }
}

// Hand-over-hand pose for a figure on a rock face (legs here; arms.js reads the phase). `rate` is 0 when hanging still and
// 1 at full climbing speed. Call after the walk cycle so it wins while climbing.
export function applyClimbPose(figure, climbing, rate, delta) {
  const data = figure.userData;
  if (!data.legs) return;
  data.climbAmount = THREE.MathUtils.damp(data.climbAmount ?? 0, climbing ? 1 : 0, 10, delta);
  if (data.climbAmount < 0.01) {
    data.climbAmount = 0;
    return;
  }
  data.climbPhase = (data.climbPhase ?? 0) + (delta * 7 * rate);
  const reach = Math.sin(data.climbPhase);
  const amount = data.climbAmount;
  const mix = (from, to) => from + ((to - from) * amount);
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
  knife.position.set(-0.56, -0.14, 0.1);
  knife.rotation.set(0.12, 0, -0.14);

  // Pistol nose-down in a hip holster, butt to the back.
  const maula = new THREE.Group();
  const pistol = createMaulaPistol(true, { flash: false });
  pistol.rotation.z = Math.PI;
  pistol.position.set(0.2, 0.42, 0);
  const holster = new THREE.Group();
  holster.rotation.y = Math.PI / 2;
  holster.add(pistol, part(new THREE.BoxGeometry(0.26, 0.6, 0.23), leather, 0.02, -0.1, 0), part(new THREE.BoxGeometry(0.18, 0.3, 0.19), leather, 0, -0.5, 0));
  maula.add(holster);
  maula.position.set(0.595, -0.06, 0.02);
  maula.rotation.set(0.1, 0, 0.1);

  const lasgun = new THREE.Group();
  const longGun = createLasgun(true);
  longGun.position.y = -1.25;
  lasgun.add(longGun);
  lasgun.position.set(0.05, 0.8, -0.99); // outside the survival pack
  lasgun.rotation.set(-0.1, 0, 0.62);

  const rifle = new THREE.Group();
  const carbine = createRifle(true);
  carbine.position.y = -1.4;
  rifle.add(carbine);
  rifle.position.copy(lasgun.position);
  rifle.rotation.copy(lasgun.rotation);
  const launcher = new THREE.Group();
  launcher.rotation.copy(lasgun.rotation);
  launcher.position.set(.34, .28, -1.25);
  const stowed = { knife, maula, lasgun, rifle, launcher };
  for (const group of Object.values(stowed)) {
    group.visible = false;
    const pivot = group === lasgun || group === rifle || group === launcher ? figure.userData.upperBody : figure.userData.pelvis;
    pivot.add(group);
  }
  return stowed;
}

// Puts the equipped weapon away (or back in the hand). The page's weapon code shows the
// hand models every frame, so while holstered they are hidden again on every call.
export function applyHolster(figure, holstered, equipped, launcherKind) {
  const data = figure.userData;
  if (!data.knifeRoot) return;
  if (holstered) {
    data.knifeRoot.visible = false;
    data.maulaRoot.visible = false;
    data.lasgunRoot.visible = false;
    data.rifleRoot.visible = false;
    data.launcherRoot.visible = false;
  }
  if (equipped === "launcher") {
    if (holstered && !data.stowed) data.stowed = buildStowed(figure);
    setLauncherModel(holstered ? data.stowed.launcher : data.launcherRoot, launcherKind);
  }
  const key = `${holstered ? "stowed" : "drawn"}:${equipped}`;
  if (data.holsterKey === key) return;
  if (!holstered && data.holsterKey === undefined) {
    data.holsterKey = key; // never holstered yet: nothing to undo
    return;
  }
  data.holsterKey = key;
  if (!data.stowed) data.stowed = buildStowed(figure);
  const hand = data.armState.weapons;
  for (const name of Object.keys(hand)) {
    hand[name].visible = !holstered && equipped === name;
    data.stowed[name].visible = holstered && equipped === name;
  }
}
