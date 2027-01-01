module.exports = async function checkShore() {
  const { player, camera, flight } = await import('/client/main.js');
  const { keyState, state } = await import('/client/state.js');
  const { updateMovement } = await import('/client/player/movement.js');
  const { updateCameraRig } = await import('/client/player/camera.js');
  const { caladan, CALADAN } = await import('/client/world/planets.js');
  const world = caladan.world;
  const { deck, pad, arrival } = world.harbour;
  const x = CALADAN.x + arrival.x, p = player.position, d = player.userData;
  const health = state.playerHealth;
  const check = (ok, why) => { if (!ok) throw Error(why + ' ' + JSON.stringify({p,deck,health:state.playerHealth})); };
  const craft = flight.crafts.find(c => c.id === "caladan-harbour");
  check(craft?.model.group.visible && flight.crafts.some(c => c.id === "caladan-lighter" && c.model.group.visible),
    'Harbour aircraft missing');
  check(flight.crafts.some(c => c.id === "caladan-cove" && c.model.group.visible), 'Cove aircraft missing');
  const g = craft.model.group.position;
  p.set(g.x + 5, deck, g.z);
  check(flight.nearestFree() === craft, 'Cannot reach Raptor');
  flight.update(1/60, {interact:true});
  check(flight.pilot === craft, 'Board Raptor');
  flight.update(.5, {interact:true});
  check(!flight.piloting, 'Leave Raptor');
  let z = pad.z;
  while (z < pad.z + 120 && world.ground(x, z, deck) >= deck) z += .25;
  check(world.ground(x, z, deck) < CALADAN.waterline, 'Expected deep water off the quay');
  for (const fps of [30, 60, 120]) {
    p.set(x, deck + 4, z + 1);
    d.velocity.set(0, -10, 0);
    d.grounded = false;
    state.spawnProtectionTimer = 0;
    for (let i = 0; i < fps * 4 && !d.swimming; i++) updateMovement(1 / fps);
    check(d.swimming && !d.grounded && state.playerHealth === health, 'Water landing');
    for (const pitch of [-1, 0, .6, 1.2]) {
      camera.rotation.set(pitch, 0, 0, 'YXZ');
      updateCameraRig(1 / fps);
      check(camera.position.y > world.wave(camera.position.x, camera.position.z), 'Camera submerged');
    }
    camera.rotation.set(-.2, 0, 0, 'YXZ');
    keyState.Space = true;
    for (let i = 0; i < fps * 10 && !d.grounded; i++) updateMovement(1 / fps);
    keyState.Space = false;
    check(d.grounded && !d.swimming && Math.abs(p.y - deck) < .01 && p.z < z, 'Climb onto quay');
  }
  // The shelf between the deep channel and dry rock is still underwater.
  // Boots can touch bottom here, but a landing should not cost health.
  let shelf = z + 1;
  while (shelf < z + 50 && world.ground(x, shelf, 0) < -1.8) shelf += .1;
  check(world.ground(x, shelf, 0) < -1, 'Expected a submerged shelf');
  p.set(x, deck + 4, shelf);
  d.velocity.set(0, -10, 0);
  d.grounded = false;
  for (let i = 0; i < 240 && !d.grounded; i++) updateMovement(1/60);
  check(d.grounded && !d.swimming && state.surfaceType === 'water' && p.y < 0 &&
    state.playerHealth === health, 'Landing in the shallows');
  const dry = shelf + 6;
  check(world.ground(x, dry, deck) > 0, 'Expected dry rock across the channel');
  p.set(x, deck + 4, dry);
  d.velocity.set(0, -10, 0);
  d.grounded = false;
  for (let i = 0; i < 240 && !d.grounded; i++) updateMovement(1/60);
  check(d.grounded && p.y > 0 && state.playerHealth < health, 'Dry land must still hurt');
  state.playerHealth = health;
  const [b, cove] = world.transport.boats;
  check(world.ground(b.p.x + CALADAN.x, b.p.z, 2) < -1.6 && world.ground(cove.p.x + CALADAN.x, cove.p.z, 2) < -1.6, 'Boat not on open water');
  p.set(b.p.x + CALADAN.x - 21, deck, b.p.z - 8);
  check(world.ground(p.x,p.z,deck) === deck, 'Boarding position on apron');
  state.flightInteractQueued = true;
  updateMovement(1/60);
  check(d.sailing && !d.swimming, 'Board boat');
  const before = p.x;
  keyState.KeyW = true;
  for (let i=0; i<60; i++) updateMovement(1/60);
  keyState.KeyW = false;
  check(p.x > before + 10, 'Sail into channel');
  state.flightInteractQueued = true;
  updateMovement(1/60);
  for (let i=0; i<60; i++) updateMovement(1/60);
  check(!d.sailing && d.swimming && state.playerHealth === health, 'Leave boat');
  // The fog and mirror switch at mean sea level even in the trough of a wave.
  const wave = world.wave;
  try {
    for (const height of [-1.1, 1.1]) {
      world.wave = () => height;
      camera.rotation.set(1.1, Math.PI / 2, 0, 'YXZ');
      updateCameraRig(1/60);
      check(camera.position.y > Math.max(0, height), 'Camera crossed the surface at wave height ' + height);
    }
  } finally {
    world.wave = wave;
  }
  p.set(cove.p.x + CALADAN.x, -3, cove.p.z - 4);
  state.flightInteractQueued = true;
  updateMovement(1/60);
  check(d.sailing, 'Board from water');
  const startZ = p.z;
  keyState.KeyW = true;
  for (let i=0; i<60; i++) updateMovement(1/60);
  keyState.KeyW = false;
  check(p.z > startZ + 10, 'Leave cove berth');
};
