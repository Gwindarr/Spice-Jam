// The Sandcomb: this game's own spice harvester. A twin-pontoon raft that rolls over the
// dunes on drums and rakes the sand ahead of it with a wide comb. Front is +Z.
// Zero-dependency ES module for Three.js: createSandcomb(THREE).

export const SANDCOMB = { length: 58, width: 34, deck: 8.6, top: 24 };

export function createSandcomb(THREE) {
  const group = new THREE.Group();
  group.name = "Sandcomb";
  const body = new THREE.Group();
  group.add(body);

  const paint = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.18, ...extra });
  const hull = paint(0x6f8f8a);          // sun-bleached sea green
  const slate = paint(0x45565a);
  const band = paint(0xd09a2e);          // ochre warning bands
  const iron = paint(0x2e2a26, { roughness: 0.6, metalness: 0.5 });
  const copper = paint(0xa86a3c, { roughness: 0.55, metalness: 0.55 });
  const glass = paint(0x2a1f14, { emissive: 0xffb45a, emissiveIntensity: 0.55, roughness: 0.3 });

  // Everything added with solid() can be stood on and bumped into. Each is a direct child of
  // the body, so its own matrix places it in the hull.
  const hullMeshes = [];
  function solid(geometry, material, x, y, z, rx = 0, ry = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0);
    mesh.castShadow = mesh.receiveShadow = true;
    body.add(mesh);
    hullMeshes.push(mesh);
    return mesh;
  }
  function trim(geometry, material, x, y, z, parent = body) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // Pontoons and the drums they ride on.
  const drums = [];
  for (const side of [-1, 1]) {
    const x = side * 12;
    solid(box(9, 5.2, 50), slate, x, 5.4, 0);
    solid(box(9.2, 1, 50.2), band, x, 8.3, 0);
    // Raked bow and stern so the pontoon reads as a hull, not a brick.
    solid(box(9, 5.2, 7), slate, x, 6.6, 27.4, -0.5);
    solid(box(9, 5.2, 7), slate, x, 6.6, -27.4, 0.5);
    for (const z of [-17, 0, 17]) {
      const drum = trim(new THREE.CylinderGeometry(4.1, 4.1, 8.4, 18), iron, x, 4.1, z);
      drum.rotation.z = Math.PI / 2;
      for (let i = 0; i < 9; i++) {
        const cleat = trim(box(8.6, 0.5, 0.9), band, 0, 0, 0, drum);
        const a = i / 9 * Math.PI * 2;
        cleat.position.set(Math.cos(a) * 4.2, 0, Math.sin(a) * 4.2);
        cleat.rotation.set(0, -a, Math.PI / 2);
      }
      drums.push(drum);
    }
  }

  // Bridge deck between the pontoons, with a ramp up from the sand at the stern.
  solid(box(15.2, 1.2, 42), hull, 0, 8, 0);
  const rampLength = 19;
  const rampAngle = Math.asin(8.2 / rampLength);
  solid(box(8, 0.8, rampLength), slate, 0, 4.2, -21 - Math.cos(rampAngle) * rampLength / 2 + 0.6, -rampAngle);
  for (const side of [-1, 1]) trim(box(0.4, 1.1, rampLength), band, side * 4, 4.9, -21 - Math.cos(rampAngle) * rampLength / 2 + 0.6).rotation.x = -rampAngle;

  // Wheelhouse: a six-sided drum with a lit window band, off to port.
  solid(new THREE.CylinderGeometry(4.2, 4.8, 6.4, 6), hull, -4.4, 11.8, 13);
  trim(new THREE.CylinderGeometry(4.5, 4.5, 1.5, 6), glass, -4.4, 12.6, 13);
  trim(new THREE.CylinderGeometry(4.9, 4.2, 0.9, 6), band, -4.4, 15.3, 13);
  trim(new THREE.CylinderGeometry(0.12, 0.12, 7, 5), iron, -6.4, 19, 12);

  // Three copper hoppers that fill with spice, astern.
  const hoppers = [];
  for (const [x, z] of [[-4.2, -8], [4.2, -8], [0, -15.2]]) {
    solid(new THREE.CylinderGeometry(3.5, 3.1, 9.4, 14), copper, x, 13.3, z);
    trim(new THREE.SphereGeometry(3.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), copper, x, 18, z);
    trim(new THREE.TorusGeometry(3.45, 0.22, 6, 20), iron, x, 15, z).rotation.x = Math.PI / 2;
    // The fill level shows through a sight glass that glows as it rises.
    const gauge = trim(box(0.5, 1, 0.3), glass.clone(), x, 9.2, z + 3.4);
    hoppers.push(gauge);
  }

  // Exhaust stack to starboard.
  solid(new THREE.CylinderGeometry(0.9, 1.3, 15, 10), iron, 5.6, 16.1, 12);
  trim(new THREE.CylinderGeometry(1.25, 0.9, 1.4, 10), band, 5.6, 23.4, 12);

  // The comb: a boom across the bow carrying tines that rake the sand, and a paddle drum
  // behind it that throws what they loosen onto the conveyor.
  const comb = new THREE.Group();
  comb.position.set(0, 6.2, 29);
  body.add(comb);
  trim(box(34, 1.3, 1.6), iron, 0, 0, 0, comb);
  for (const side of [-1, 1]) trim(box(1.2, 1.2, 9), slate, side * 12, 0.6, -4, comb);
  const tines = [];
  for (let i = 0; i < 15; i++) {
    const tine = new THREE.Group();
    tine.position.set(-15.4 + i * 2.2, 0, 0.4);
    const shank = trim(box(0.42, 6.4, 0.5), band, 0, -3, 0.9, tine);
    shank.rotation.x = -0.3;
    trim(box(0.6, 0.6, 2), iron, 0, -6, 2.4, tine);
    comb.add(tine);
    tines.push(tine);
  }
  const paddle = new THREE.Group();
  paddle.position.set(0, 4.4, 24.6);
  body.add(paddle);
  trim(new THREE.CylinderGeometry(1, 1, 14.6, 10), iron, 0, 0, 0, paddle).rotation.z = Math.PI / 2;
  for (let i = 0; i < 6; i++) {
    const blade = trim(box(14.4, 0.3, 2.6), copper, 0, 0, 0, paddle);
    const a = i / 6 * Math.PI * 2;
    blade.position.set(0, Math.cos(a) * 1.9, Math.sin(a) * 1.9);
    blade.rotation.x = a;
  }
  // Conveyor from the paddle up to the hoppers.
  const belt = trim(box(4.4, 0.9, 26), slate, 0, 13.2, 6.4);
  belt.rotation.x = 0.32;

  // Dust from the stack and the comb: a few soft puffs that are recycled.
  const puffMaterial = new THREE.MeshBasicMaterial({ color: 0xe0a25c, transparent: true, opacity: 0.4, depthWrite: false });
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), puffMaterial.clone());
    puff.userData = { age: i / 14, stack: i < 6 };
    group.add(puff);
    puffs.push(puff);
  }

  let roll = 0, time = 0;
  // speed: metres a second along the bow. working: 0..1 how hard the comb is raking.
  // fill: 0..1 how full the hoppers are.
  function update(dt, { speed = 0, working = 0, fill = 0 } = {}) {
    time += dt;
    roll += speed * dt / 4.1;
    for (const drum of drums) drum.rotation.x = roll;
    paddle.rotation.x -= (0.6 + 5 * working) * dt;
    comb.position.y = 6.2 - 1.6 * working;
    tines.forEach((tine, i) => { tine.rotation.x = working * 0.28 * Math.sin(time * 5 + i * 0.9); });
    hoppers.forEach((gauge, i) => {
      const level = Math.min(1, Math.max(0, fill * 3 - i));
      gauge.scale.y = 0.4 + 6.6 * level;
      gauge.position.y = 9.2 + 3.3 * level;
      gauge.material.emissiveIntensity = 0.25 + 1.2 * level;
    });
    for (const puff of puffs) {
      const data = puff.userData;
      data.age += dt * (data.stack ? 0.35 : 0.8);
      if (data.age > 1) {
        data.age = 0;
        data.x = (Math.random() - 0.5) * (data.stack ? 1 : 30);
      }
      const a = data.age;
      if (data.stack) puff.position.set(5.6 + (data.x || 0) + a * 3, 24 + a * 16, 12 - a * 10);
      else puff.position.set(data.x || 0, 1 + a * 5, 31 + a * 4);
      puff.scale.setScalar(data.stack ? 1.2 + a * 5 : (1 + a * 4) * working);
      puff.material.opacity = (data.stack ? 0.34 : 0.5 * working) * (1 - a);
      puff.visible = puff.material.opacity > 0.01;
    }
  }

  function dispose() {
    group.traverse((node) => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }

  update(0);
  return { group, body, update, dispose, hullMeshes };
}
