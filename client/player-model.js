// Player figure for Spice Jam: the body, cloak and crysknife, plus the walk cycle. Arms are in
// arms.js and the guns in weapon-models.js. Rendering only. The page supplies its config,
// scene and shield builder, so this file has no hidden dependencies.
import * as THREE from "three";
import { createArms, solveArms } from "./arms.js";
import { createLasgun, createMaulaPistol } from "./weapon-models.js";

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

    const underSuitMaterial = new THREE.MeshStandardMaterial({ color: 0x353b41, roughness: 0.9 });
    const clothMaterial = new THREE.MeshStandardMaterial({ color: 0x4f7f88, roughness: 0.95, side: THREE.DoubleSide });
    const armorMaterial = new THREE.MeshStandardMaterial({
      color: 0xcfc0a0,
      roughness: 0.72,
      metalness: 0.1,
      flatShading: true,
    });
    const trimMaterial = new THREE.MeshStandardMaterial({
      color: 0x40464c,
      roughness: 0.58,
      metalness: 0.2,
      flatShading: true,
    });
    const skinMaterial = new THREE.MeshLambertMaterial({ color: 0xe4b08f, flatShading: true });
  	      const visorMaterial = new THREE.MeshStandardMaterial({
  	        color: 0x9dd7e8,
  	        emissive: 0x2a4f5d,
  	        emissiveIntensity: 0.2,
  	        roughness: 0.18,
  	        metalness: 0.18,
  	        flatShading: true,
  	      });
  	      const eyeMaterial = new THREE.MeshStandardMaterial({
  	        color: 0x9ad6ff,
  	        emissive: 0x57b3ff,
  	        emissiveIntensity: 1.05,
  	        roughness: 0.08,
  	        metalness: 0.34,
  	        flatShading: true,
  	      });

    // Torso: broad at the shoulders, narrow at the waist, flattened front to back.
    const torso = makeMesh(new THREE.CylinderGeometry(0.8, 0.5, 1.7, 14, 3), underSuitMaterial);
    torso.position.y = 2.42;
    torso.scale.set(1, 1, 0.62);
    root.add(torso);

    const hips = makeMesh(new THREE.CylinderGeometry(0.5, 0.56, 0.62, 12), underSuitMaterial);
    hips.position.y = 1.36;
    hips.scale.set(1, 1, 0.72);
    root.add(hips);

    const chestPlate = makeMesh(
      new THREE.CylinderGeometry(0.74, 0.56, 1.12, 10, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
      armorMaterial
    );
    chestPlate.position.set(0, 2.62, 0.06);
    chestPlate.scale.set(1, 1, 0.74);
    root.add(chestPlate);

    // Cloak: hangs from the shoulders down the back and flares toward the knees.
    const cloak = makeMesh(
      new THREE.CylinderGeometry(0.72, 1.22, 2.9, 14, 5, true, Math.PI * 0.58, Math.PI * 0.84),
      clothMaterial
    );
    cloak.position.set(0, 1.92, 0.1);
    cloak.rotation.x = -0.09;
    root.add(cloak);

    // Cowl over the shoulders.
    const cowl = makeMesh(new THREE.CylinderGeometry(0.4, 0.86, 0.64, 18, 1, true), clothMaterial);
    cowl.position.y = 3.31;
    cowl.scale.set(1, 1, 0.94);
    root.add(cowl);

    const utilityBelt = makeMesh(
      new THREE.TorusGeometry(0.66, 0.11, 6, 16),
      trimMaterial
    );
    utilityBelt.position.y = 1.38;
    utilityBelt.rotation.x = Math.PI / 2;
    utilityBelt.scale.set(0.8, 0.56, 1.5); // snug band, not a hoop
    root.add(utilityBelt);

    const pack = makeMesh(
      new THREE.BoxGeometry(0.66, 1.02, 0.34),
      armorMaterial
    );
    pack.position.set(0, 2.3, -0.42);
    root.add(pack);

    const packCap = makeMesh(
      new THREE.CylinderGeometry(0.23, 0.27, 0.56, 8),
      trimMaterial
    );
    packCap.position.set(0, 2.62, -0.5);
    packCap.rotation.x = Math.PI / 2;
    root.add(packCap);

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
    const cargoCellGeo = new THREE.BoxGeometry(0.2, 0.5, 0.13);
    for (const x of [-0.27, 0.27]) {
      const cell = makeMesh(cargoCellGeo, spiceCargoMat);
      cell.position.x = x;
      spiceCargo.add(cell);
    }
    const cargoTop = makeMesh(new THREE.BoxGeometry(0.6, 0.16, 0.13), spiceCargoMat);
    cargoTop.position.y = 0.32;
    spiceCargo.add(cargoTop);
    spiceCargo.position.set(0, 2.68, -0.86);
    spiceCargo.visible = false;
    root.add(spiceCargo);

    const spiceGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffb12d,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const spiceGlow = new THREE.Mesh(new THREE.SphereGeometry(0.52, 8, 6), spiceGlowMat);
    spiceGlow.position.set(0, 2.72, -0.88);
    spiceGlow.scale.set(1.08, 0.9, 0.42);
    spiceGlow.visible = false;
    root.add(spiceGlow);

    root.userData.spiceCargoMesh = spiceCargo;
    root.userData.spiceCargoMat = spiceCargoMat;
    root.userData.spiceGlowMesh = spiceGlow;
    root.userData.spiceGlowMat = spiceGlowMat;

    const neckSeal = makeMesh(
      new THREE.CylinderGeometry(0.42, 0.47, 0.28, 18),
      clothMaterial
    );
    neckSeal.position.y = 3.5;
    root.add(neckSeal);

    const head = makeMesh(
      new THREE.SphereGeometry(0.46, 16, 14),
      skinMaterial
    );
    head.position.y = 4.02;
    root.add(head);

    const hood = makeMesh(
      new THREE.SphereGeometry(0.58, 16, 14),
      clothMaterial
    );
    hood.position.set(0, 4.1, -0.05);
    hood.scale.set(1.0, 1.1, 1.08);
    root.add(hood);

    const visor = makeMesh(
      new THREE.CylinderGeometry(0.28, 0.31, 0.16, 10),
      visorMaterial
    );
    visor.position.set(0, 4.04, 0.44);
    visor.rotation.x = Math.PI / 2;
    root.add(visor);

    const respirator = makeMesh(
      new THREE.BoxGeometry(0.46, 0.24, 0.2),
      trimMaterial
    );
    respirator.position.set(0, 3.8, 0.46);
    root.add(respirator);

  		      const leftLens = makeMesh(
  		        new THREE.SphereGeometry(0.1, 10, 10),
  		        eyeMaterial
  		      );
  		      leftLens.position.set(-0.17, 4.04, 0.54);
  		      root.add(leftLens);

  		      const rightLens = makeMesh(
  		        new THREE.SphereGeometry(0.1, 10, 10),
  		        eyeMaterial
  		      );
  		      rightLens.position.set(0.17, 4.04, 0.54);
  		      root.add(rightLens);
  	      root.userData.eyeMaterial = eyeMaterial;

    const headAnchor = new THREE.Object3D();
    headAnchor.position.y = 4.16;
    root.add(headAnchor);
    root.userData.headAnchor = headAnchor;

    root.userData.legs = [];
    const addLeg = (side) => {
      const legGroup = new THREE.Group();
      root.userData.legs.push(legGroup);
      legGroup.position.set(side * 0.34, 1.18, 0.02);
      root.add(legGroup);

      const thigh = makeMesh(
        new THREE.CapsuleGeometry(0.25, 0.76, 4, 8),
        clothMaterial
      );
      thigh.position.y = -0.12;
      legGroup.add(thigh);

      const shin = makeMesh(
        new THREE.CapsuleGeometry(0.2, 0.74, 4, 8),
        underSuitMaterial
      );
      shin.position.y = -1.04;
      legGroup.add(shin);

      const boot = makeMesh(
        new THREE.BoxGeometry(0.34, 0.24, 0.54),
        trimMaterial
      );
      boot.position.set(0, -1.62, 0.08);
      legGroup.add(boot);
    };
    addLeg(-1);
    addLeg(1);

    const knifeRoot = createCrysknife();
    const maulaRoot = createMaulaPistol(CONFIG.shadowEnabled);
    const lasgunRoot = createLasgun(CONFIG.shadowEnabled);
    maulaRoot.visible = false;
    lasgunRoot.visible = false;
    // Everything above the waist except the head turns with the shoulders.
    const chest = new THREE.Group();
    chest.add(torso, chestPlate, cloak, cowl, pack, packCap, spiceCargo, spiceGlow);
    root.add(chest);
    const armState = createArms({
      makeMesh,
      sleeve: clothMaterial,
      forearm: underSuitMaterial,
      plate: armorMaterial,
      trim: trimMaterial,
      chest,
      glove: new THREE.MeshStandardMaterial({ color: 0x5b4231, roughness: 0.85 }),
      weapons: { knife: knifeRoot, maula: maulaRoot, lasgun: lasgunRoot },
    });
    root.add(armState.rig);
    root.userData.armState = armState;
    root.userData.suitMaterial = underSuitMaterial;

    const shieldVisual = createShieldVisual();
    root.add(shieldVisual.group);

    root.userData.stride = 0;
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

    solveArms(root);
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

export function animateStride(figure, groundSpeed, grounded, delta) {
  const data = figure.userData;
  if (!data.legs) return;
  const moving = grounded ? THREE.MathUtils.clamp(groundSpeed / 12, 0, 1.4) : 0.25;
  data.stride += delta * (2.5 + (groundSpeed * 0.42)) * Math.min(1, moving * 4);
  data.strideAmount = THREE.MathUtils.damp(data.strideAmount ?? 0, moving, 10, delta);
  const swing = Math.sin(data.stride) * 0.62 * data.strideAmount;
  data.legs[0].rotation.x = swing;
  data.legs[1].rotation.x = -swing;
}

// Whoever is on the worm stands braced with a hand on the reins.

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
  knife.position.set(-0.56, 1.12, 0.1);
  knife.rotation.set(0.12, 0, -0.14);

  // Pistol nose-down in a hip holster, butt to the back.
  const maula = new THREE.Group();
  const pistol = createMaulaPistol(true, { light: false });
  pistol.rotation.z = Math.PI;
  pistol.position.set(0.2, 0.42, 0);
  const holster = new THREE.Group();
  holster.rotation.y = Math.PI / 2;
  holster.add(pistol, part(new THREE.BoxGeometry(0.26, 0.6, 0.23), leather, 0.02, -0.1, 0), part(new THREE.BoxGeometry(0.18, 0.3, 0.19), leather, 0, -0.5, 0));
  maula.add(holster);
  maula.position.set(0.62, 1.2, 0.02);
  maula.rotation.set(0.1, 0, 0.1);

  const lasgun = new THREE.Group();
  const longGun = createLasgun(true);
  longGun.position.y = -1.25;
  lasgun.add(longGun);
  lasgun.position.set(0.05, 2.35, -1.02); // outside the cloak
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
