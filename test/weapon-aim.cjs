// Synthetic targets keep hitbox placement independent of animation and terrain.
module.exports = async function checkWeaponAim() {
  const { Vector3, Object3D } = await import('three');
  const { snapWeaponAim } = await import('/client/weapons/targeting.js');
  const origin = new Vector3(), forward = new Vector3(0, 0, -1);
  const pivot = (x, distance) => {
    const object = new Object3D();
    object.position.set(x, 0, -distance);
    return object;
  };
  const targets = { npcs: [], dummies: [], shieldedDummies: [], remotePlayers: new Map() };
  function expect(weapon, distance, x = 0) {
    const point = new Vector3(0, 0, -20);
    const depth = snapWeaponAim(origin, forward, point, weapon, targets);
    if (depth !== distance || !point.equals(new Vector3(x, 0, -distance))) {
      throw Error(weapon + ' expected depth ' + distance + ' and x ' + x + ', got ' + point.toArray());
    }
  }

  const dummy = { headDot: pivot(.2, 6), targetPivot: pivot(.1, 9) };
  targets.shieldedDummies.push(dummy);
  expect('maula', 20);
  expect('rifle', 9);
  expect('launcher', 9);
  expect('lasgun', 6, .2);

  const npc = { headDot: pivot(0, 21), targetPivot: pivot(.9, 4), headHitRadius: .5, bodyHitRadius: .5 };
  targets.npcs.push(npc);
  expect('maula', 20);
  expect('lasgun', 4, .9);
  npc.targetPivot = pivot(.2, 4);
  expect('maula', 4);
  npc.dead = true;
  expect('rifle', 9);

  const mesh = pivot(2, 3);
  mesh.position.y = -2.56;
  Object.assign(mesh.userData, { crouchAmount: 0, headAnchor: pivot(0, .25) });
  const remote = { mesh, data: {} };
  targets.remotePlayers.set('remote', remote);
  expect('rifle', 9);
  expect('lasgun', 3, 2);
  remote.data.vehicle = 'raptor';
  expect('lasgun', 6, .2);
};
