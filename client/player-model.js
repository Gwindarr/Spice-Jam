// Player figure and hand weapons for Spice Jam: the body, cloak, crysknife, dart pistol
// and lasgun models, plus the walk cycle. Rendering only. The page supplies its config,
// scene and shield builder, so this file has no hidden dependencies.
import * as THREE from "three";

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

    for (const side of [-1, 1]) {
      const shoulder = makeMesh(new THREE.SphereGeometry(0.34, 12, 10), armorMaterial);
      shoulder.position.set(side * 0.82, 3.2, 0.06);
      shoulder.scale.set(1.1, 0.8, 1);
      root.add(shoulder);
    }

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
    const cowl = makeMesh(new THREE.CylinderGeometry(0.42, 0.96, 0.62, 14, 1, true), clothMaterial);
    cowl.position.y = 3.34;
    cowl.scale.set(1, 1, 0.78);
    root.add(cowl);

    const chestHarness = makeMesh(
      new THREE.TorusGeometry(0.72, 0.08, 6, 18),
      trimMaterial
    );
    chestHarness.position.set(0, 2.56, 0.02);
    chestHarness.scale.set(1, 0.56, 0.84);
    chestHarness.rotation.x = Math.PI / 2;
    root.add(chestHarness);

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
      new THREE.CylinderGeometry(0.44, 0.5, 0.28, 10),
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

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(0.88, 3.32, 0.26);
    leftArmPivot.rotation.set(0.04, -0.1, -0.28);
    root.add(leftArmPivot);

    const leftArm = makeMesh(
      new THREE.CapsuleGeometry(0.17, 1.86, 4, 8),
      clothMaterial
    );
    leftArm.position.set(0, -1.10, 0);
    leftArmPivot.add(leftArm);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(-0.9, 3.36, 0.32);
    rightArmPivot.rotation.set(0.24, 0.12, 0.58);
    root.add(rightArmPivot);

    // Right arm reaches from shoulder pivot toward the weapon hand position.
    // Using the knife position as the canonical hand point — the maula and
    // lasgun sit slightly closer in but share the same general direction.
    const rightHandTarget = new THREE.Vector3(-0.9, -1.08, 0.46);
    const rightArmRadius = 0.18;
    const rightArmLen = rightHandTarget.length();
    const rightArm = makeMesh(
      new THREE.CapsuleGeometry(rightArmRadius, Math.max(0.05, rightArmLen - 2 * rightArmRadius), 4, 8),
      clothMaterial
    );
    const rightArmDir = rightHandTarget.clone().normalize();
    rightArm.position.copy(rightArmDir).multiplyScalar(rightArmLen / 2);
    rightArm.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), rightArmDir);
    rightArmPivot.add(rightArm);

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

export function animateStride(figure, groundSpeed, grounded, delta) {
  const data = figure.userData;
  if (!data.legs) return;
  const moving = grounded ? THREE.MathUtils.clamp(groundSpeed / 12, 0, 1.4) : 0.25;
  data.stride += delta * (2.5 + (groundSpeed * 0.42)) * Math.min(1, moving * 4);
  data.strideAmount = THREE.MathUtils.damp(data.strideAmount ?? 0, moving, 10, delta);
  const swing = Math.sin(data.stride) * 0.62 * data.strideAmount;
  data.legs[0].rotation.x = swing;
  data.legs[1].rotation.x = -swing;
  data.leftArmPivot.rotation.x = 0.04 + (swing * 0.7);
}

// Whoever is on the worm stands braced with a hand on the reins.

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
  knife.position.set(-0.56, 1.12, 0.1);
  knife.rotation.set(0.12, 0, -0.14);

  const maula = new THREE.Group();
  maula.add(part(new THREE.BoxGeometry(0.17, 0.44, 0.27), leather, 0, 0, 0));
  maula.add(part(new THREE.BoxGeometry(0.11, 0.24, 0.13), metal, 0, 0.3, -0.05));
  maula.position.set(0.56, 1.16, 0.08);
  maula.rotation.set(0.1, 0, 0.14);

  const lasgun = new THREE.Group();
  lasgun.add(part(new THREE.BoxGeometry(0.13, 1.7, 0.15), metal, 0, 0, 0));
  lasgun.add(part(new THREE.BoxGeometry(0.17, 0.5, 0.2), leather, 0, -0.78, 0));
  lasgun.add(part(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 6), metal, 0, 1.05, 0));
  lasgun.position.set(0.05, 2.45, -1.02); // outside the cloak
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
