// Isolate direct fire from the explosion when the western outpost falls.
module.exports = async function checkPatrolInfantry() {
  const { player, operation, patrol } = await import('/client/main.js');
  const { state } = await import('/client/state.js');
  const ground = await import('/client/world/arrakis/terrain.js');
  const { refreshDeathFeedback } = await import('/client/hud.js');
  const [west] = operation.targets;
  const x = west.x, z = west.z + 35;
  ground.updateTerrainTiles(x, z, Infinity);
  if (ground.getSurfaceType(x, z) !== 'sand') throw Error('Expected open sand near the outpost');
  for (const mode of ['protected', 'concealed', 'shielded', 'exposed']) {
    operation.reset();
    player.position.set(x, ground.samplePlayerGroundHeight(x, z), z);
    player.userData.velocity.set(0, 0, 0);
    Object.assign(state, { hasPlayed: true, paused: false, playerHealth: 100, surfaceType: 'sand',
      shieldActive: mode === 'shielded', shieldCharge: 1, shieldFlash: 0,
      spawnProtectionTimer: mode === 'protected' ? 60 : 0 });
    player.userData.cloakUntil = mode === 'concealed' ? performance.now() + 12000 : 0;
    let targeted = false;
    for (let i = 0; i < 75 * 30 && state.playerHealth && !west.down; i++) {
      state.elapsed += 1 / 30;
      patrol.update(1 / 30);
      operation.update(1 / 30);
      if (i % 30 === 0) {
        patrol.draw();
        targeted ||= document.querySelector('#patrolHud').classList.contains('danger');
      }
      if (mode !== 'exposed' && i >= 30 * 30) break;
    }
    if (targeted !== (mode === 'shielded' || mode === 'exposed')) throw Error('Incorrect patrol warning while ' + mode);
    if (west.health === west.frame.hp) throw Error('Patrol ignored the objective');
    if (mode === 'exposed') {
      if (state.playerHealth || state.killedByRaider !== 'patrol') throw Error('No patrol kill on open sand');
      refreshDeathFeedback();
      if (!document.querySelector('#deathText').textContent.includes('patrol')) throw Error('Wrong death notice');
    } else if (state.playerHealth !== 100 || (mode === 'shielded' && !state.shieldFlash)) {
      throw Error('Incorrect patrol damage while ' + mode);
    }
  }
};
