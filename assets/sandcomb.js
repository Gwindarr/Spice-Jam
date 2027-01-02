// The Sandcomb: this game's own spice harvester. A twin-pontoon raft that rolls over the
// dunes on drums and rakes the sand ahead of it with a wide comb. Front is +Z.
// Zero-dependency ES module for Three.js: createSandcomb(THREE).

export const SANDCOMB = { length: 58, width: 34, deck: 8.6, top: 16 };

export function createSandcomb(THREE) {
  const group = new THREE.Group();
  group.name = "Sandcomb";
  const body = new THREE.Group();
  group.add(body);

  const paint = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.18, ...extra });
  const hull = paint(0x987348);          // sand-scoured bronze
  const slate = paint(0x50483d);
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

  // Recessed rolling gear between the crawler belts and layered armored skirts.
  const drums = [];
  const runningLight = paint(0x5a200d, { emissive: 0xff4510, emissiveIntensity: 1.8 });
  const workLight = paint(0xffdfaa, { emissive: 0xffdd99, emissiveIntensity: 2 });
  solid(box(15, 4, 40), iron, 0, 5, 0);
  for (const side of [-1, 1]) {
    const x = side * 12;
    solid(box(9, 4.8, 55), slate, x, 5.9, 0);
    solid(box(9.2, .55, 56), hull, x, 8.4, 0);
    trim(box(8.5, 1, 52), iron, x, .55, 0);
    for (const end of [-1, 1]) {
      solid(box(9, 4, 4), hull, x, 5.9, end*27, -end*.35);
      trim(box(6.6, 1.1, .45), iron, x, 6.3, end*29.2);
      for (const offset of [-2.2, 2.2]) trim(box(1.4,.45,.5), end < 0 ? runningLight : workLight, x+offset, 6.3, end*29.45);
    }
    for (let z = -24; z <= 24; z += 8) {
      const wheel = trim(new THREE.CylinderGeometry(3.55,3.55,8,14), iron, x,3.55,z);
      wheel.rotation.z = Math.PI/2;
      trim(new THREE.CylinderGeometry(2.4,2.4,.45,10), slate, 0,-side*4,0,wheel);
      trim(box(.55,.4,3.8), copper, 0,-side*4.3,0,wheel);
      drums.push(wheel);
      trim(box(.55,3.8,7.65),hull,side*16.5,6.45,z).rotation.z = side*.14;
      trim(box(.3,.38,6.3),band,side*16.92,5.3,z);
      trim(box(7,.3,6.9),slate,x,8.78,z);
    }
    for (let z = -24; z <= 24; z += 2) trim(box(8.8,.6,.85),slate,x,.32,z);
    for (let i = 0; i < 7; i++) trim(box(6.9,.22,.6),iron,x,8.96,-24+i*1.12);
  }

  // Bridge deck between the pontoons, with a ramp up from the sand at the stern.
  solid(box(15.2, 1.2, 42), hull, 0, 8, 0);
  const rampLength = 19;
  const rampAngle = Math.asin(8.2 / rampLength);
  solid(box(8, 0.8, rampLength), slate, 0, 4.2, -21 - Math.cos(rampAngle) * rampLength / 2 + 0.6, -rampAngle);
  for (const side of [-1, 1]) trim(box(0.4, 1.1, rampLength), band, side * 4, 4.9, -21 - Math.cos(rampAngle) * rampLength / 2 + 0.6).rotation.x = -rampAngle;

  // Recessed wraparound cab, a pair of baffled side vents and armored cargo bays.
  solid(box(8.4,5.8,8.8), hull, -4,11.5,13);
  trim(box(8.8,1.3,9.2), glass, -4,13.2,13);
  trim(box(9.4,.75,9.8), slate, -4,14.45,13);
  for (const x of [-8,-6,-2,0]) trim(box(.32,1.6,9.4),iron,x,13.2,13);
  const hoppers = [];
  for (const z of [-4,-10,-16]) {
    solid(box(15,4.8,5.8),hull,0,11,z);
    trim(box(15.6,.6,5.95),iron,0,13.4,z);
    trim(box(14,.8,5.2),slate,0,14,z);
    for (const x of [-6,-3,3,6]) trim(box(.42,5.7,6.1),copper,x,11.6,z);
    const gauge = trim(box(3,.34,.25),glass.clone(),0,11,z-3);
    hoppers.push(gauge);
  }
  for (const side of [-1,1]) {
    const x = side*10;
    trim(box(3.4,2.5,8),slate,x,10,2);
    for(let i=0;i<6;i++) trim(box(3,.42,.55),iron,x,11.4,i-1);
    for(let i=0;i<3;i++) trim(box(1.2,.36,1),runningLight,side*(10+i*1.8),8.7,-27);
  }
  // Crossbars are mounted on the upper face, parallel to the ramp.
  for (let i=0;i<12;i++) {
    const offset = i*1.55 - 8.5;
    trim(box(7.5,.14,.32),iron,0,4.68+offset*Math.sin(rampAngle),
      -20.4+(offset-rampLength/2)*Math.cos(rampAngle)).rotation.x = -rampAngle;
  }
  for (const side of [-1,1]) {
    trim(box(2.9,3.8,.32),slate,side*4.5,11,-19.1);
    for (let j=0;j<5;j++) trim(box(2.5,.22,.35),iron,side*4.5,10+j*.55,-19.3);
    trim(box(2.8,.32,.5),workLight,side*4.5,13,-19.3);
    for (let j=0;j<6;j++) trim(box(.28,2.4,.7),iron,side*16.9,6.8,-20+j*8).rotation.z = side*.14;
  }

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
  const belt = trim(box(4.4, 0.9, 26), slate, 0, 10.6, 6.4);
  belt.rotation.x = 0.22;

  // Feathered dust and exhaust. Fade the edges into the air, even at night.
  const pixels = new Uint8Array(32*32*4);
  for (let i=0;i<1024;i++) {
    const radius = Math.hypot(i%32-15.5, Math.floor(i/32)-15.5)/16;
    pixels.set([255,255,255,255*Math.max(0,1-radius*radius)**3], i*4);
  }
  const mist = new THREE.DataTexture(pixels,32,32);
  mist.magFilter = THREE.LinearFilter;
  mist.needsUpdate = true;
  const puffs = Array.from({length:24}, (_,i) => {
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map:mist, color:i<12 ? 0x514941 : 0xb7976e, transparent:true, depthWrite:false }));
    puff.userData = { age:i%12/12, stack:i<12, side:i%2 ? 1 : -1, x:i-12 };
    group.add(puff);
    return puff;
  });

  let roll = 0, time = 0;
  // speed: metres a second along the bow. working: 0..1 how hard the comb is raking.
  // fill: 0..1 how full the hoppers are.
  function update(dt, { speed = 0, working = 0, fill = 0, damage = 0 } = {}) {
    time += dt;
    roll += speed * dt / 3.55;
    for (const drum of drums) drum.rotation.x = roll;
    paddle.rotation.x -= (0.6 + 5 * working) * dt;
    comb.position.y = 6.2 - 1.6 * working;
    tines.forEach((tine, i) => { tine.rotation.x = working * 0.28 * Math.sin(time * 5 + i * 0.9); });
    hoppers.forEach((gauge, i) => {
      const level = Math.min(1, Math.max(0, fill * 3 - i));
      gauge.scale.x = .2 + level;
      gauge.position.y = 10.8;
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
      if (data.stack) puff.position.set(data.side*10 + a*4, 11.6+a*(4+damage*9), 2-a*12);
      else puff.position.set(data.x, 1+a*3, 31+a*4);
      puff.scale.setScalar(4 + a*10);
      puff.material.opacity = Math.sin(a*Math.PI) * (data.stack ? .10 + damage*.56 : .42*working);
      puff.visible = puff.material.opacity > 0.01;
    }
  }

  function dispose() {
    mist.dispose();
    group.traverse((node) => {
      node.geometry?.dispose();
      node.material?.dispose();
    });
  }

  update(0);
  return { group, body, update, dispose, hullMeshes };
}
