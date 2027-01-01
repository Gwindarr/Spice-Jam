// Run with the manual frame loop in rock-traversal.cjs.
module.exports = async function checkFootControls() {
  const { THREE, state, controls, keyState, player, camera, climbing, updateMovement,
    updateCameraRig, ROCK_PATCHES, worldCollisionMesh } = window.game;
  const { animateStride } = await import('/client/player/player-model.js');
  const { solveFigure } = await import('/client/player/arms.js');
  const { samplePlayerGroundHeight } = await import('/client/world/arrakis/terrain.js');
  const d = player.userData, home = player.position.clone();
  const check = (ok, why) => { if (!ok) throw Error(why); };
  controls.isLocked = true;
  state.paused = false;
  const tap = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', {code:'ControlLeft', ctrlKey:true}));
    document.dispatchEvent(new KeyboardEvent('keyup', {code:'ControlLeft'}));
  };
  function reset() {
    climbing.reset();
    player.position.copy(home);
    player.position.y = samplePlayerGroundHeight(home.x, home.z);
    d.velocity.set(0, 0, 0);
    Object.assign(d, { grounded:true, rollCooldown:0, controlTap:undefined, jumpBuffer:0, crouchPhase:0 });
    camera.rotation.set(-.2, 0, 0, 'YXZ');
  }
  for (const fps of [30,60,120]) {
    reset();
    tap();
    updateMovement(1/fps);
    check(!d.rollPhase, 'One Ctrl tap started a roll');
    tap();
    const start = player.position.clone();
    let tucked = false;
    for (let i = 0; i < fps; i++) {
      updateMovement(1/fps);
      animateStride(player, d.velocity.length(), d.grounded, 1/fps);
      solveFigure(player);
      if (d.rollTuck > .9 && d.rollPivot.rotation.x > 3) tucked = true;
    }
    const travel = start.z - player.position.z;
    check(tucked && !d.rollPhase && travel > 7 && travel < 10, 'Forward roll at ' + fps + ' FPS: ' + travel);
    reset();
    d.jumpBuffer = .12;
    updateMovement(1/fps);
    keyState.KeyD = true;
    for (let i = 0; i < fps * .25; i++) updateMovement(1/fps);
    keyState.KeyD = false;
    check(!d.grounded && d.velocity.x > 8, 'Standing jump steering');
  }
  reset();
  const patch = ROCK_PATCHES[0], vertices = worldCollisionMesh.geometry.attributes.position;
  const top = new THREE.Vector3(0, -Infinity, 0);
  for (let i = 0; i < vertices.count; i++) {
    if (vertices.getY(i) > top.y && Math.hypot(vertices.getX(i)-patch.x,vertices.getZ(i)-patch.z)<patch.radius)
      top.fromBufferAttribute(vertices,i);
  }
  check(Number.isFinite(top.y), 'No arch');
  player.position.copy(top);
  state.surfaceType = 'rock';
  updateCameraRig(1);
  for (let i=0; i<360; i++) {
    camera.rotation.y = i * Math.PI / 180;
    updateCameraRig(1/60);
    check(Math.abs(camera.rotation.x + .2) < .001, 'Stationary orbit changed pitch at ' + i + ' degrees to ' + camera.rotation.x);
  }
  reset();
  const { mp } = await import('/client/state.js');
  const { updateDayNight } = await import('/client/effects/sky.js');
  mp.connected = true;
  Object.assign(state, { serverWorldTimeBase:600, serverWorldTimeStamp:performance.now()/1000,
    renderWorldTime:0, adminDayTime:null });
  updateDayNight(1/60);
  check(Math.abs(state.dayTime - .5) < .002, 'First frame after tab resume should show midnight');
  mp.connected = false;
};
