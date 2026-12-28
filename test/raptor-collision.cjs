// Run inside the fixed-step traversal page after the spire checks.
module.exports = async function checkRaptor() {
  const { flight } = await import('/client/main.js');
  const { FLIGHT } = await import('/client/flight.js');
  const { samplePlayerGroundHeight } = await import('/client/terrain.js');
  const { THREE, player, keyState, state, camera, climbing, glider, updateMovement, updateCameraRig } = window.game;
  const { position, userData: data } = player;
  const craft = flight.crafts[0];
  const group = craft.model.group;
  const pad = group.position.clone();
  const floor = pad.y - FLIGHT.skidOffset;
  const yaw = group.rotation.y;
  const local = (x, y, z) => new THREE.Vector3(x, y - FLIGHT.skidOffset, z)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(pad);
  const space = down => document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code: 'Space' }));
  function place(x, z, y) {
    climbing.reset();
    data.velocity.set(0, 0, 0);
    data.collisionNormal.set(0, 0, 0);
    data.grounded = y === undefined;
    data.cliff = null;
    data.raptorContact = false;
    data.raptorSupport = null;
    data.coyoteTimer = data.jumpBuffer = 0;
    keyState.KeyW = false;
    position.copy(local(x, y ?? 0, z));
    if (data.grounded) position.y = samplePlayerGroundHeight(position.x, position.z);
    camera.rotation.set(-0.2, yaw, 0, 'YXZ');
  }

  for (const fps of [20, 60, 144]) {
    function check(ok, message) {
      if (!ok) throw Error(fps + ' FPS Raptor ' + message + ' at ' + position.toArray());
    }
    function frame() {
      updateMovement(1 / fps);
      flight.update(1 / fps, { interact: false });
      check(!glider.active, 'unexpected wing');
    }
    const advance = seconds => { for (let i = 0; i < Math.round(seconds * fps); i++) frame(); };
    const onHull = () => data.grounded && data.raptorContact && state.surfaceType === 'rock';
    // Centre, cockpit glass, both independent engines. Check against the
    // rendered surface, not a copy of the collision dimensions.
    // Settle the visual bob left by the preceding simulated flyover.
    for (let i = 0; i < 30; i++) flight.update(0.1, { interact: false });
    group.updateWorldMatrix(true, true);
    for (const [x, z] of [[0, 0], [0, 6], [4.75, -7], [-4.75, -7]]) {
      place(x, z, 12);
      const start = position.clone();
      const [hit] = new THREE.Raycaster(start, new THREE.Vector3(0, -1, 0)).intersectObjects(craft.model.hullMeshes);
      advance(1);
      check(onHull() && position.distanceTo(hit.point) < 0.16, 'missed surface ' + x + ',' + z);
      advance(0.5);
      check(onHull() && position.distanceTo(hit.point) < 0.16, 'unstable footing');
    }

    // Walk from the body up the canopy, jump, then walk off the nose.
    place(0, 0, 12);
    advance(1);
    camera.rotation.y = yaw + Math.PI;
    keyState.KeyW = true;
    advance(0.4);
    keyState.KeyW = false;
    advance(0.7);
    check(onHull() && position.y > floor + 6.8, 'could not walk onto glass');
    const takeoff = position.y;
    space(true);
    advance(0.3);
    check(!data.grounded && position.y > takeoff + 2, 'jump from roof');
    space(false);
    advance(0.8);
    check(onHull(), 'did not land back on glass');
    keyState.KeyW = true;
    advance(1);
    keyState.KeyW = false;
    advance(1);
    const ground = samplePlayerGroundHeight(position.x, position.z);
    check(!data.raptorContact && data.grounded && Math.abs(position.y - ground) < 0.01, 'did not step off nose');

    // Walk into the side, then jump and climb using ordinary controls.
    for (const side of [-1, 1]) {
      place(8.5 * side, 0);
      camera.rotation.y = yaw + side * Math.PI / 2;
      keyState.KeyW = true;
      advance(0.7);
      const distance = position.distanceTo(local(0, position.y - floor, 0));
      check(data.grounded && distance > 2.8 && distance < 5, 'side did not block at hull');
      space(true);
      space(false);
      let grabbed = false;
      for (let i = 0; i < Math.round(0.9 * fps); i++) {
        frame();
        if (climbing.state.mode === 'hands') grabbed = true;
      }
      keyState.KeyW = false;
      advance(1.2);
      check(grabbed && onHull() && position.y > floor + 5.6, 'could not climb side ' + side);
    }

    // A player can stand inside an empty corner of the combat box.
    place(4, 9);
    const corner = position.clone();
    advance(0.25);
    check(position.distanceTo(corner) < 0.01, 'invisible corner wall');
    const shot = flight.hitTest(local(4, 3, 16), local(4, 3, 0));
    check(shot?.craft === craft && Math.abs(shot.distance - (16 - FLIGHT.hullHalfLength)) < 0.01,
      'changed combat hitbox');

    // The hull blocks the camera, never the direction of look.
    place(4.25, 0);
    camera.rotation.y = yaw - Math.PI / 2;
    const aim = camera.quaternion.clone();
    updateCameraRig(1);
    check(camera.quaternion.angleTo(aim) < 1e-5 && camera.position.distanceTo(position) < 4, 'camera inside hull');

    // A second pilot boards and lifts straight up. A roof jump inherits
    // upward motion, and the still-rising craft should catch the player again.
    place(0, 0, 12);
    advance(1);
    craft.occupant = 'remote';
    craft.mode = 'hover';
    const initialY = position.y;
    const rise = () => { group.position.y += 15 / fps; frame(); };
    for (let i = 0; i < 2 * fps; i++) rise();
    check(onHull() && position.y > initialY + 29 && data.raptorSupport?.id === craft.id, 'left rising roof');
    space(true);
    space(false);
    rise();
    check(!data.grounded && !data.raptorSupport && data.velocity.y > 26, 'lost launch momentum');
    for (let i = 0; i < fps; i++) rise();
    check(onHull(), 'missed roof on return');

    // A destroyed craft cannot keep supporting a player or teleport them
    // back to the pad. The last upward velocity survives the loss of contact.
    const releaseY = position.y;
    craft.down = true;
    craft.downFor = 10;
    frame();
    check(!data.grounded && !data.raptorSupport && data.velocity.y > 10 &&
      position.y >= releaseY - 0.1, 'lost momentum with destroyed roof');
    advance(0.6);
    check(!data.grounded && position.y < releaseY && data.velocity.y < 0, 'failed to fall after destruction');
    craft.down = false;
    place(0, 0, group.position.y - pad.y + 12);
    advance(1);
    check(onHull(), 'missed hovering roof');

    // A jet launch is too fast for friction. The player leaves with some
    // horizontal momentum, falls, and cannot be towed along behind the craft.
    craft.mode = 'jet';
    for (let i = 0; i < Math.ceil(0.8 * fps); i++) {
      group.position.z -= 95 * (1 - Math.exp(-2 * (i + 1) / fps)) / fps;
      frame();
    }
    check(!data.grounded && !data.raptorSupport && data.velocity.y < 0 &&
      data.velocity.z < -1 && position.z > group.position.z + 15, 'stuck to jet or lost momentum');
    group.position.copy(pad);

    // A high flyover and a destroyed ship must both leave the ground clear.
    for (const down of [false, true]) {
      craft.down = down;
      craft.downFor = 10;
      craft.occupant = 'remote';
      craft.mode = 'hover';
      group.position.y = pad.y + (down ? 0 : 100);
      place(1, 0);
      const below = position.clone();
      advance(0.25);
      check(position.distanceTo(below) < 0.01 && !data.raptorContact, 'blocked under absent hull');
    }
    craft.down = false;
    craft.occupant = null;
    craft.mode = 'landed';
    group.position.copy(pad);
  }
};
