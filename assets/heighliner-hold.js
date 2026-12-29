// The Heighliner's cargo hold: racked House frigates, gantries, landing berths and,
// at the far end, the Navigator's sealed tank. Built with the hull's own kit, in the
// ship's frame (x to starboard, y up, z toward the bow).

export function buildHold(THREE, { cfg, mats, box, drum, put, random, between, track, group, deckY, bayTop, softTexture }) {
  const HW = cfg.deckHalfWidth, HL = cfg.deckHalfLength;   // 110, 420
  const ROOF = deckY + cfg.holdHeight;                     // the hold's ceiling
  const bay = cfg.bay;
  const bayZ0 = bay.z - bay.halfWidth, bayZ1 = bay.z + bay.halfWidth;
  const midY = (deckY + ROOF) / 2, high = cfg.holdHeight;

  // ── Shell: deck, ceiling and walls, open only at the bay tunnel ──────
  box(0, deckY - 3, 0, 2 * HW + 12, 6, 2 * HL + 12, mats.deck, { tile: 16 });
  box(0, ROOF + 3, 0, 2 * HW + 12, 6, 2 * HL + 12, mats.wall);
  for (const z of [-HL - 3, HL + 3]) box(0, midY, z, 2 * HW + 12, high, 6, mats.wall);
  for (const side of [-1, 1]) {
    const x = side * (HW + 3);
    if (side !== bay.side) {
      box(x, midY, 0, 6, high, 2 * HL, mats.wall);
      continue;
    }
    box(x, midY, (-HL + bayZ0) / 2, 6, high, bayZ0 + HL, mats.wall);
    box(x, midY, (bayZ1 + HL) / 2, 6, high, HL - bayZ1, mats.wall);
    box(x, (bayTop + ROOF) / 2, bay.z, 6, ROOF - bayTop, 2 * bay.halfWidth, mats.wall);
  }
  // Frames up the walls and across the ceiling, and two rows of roof lights.
  for (let z = -HL + 30; z < HL; z += 60) {
    for (const side of [-1, 1]) {
      if (side === bay.side && z > bayZ0 - 6 && z < bayZ1 + 6) continue;
      box(side * (HW - 1.5), midY, z, 3, high, 5, mats.rib);
    }
    box(0, ROOF - 2, z, 2 * HW, 4, 5, mats.rib);
    for (const x of [-32, 32]) box(x, ROOF - 0.4, z + 30, 5, 0.8, 34, mats.strip, { solid: false });
  }
  for (const side of [-1, 1]) box(side * 46, deckY + 0.04, 0, 0.8, 0.08, 2 * HL - 20, mats.amber, { solid: false });

  // ── Frigates in racks, three tiers high along both walls ─────────────
  const hulls = [mats.shipA, mats.shipB, mats.shipC], colours = [mats.green, mats.red, mats.ochre];
  function frigate(x, y, z, facing, scale, hull, colour) {
    const s = scale, at = (dx, dy, dz) => [x + dx * s, y + dy * s, z + dz * s * facing];
    const part = (dx, dy, dz, w, h, d, material, options) => {
      const [px, py, pz] = at(dx, dy, dz);
      return box(px, py, pz, w * s, h * s, d * s, material, options);
    };
    const fore = v => v.z * facing > 0;
    // The main hull: flared at the waterline, narrowing to the spine above and the keel below.
    part(0, 8, -8, 24, 14, 84, hull, { shape: v => { v.x *= v.y > 0 ? 0.55 : 0.8; } });
    // A long bow drawn down to a point.
    part(0, 8, 56, 24, 14, 44, hull, {
      shape: v => {
        v.x *= v.y > 0 ? 0.55 : 0.8;
        if (fore(v)) { v.x *= 0.08; v.y = v.y * 0.25 - 1.5 * s; }
      },
    });
    // Superstructure stepping up toward the stern, with a bridge and a mast.
    part(0, 17, -18, 11, 4.5, 50, hull, { shape: v => { if (v.y > 0) v.x *= 0.7; } });
    part(0, 21, -30, 7.5, 4, 20, mats.dark, { shape: v => { if (fore(v) && v.y > 0) v.z -= 4 * s * facing; } });
    part(0, 26, -36, 0.5, 7, 0.5, mats.rib, { solid: false });
    // Engine block, bells and a pair of raked fins.
    part(0, 9, -56, 26, 16, 14, mats.dark);
    for (const dx of [-8, 0, 8]) {
      const [px, py, pz] = at(dx, 9, -66);
      drum(px, py, pz, 3.6 * s, 7 * s, mats.rib, { along: "z", sides: 12, top: 2.6 * s });
    }
    for (const side of [-1, 1]) {
      part(side * 13.5, 7, -14, 3.5, 6, 46, mats.dark);
      part(side * 10.2, 12.2, -6, 0.4, 1.6, 76, colour, { solid: false });
      part(side * 12, 19, -54, 0.8, 12, 14, hull, {
        shape: v => { if (v.y > 0) { v.z -= 6 * s * facing; v.x += side * 3 * s; } },
      });
    }
    part(0, 0.5, -10, 3, 2, 70, mats.dark); // keel
    for (const dz of [-34, 26]) part(0, -1.5, dz, 28, 3, 5, mats.rib); // cradle saddles
  }
  const TIERS = [deckY + 3, deckY + 48, deckY + 93];
  const slots = side => (side === bay.side ? [-300, -150, 0, 300] : [-300, -150, 0, 150, 300]);
  for (const side of [-1, 1]) {
    const x = side * 80;
    for (const z of slots(side)) {
      TIERS.forEach((y, tier) => {
        if (random() < 0.12 && tier) return; // an empty berth here and there
        frigate(x, y, z, random() < 0.5 ? 1 : -1, between(0.86, 1), hulls[Math.floor(random() * 3)], colours[Math.floor(random() * 3)]);
      });
      // The rack: posts at the aisle side, shelves from the wall for the upper tiers.
      for (const dz of [-70, 70]) box(side * 62, midY, z + dz, 2.4, high, 2.4, mats.rib);
      for (const y of TIERS.slice(1)) {
        for (const dz of [-34, 26, -70, 70]) box(side * 86, y - 4, z + dz, 50, 2, 3, mats.rib);
      }
    }
  }

  // ── Gantries at the first tier, a bridge between them and ramps down ─
  const WALK = deckY + 22;
  // A run of floor with a rail on each long edge; gaps are [from, to] along the run.
  function walk(x, z0, z1, width, gaps = []) {
    box(x, WALK - 0.3, (z0 + z1) / 2, width, 0.6, z1 - z0, mats.rib);
    for (const edge of [-1, 1]) {
      let from = z0;
      const rail = (a, b) => {
        if (b - a < 0.5) return;
        box(x + edge * (width / 2 - 0.1), WALK + 1.05, (a + b) / 2, 0.2, 0.2, b - a, mats.brass);
        box(x + edge * (width / 2 - 0.1), WALK + 0.5, (a + b) / 2, 0.12, 1, b - a, mats.dark);
      };
      for (const [side, a, b] of gaps) {
        if (side !== edge || b < z0 || a > z1) continue;
        rail(from, Math.max(z0, a));
        from = Math.min(z1, b);
      }
      rail(from, z1);
    }
    for (let z = z0 + 6; z < z1; z += 48) box(x, (deckY + WALK) / 2 - 0.3, z, 0.8, WALK - deckY - 0.6, 0.8, mats.rib);
  }
  const RAMPS = [[-140, -195], [250, 305]]; // each ramp: foot on the deck, head at the gantry
  const BRIDGE = -250;
  for (const side of [-1, 1]) {
    // Openings on the aisle side: the ramp heads and the bridge.
    const aisle = -side;
    const gaps = [[aisle, BRIDGE - 3, BRIDGE + 3], ...RAMPS.map(([, top]) => [aisle, Math.min(top, top + 7 * Math.sign(top)), Math.max(top, top + 7 * Math.sign(top))])];
    if (side === bay.side) {
      walk(side * 50, -320, bayZ0 - 20, 8, gaps);
      walk(side * 50, bayZ1 + 20, 400, 8, gaps);
    } else {
      walk(side * 50, -320, 400, 8, gaps);
    }
    for (const [foot, top] of RAMPS) {
      const run = top - foot, rise = WALK - deckY, long = Math.hypot(run, rise);
      box(side * 43.4, (deckY + WALK) / 2 - 0.25, (foot + top) / 2, 5, 0.5, long, mats.rib, { rotX: -Math.atan2(rise, run) });
      // A landing at the head of the ramp, level with the gantry.
      const landing = top + 3.5 * Math.sign(run);
      box(side * 43.4, WALK - 0.3, landing, 5.2, 0.6, 7, mats.rib);
      box(side * 40.9, WALK + 0.55, landing, 0.15, 1.1, 7, mats.dark);
      box(side * 43.4, WALK + 0.55, landing + 3.5 * Math.sign(run), 5.2, 1.1, 0.15, mats.dark);
    }
  }
  box(0, WALK - 0.3, BRIDGE, 92, 0.6, 6, mats.rib);
  for (const edge of [-1, 1]) {
    box(0, WALK + 1.05, BRIDGE + edge * 2.9, 92, 0.2, 0.2, mats.brass);
    box(0, WALK + 0.5, BRIDGE + edge * 2.9, 92, 1, 0.12, mats.dark);
  }

  // ── Landing berths, cargo and an overhead crane ──────────────────────
  for (const [x, z] of [[-8, bay.z], [6, bay.z + 96], [6, bay.z - 96]]) {
    for (const [w, d, dx, dz] of [[44, 0.8, 0, -20], [44, 0.8, 0, 20], [0.8, 40, -22, 0], [0.8, 40, 22, 0]]) {
      box(x + dx, deckY + 0.05, z + dz, w, 0.1, d, mats.amber, { solid: false });
    }
    box(x, deckY + 0.04, z, 14, 0.08, 1.2, mats.strip, { solid: false });
    box(x, deckY + 0.04, z, 1.2, 0.08, 14, mats.strip, { solid: false });
  }
  for (const [x, z] of [[36, 70], [-36, -60], [36, -90], [-36, 220], [36, 230], [34, 372], [-34, 372]]) {
    for (let i = 0; i < 4; i++) {
      const stack = 1 + Math.floor(random() * 3);
      for (let k = 0; k < stack; k++) {
        box(x + between(-0.4, 0.4), deckY + 3.2 + k * 6.4, z + (i - 1.5) * 13.5, 6.4, 6.4, 12.5,
          [mats.dark, mats.shipA, mats.shipC, mats.plate][Math.floor(random() * 4)]);
      }
    }
  }
  for (const x of [-20, 20]) box(x, ROOF - 6, 0, 3, 4, 2 * HL - 40, mats.dark);
  box(0, ROOF - 9, -80, 52, 5, 14, mats.plate);
  box(0, ROOF - 30, -80, 0.8, 38, 0.8, mats.rib);
  box(0, ROOF - 50, -80, 8, 3, 8, mats.dark);

  // ── The sanctum: a dais, and the tank no outsider sees into ──────────
  const daisY = cfg.sanctumY - cfg.y, daisHalf = cfg.sanctumHalfWidth;
  const daisZ0 = cfg.sanctumMinZ - cfg.z, daisZ1 = cfg.sanctumMaxZ - cfg.z, rampZ = cfg.rampMaxZ - cfg.z;
  box(0, (deckY + daisY) / 2, (daisZ0 + daisZ1) / 2, 2 * daisHalf, daisY - deckY, daisZ1 - daisZ0, mats.dais);
  box(0, (deckY + daisY) / 2, (daisZ1 + rampZ) / 2, 2 * daisHalf, daisY - deckY, rampZ - daisZ1, mats.dais, {
    shape: v => { if (v.z > 0 && v.y > 0) v.y = -(daisY - deckY) / 2; },
  });
  for (const side of [-1, 1]) box(side * (daisHalf - 0.6), daisY + 0.04, (daisZ0 + rampZ) / 2, 0.6, 0.08, rampZ - daisZ0, mats.amber, { solid: false });

  const tankX = cfg.navigatorPos.x - cfg.x, tankZ = cfg.navigatorPos.z - cfg.z;
  const R = 15, TALL = 62, base = daisY + 3, top = base + TALL;
  drum(tankX, daisY + 1.5, tankZ, R + 5, 3, mats.dark, { top: R + 2.5, sides: 32 });
  // Eight armoured staves with a hand's width of slit between them.
  const SLIT = 0.085, stave = Math.PI / 4 - SLIT;
  for (let i = 0; i < 8; i++) {
    drum(tankX, base + TALL / 2, tankZ, R, TALL, mats.bronze, { open: true, sides: 6, start: i * Math.PI / 4 + SLIT / 2, arc: stave });
  }
  // Hoops bind the staves, so each slit shows as a ladder of narrow windows.
  for (let y = base; y <= top + 0.1; y += TALL / 6) drum(tankX, y, tankZ, R + 0.5, 3.2, mats.dark, { sides: 32 });
  for (let y = base + TALL / 12; y < top; y += TALL / 6) drum(tankX, y, tankZ, R + 0.25, 0.7, mats.brass, { sides: 32 });
  drum(tankX, top + 4, tankZ, R + 0.5, 8, mats.dark, { top: 7, sides: 32 });
  // Feed pipes rise from the crown into the roof; pylons stand guard either side.
  for (const [dx, dz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    drum(tankX + dx, (top + 6 + ROOF) / 2, tankZ + dz, 1.7, ROOF - top - 6, mats.rib, { sides: 10 });
  }
  for (const side of [-1, 1]) {
    for (const dz of [-14, 22]) {
      box(tankX + side * 25, daisY + 22, tankZ + dz, 4, 44, 4, mats.dark);
      box(tankX + side * 25 - side * 2.05, daisY + 22, tankZ + dz, 0.2, 34, 1, mats.strip, { solid: false });
    }
  }

  // Vents round the upper tank bleed spent gas: a pale orange cloud that drifts out, sinks
  // and thins across the dais. It is the first sign of the tank from down the hold.
  const VENTS = 8, ventY = base + TALL * 0.7, ventR = R + 1.5;
  const ventAt = i => i * Math.PI / 4 + Math.PI / 8; // the middle of each stave
  for (let i = 0; i < VENTS; i++) {
    const a = ventAt(i), sx = Math.sin(a), cz = Math.cos(a);
    box(tankX + sx * ventR, ventY, tankZ + cz * ventR, 3.2, 2.2, 3, mats.dark, { rotY: a });
    box(tankX + sx * (ventR + 1.55), ventY, tankZ + cz * (ventR + 1.55), 3.6, 2.6, 0.3, mats.brass, { rotY: a });
    for (const dy of [-0.55, 0, 0.55]) {
      box(tankX + sx * (ventR + 1.75), ventY + dy, tankZ + cz * (ventR + 1.75), 2.6, 0.18, 0.2, mats.dark, { rotY: a, solid: false });
    }
  }
  const PUFFS = 900, LIFE = 15;
  const puffSeed = new Float32Array(PUFFS * 4); // vent, birth offset, sideways drift, speed
  for (let i = 0; i < PUFFS; i++) {
    puffSeed.set([Math.floor(random() * VENTS), random() * LIFE, between(-1, 1), between(0.7, 1.3)], i * 4);
  }
  const puffGeometry = track(new THREE.BufferGeometry());
  puffGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
  puffGeometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3));
  const cloud = new THREE.Points(puffGeometry, track(new THREE.PointsMaterial({
    size: 20, map: softTexture(), vertexColors: true, sizeAttenuation: true, transparent: true, opacity: 0.5,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  })));
  cloud.frustumCulled = false;
  cloud.visible = false;
  group.add(cloud);
  function driftCloud(elapsed, warpFactor) {
    const position = puffGeometry.attributes.position, colour = puffGeometry.attributes.color;
    const floor = daisY + 1.2;
    for (let i = 0; i < PUFFS; i++) {
      const vent = puffSeed[i * 4], drift = puffSeed[i * 4 + 2], speed = puffSeed[i * 4 + 3];
      const age = (elapsed * (1 + warpFactor * 2) + puffSeed[i * 4 + 1]) % LIFE, t = age / LIFE;
      // Out of the vent fast, then slowing; the gas is heavy, so it sinks and pools.
      const a = ventAt(vent) + drift * 0.35 * t;
      const out = ventR + 2 + 15 * speed * (1 - Math.exp(-age * 0.3)) + 0.6 * age;
      const fall = Math.min(ventY - floor, 0.34 * speed * age * age);
      const curl = Math.sin(elapsed * 0.6 + i) * 2.4 * t + drift * 3 * t;
      position.setXYZ(i, tankX + Math.sin(a) * out + curl, ventY - fall + Math.sin(elapsed * 0.4 + i * 1.7) * 0.5, tankZ + Math.cos(a) * out);
      // Many faint puffs overlap into one pale haze, densest at the vents.
      const fade = 0.055 * Math.min(1, age * 0.3) * (1 - t);
      colour.setXYZ(i, 1.0 * fade, (0.58 + 0.1 * t) * fade, (0.26 + 0.1 * warpFactor) * fade);
    }
    position.needsUpdate = colour.needsUpdate = true;
  }

  // The gas behind the slits: thick orange melange, and something large that moves in it.
  const gasUniforms = { uTime: { value: 0 }, uWarp: { value: 0 } };
  const gasMat = track(new THREE.ShaderMaterial({
    uniforms: gasUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWarp;
      varying vec2 vUv;
      void main() {
        float t = uTime * (0.3 + uWarp * 2.5);
        float swirl1 = sin(vUv.x * 18.85 + t * 1.4 + sin(vUv.y * 7.0 - t)) * 0.5 + 0.5;
        float swirl2 = cos(vUv.x * 12.56 - t * 1.1 + vUv.y * 11.0 + t * 0.8) * 0.5 + 0.5;
        float cloud = mix(swirl1, swirl2, 0.5);
        vec3 col = mix(vec3(0.82, 0.26, 0.02), vec3(1.0, 0.70, 0.22), cloud);
        // A shape drifts round the tank. It is never more than a darkening of the gas.
        vec2 from = vec2((fract(vUv.x - uTime * 0.021) - 0.5) * 3.4, (vUv.y - 0.5 - 0.09 * sin(uTime * 0.31)) * 2.6);
        float shade = smoothstep(0.22, 0.75, length(from));
        col *= mix(0.3, 1.0, shade);
        col = mix(col, vec3(0.75, 0.45, 1.0), uWarp * 0.45);
        gl_FragColor = vec4(col * (1.0 + uWarp), 1.0);
      }
    `,
  }));
  const gas = new THREE.Mesh(track(new THREE.CylinderGeometry(R - 0.5, R - 0.5, TALL, 40, 1, true)), gasMat);
  gas.position.set(tankX, base + TALL / 2, tankZ);
  group.add(gas);

  // ── Lighting: on only when someone is near or inside ─────────────────
  const lights = [];
  const specs = [
    [0, deckY + 70, 300, 0xffc682, 5200, 460],
    [0, deckY + 70, 100, 0xffc682, 5200, 460],
    [0, deckY + 70, -120, 0xffb868, 5200, 460],
    [bay.side * (HW + 90), deckY + 30, bay.z, 0xffc682, 5000, 260],
    [tankX, daisY + 20, tankZ + 34, 0xff9426, 6000, 240], // the tank's glow, last in the list
  ];
  for (const [x, y, z, colour, intensity, distance] of specs) {
    const light = new THREE.PointLight(colour, intensity, distance, 1.5);
    light.position.set(x, y, z);
    light.visible = false;
    group.add(light);
    lights.push({ light, intensity });
  }

  function update(elapsed, { warpFactor = 0, nearFactor = 0 }) {
    const on = nearFactor > 0.02;
    lights.forEach((entry, i) => {
      entry.light.visible = on;
      if (!on) return;
      const pulse = i === lights.length - 1 ? 1 + Math.sin(elapsed * 1.3) * 0.12 + warpFactor * 0.8 : 1;
      entry.light.intensity = entry.intensity * nearFactor * pulse;
    });
    cloud.visible = on;
    if (on) driftCloud(elapsed, warpFactor);
    gasUniforms.uTime.value = elapsed;
    gasUniforms.uWarp.value = warpFactor;
  }
  return { update };
}
