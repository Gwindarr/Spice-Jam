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
};
