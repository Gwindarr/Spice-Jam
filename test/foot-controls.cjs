// Run with the manual frame loop in rock-traversal.cjs.
module.exports = async function checkFootControls() {
  const { THREE, state, controls, keyState, player, camera, climbing, updateMovement,
    updateCameraRig, ROCK_PATCHES, worldCollisionMesh } = window.game;
  const { animateStride, updateCrouch } = await import('/client/player/player-model.js');
  const { solveFigure, advanceArms } = await import('/client/player/arms.js');
  const { samplePlayerGroundHeight, sampleGroundHeight, getSurfaceType } = await import('/client/world/arrakis/terrain.js');
  const d = player.userData, home = GameWorld.CONFIG.bases.fremen;
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const { mp, remotePlayers } = await import('/client/state.js');
  const { sendMoveUpdate } = await import('/client/multiplayer/connection.js');
  const sent = [];
  mp.socket = { emit: event => sent.push(event) };
  mp.connected = true;
  sendMoveUpdate();
  check(!sent.length, 'Sent temporary position before server welcome');
  mp.team = 'fremen';
  sendMoveUpdate();
  check(sent.join() === 'move', 'Did not send position after welcome');
  mp.team = mp.socket = null;
  mp.connected = false;

  const play = document.getElementById('overlayCta');
  play.focus();
  check(document.activeElement === play, 'Could not focus the Play button');
  controls.isLocked = true;
  controls.dispatchEvent({type:'lock'});
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {code:'KeyW', bubbles:true}));
  check(keyState.KeyW, 'Play button swallowed the first movement key');
  document.dispatchEvent(new KeyboardEvent('keyup', {code:'KeyW'}));
  const tap = () => {
    document.dispatchEvent(new KeyboardEvent('keydown', {code:'ControlLeft', ctrlKey:true}));
    document.dispatchEvent(new KeyboardEvent('keyup', {code:'ControlLeft'}));
  };
  function reset() {
    climbing.reset();
    player.position.set(home.x, samplePlayerGroundHeight(home.x, home.z), home.z);
    player.rotation.y = 0;
    d.velocity.set(0, 0, 0);
    Object.assign(d, { grounded:true, rollCooldown:0, controlTap:undefined, jumpBuffer:0, crouchPhase:0 });
    camera.rotation.set(-.2, 0, 0, 'YXZ');
  }
  const { applyGliderPose } = await import('/client/player/glider-model.js');
  applyGliderPose(player, {enabled:true, active:false, spread:0}, 1/60);
  const folded = d.gliderRig.stow;
  const packOffset = () => d.packGroup.worldToLocal(folded.getWorldPosition(new THREE.Vector3()));
  const resting = packOffset();
  const checkPack = () => check(folded.visible && resting.distanceTo(packOffset()) < .001,
    'Folded glider separated from backpack');
  reset();
  for (const low of [true, false]) {
    for (let i = 0; i < 30; i++) {
      updateCrouch(player, low, 1/60);
      animateStride(player, 0, true, 1/60);
      checkPack();
    }
  }
  for (const fps of [30,60,120]) {
    reset();
    player.rotation.y = Math.PI;
    tap();
    updateMovement(1/fps);
    check(!d.rollPhase, 'One Ctrl tap started a roll');
    tap();
    const start = player.position.clone();
    let planted, shoulder = false, tucked = false, exitFoot = false;
    const hand = new THREE.Vector3(), bound = new THREE.Box3();
    const bottom = mesh => bound.setFromObject(mesh, true).min.y - player.position.y;
    for (let i = 0; i < fps; i++) {
      updateMovement(1/fps);
      advanceArms(player, {weapon:'knife', holstered:!!d.rollPhase, swing:1, recoil:0, reload:0}, 1/fps);
      animateStride(player, d.velocity.length(), d.grounded, 1/fps);
      solveFigure(player);
      checkPack();
      if (!d.rollPhase) continue;
      player.updateMatrixWorld(true);
      const t = d.rollPhase;
      check(bottom(d.head) > 0, 'Head contacted ground during roll at ' + [t,fps,bottom(d.head),d.head.rotation.order]);
      if (t > .19 && t < .32) {
        d.armState.arms.left.hand.getWorldPosition(hand);
        planted ??= hand.z;
        check(Math.abs(hand.z - planted) < .15 && Math.abs(hand.y - player.position.y - .16) < .05,
          'Support palm slid or floated during roll at ' + t + ' at ' + fps + ' FPS ' + [hand.z-planted, hand.y-player.position.y]);
      }
      if (t > .34 && t < .49 && bottom(d.armState.arms.right.skin.group) < .13) shoulder = true;
      if (t > .49 && t < .58 && d.rollTuck > .9 && d.rollPivot.rotation.x > 3) tucked = true;
      if (t > .73 && t < .86 && bottom(d.legRig.legs[1].foot) < .08) exitFoot = true;
    }
    const travel = start.z - player.position.z;
    check(planted !== undefined && shoulder && exitFoot, 'Missing hand, shoulder or boot contact at ' + fps + ' FPS');
    check(tucked && !d.rollPhase && d.crouchAmount < .01 && travel > 7 && travel < 10, 'Forward roll at ' + fps + ' FPS: ' + travel);
    // The character faces local +Z. Look across or back at them and orbit
    // during the roll, including while a strafe key is held.
    for (const yaw of [0, Math.PI / 2, -.73, -Math.PI + .01]) {
      reset();
      player.rotation.y = yaw;
      tap();
      tap();
      const origin = player.position.clone();
      const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(player.quaternion);
      keyState.KeyD = true;
      let distance = 0;
      for (let i = 0; i < fps; i++) {
        camera.rotation.y += 5 / fps;
        updateMovement(1/fps);
        if (!d.rollPhase) break;
        const offset = player.position.clone().sub(origin);
        check(Math.abs(offset.x * direction.z - offset.z * direction.x) < .02 && offset.dot(direction) > 0,
          'Roll departed from model facing at ' + yaw + ' rad, ' + fps + ' FPS');
        check(Math.cos(player.rotation.y - yaw) > .99999, 'Roll turned the model to the camera');
        distance = offset.dot(direction);
      }
      check(distance > 7 && !d.rollPhase, 'Roll failed to finish along model facing');
      keyState.KeyD = false;
    }
    reset();
    player.rotation.y = Math.PI;
    keyState.KeyW = keyState.ShiftLeft = true;
    for (let i = 0; i < fps * .12; i++) updateMovement(1/fps);
    tap();
    tap();
    keyState.KeyD = true;
    const from = player.position.clone();
    let slowest = Infinity;
    for (let i = 0; i < fps * .45; i++) {
      updateMovement(1/fps);
      slowest = Math.min(slowest, Math.hypot(d.velocity.x, d.velocity.z));
    }
    keyState.KeyD = false;
    for (let i = 0; i < fps * .08; i++) updateMovement(1/fps);
    check(!d.rollPhase && d.crouchAmount < .05 && slowest > 22 && d.velocity.z < -20, 'Roll lost running speed at ' + fps + ' FPS, minimum ' + slowest);
    check(Math.abs(player.position.x - from.x) < .1 && from.z - player.position.z > 8, 'Strafe pulled a sprint roll sideways');
    keyState.KeyW = keyState.ShiftLeft = false;
    reset();
    animateStride(player, 0, true, 1/fps);
    d.jumpBuffer = .12;
    updateMovement(1/fps);
    keyState.KeyD = true;
    let airborneFrames = 0;
    function jumpFrame() {
      airborneFrames++;
      updateMovement(1/fps);
      animateStride(player, Math.hypot(d.velocity.x,d.velocity.z), d.grounded, 1/fps);
      solveFigure(player);
    }
    for (let i = 0; i < fps * .25; i++) jumpFrame();
    keyState.KeyD = false;
    check(!d.grounded && d.velocity.x > 12, 'Standing jump steering');
    const [a,b] = d.legRig.legs;
    const knees = a.knee.z - b.knee.z;
    check(Math.abs(knees) > 1, 'Missing knee drive on ascent');
    keyState.KeyA = true;
    for (let i = 0; i < fps * .14; i++) jumpFrame();
    keyState.KeyA = false;
    check(!d.grounded && d.velocity.x < -9, 'Could not change direction in the air');
    while (airborneFrames < fps * .63) jumpFrame();
    check(!d.grounded && (a.knee.z - b.knee.z) * knees < 0, 'Legs must exchange on descent at ' + fps + ' FPS');
    for (let i = 0; i < fps && !d.grounded; i++) jumpFrame();
    check(d.grounded && d.landFlex > .1, 'Missing landing compression');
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
  // Walk the textured edge of a safe rock, then the centre and the arch.
  // Check the sound the player receives, including when the HUD says rock.
  const { audioState, sfx } = await import('/client/main.js');
  const { updateFootstepAudio } = await import('/client/audio/bank.js');
  const heard = [];
  const original = [sfx.sandStep.play, sfx.rockStep.play, audioState.enabled];
  sfx.sandStep.play = () => heard.push('sand');
  sfx.rockStep.play = () => heard.push('rock');
  audioState.enabled = true;
  function stepAt(x, z, y = sampleGroundHeight(x, z)) {
    player.position.set(x, y, z);
    state.surfaceType = getSurfaceType(x, z);
    check(state.surfaceType === 'rock', 'Test point must be worm-safe');
    audioState.footstepTimer = 0;
    updateFootstepAudio(1/60, 12, false, false);
  }
  stepAt(patch.x + patch.radius - .25, patch.z);
  stepAt(patch.x, patch.z);
  stepAt(top.x, top.z, top.y);
  d.rollPhase = .4;
  stepAt(patch.x, patch.z);
  d.rollPhase = 0;
  [sfx.sandStep.play, sfx.rockStep.play, audioState.enabled] = original;
  check(heard.join() === 'sand,rock,rock', 'Dune edge, exposed rock and arch footsteps: ' + heard);
  const last = new THREE.Vector3();
  for (const pitch of [-.2, .28, .55, .78]) {
    camera.rotation.set(pitch, 0, 0, 'YXZ');
    updateCameraRig(1);
    for (let i = 1; i <= 360; i++) {
      last.copy(camera.position);
      camera.rotation.y = i * Math.PI / 180;
      updateCameraRig(1/60);
      check(Math.abs(camera.rotation.x - pitch) < .001, 'Stationary orbit changed pitch at ' + i + ' degrees');
      check(player.visible && last.distanceTo(camera.position) < .8, 'Camera snagged at ' + i + ' degrees, pitch ' + pitch);
    }
  }
  reset();
  const { concealed } = await import('/client/player/sand-cloak.js');
  const { npcSpotsPlayer, npcClearView } = await import('/client/missions/npcs.js');
  player.position.set(740, samplePlayerGroundHeight(740, 260), 260);
  state.surfaceType = 'sand';
  state.shieldActive = false;
  keyState.KeyV = true;
  updateMovement(1/60);
  check(d.cloakUntil > performance.now(), 'V did not start cover');
  check(!concealed(d, 20), 'Instant concealment');
  d.cloakUntil -= 2000;
  for (let i=0; i<20; i++) {
    updateMovement(1/60);
    animateStride(player, 0, true, 1/60);
    solveFigure(player);
  }
  // Check the prone pose relative to the slope.
  const onDune = d.coverSlope.clone().invert().multiply(d.rollPivot.quaternion);
  check(d.sandCover?.visible && new THREE.Euler().setFromQuaternion(onDune).x > 1.4, 'Prone cloak pose on the dune');
  const guard = {root:{position:player.position.clone()}, headDot:{position:{y:4}}};
  guard.root.position.x += 9;
  check(npcClearView(guard) && !npcSpotsPlayer(guard), 'Concealment should affect sight only');
  guard.root.position.x -= 6;
  check(npcSpotsPlayer(guard), 'Nearby guard missed cloak');
  keyState.KeyW = true;
  updateMovement(1/60);
  solveFigure(player);
  check(!d.sandCover && d.rollPivot.visible && !d.cloakUntil && d.cloakReady > performance.now(), 'Walking must break cover');
  keyState.KeyV = keyState.KeyW = false;
  const { addRemotePlayer, removeRemotePlayer, updateRemotePlayers } = await import('/client/multiplayer/remote-players.js');
  addRemotePlayer({ id:'hidden', name:'Scout', team:'fremen', x:player.position.x+12,
    y:player.position.y, z:player.position.z, rotY:0, equipped:'knife', health:100,
    crouching:true, holstered:true, cloakMs:12000 });
  const remote = remotePlayers.get('hidden');
  updateRemotePlayers(1/60);
  const other = remote.mesh.userData;
  check(other.sandCover?.visible && !other.teamIndicator.visible, 'Remote cloak and marker');
  other.cloakUntil = performance.now() - 1;
  updateRemotePlayers(1/60);
  check(!other.sandCover && other.rollPivot.visible && other.teamIndicator.visible, 'Remote expiry without another packet');
  Object.assign(remote.data, {cloakMs:0, rollPhase:.49, rotY:1.2});
  updateRemotePlayers(1/60);
  const first = other.rollPhase;
  check(other.gliderRig.stow?.parent === other.packGroup, "Remote roll detached the folded glider");
  updateRemotePlayers(1/60);
  check(remote.mesh.rotation.y === 1.2 && first > 0 && first < other.rollPhase && other.rollPhase < .49,
    'Remote roll must follow the same heading and move between packets');
  Object.assign(remote.data, {rollPhase:0, crouching:false});
  updateRemotePlayers(1/60);
  check(!other.rollTuck && other.rollPivot.rotation.x === 0, 'Remote roll stuck at end');
  // A late snapshot may skip the final poses between the planted boot and
  // standing up. Let the observer see that recovery, even on a quiet socket.
  Object.assign(remote.data, {rollPhase:.73, crouching:true});
  for (let i = 0; i < 4; i++) updateRemotePlayers(1/60);
  const exitPhase = other.rollPhase;
  Object.assign(remote.data, {rollPhase:0, crouching:false});
  updateRemotePlayers(1/60);
  check(other.rollPhase > exitPhase, 'Remote roll snapped upright when the last pose was lost');
  let lastPose = other.rollPhase;
  for (let i = 0; i < 12 && other.rollPhase; i++) {
    lastPose = other.rollPhase;
    updateRemotePlayers(1/60);
  }
  check(!other.rollPhase && lastPose > .95, 'Remote player did not finish the recovery');
  removeRemotePlayer('hidden');
  const { updateDayNight } = await import('/client/effects/sky.js');
  mp.connected = true;
  Object.assign(state, { serverWorldTimeBase:600, serverWorldTimeStamp:performance.now()/1000,
    renderWorldTime:0, adminDayTime:null });
  updateDayNight(1/60);
  check(Math.abs(state.dayTime - .5) < .002, 'First frame after tab resume should show midnight');
  const before = state.renderWorldTime;
  mp.connected = false;
  updateDayNight(1/60);
  check(state.renderWorldTime >= before, 'Reconnect must not revert to the local clock');
  mp.connected = true;
  state.serverWorldTimeBase -= 2;
  updateDayNight(1/60);
  check(state.renderWorldTime >= before, 'A late snapshot rewound the sky');
  state.serverWorldTimeBase = 1500;
  updateDayNight(1/60);
  check(Math.abs(state.dayTime - .25) < .002, 'Long tab suspension should show sunset');
  mp.connected = false;
};
