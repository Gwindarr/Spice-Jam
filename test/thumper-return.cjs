// Run on a fresh solo mission. Simulate the death sequence and retreat to
// the rocky starting pad so a random approach cannot run the player over.
module.exports = async function checkThumperReturn() {
  const { player, operation, thumper } = await import('/client/main.js');
  const { state, worm } = await import('/client/state.js');
  const { CONFIG } = await import('/client/config.js');
  const { getSurfaceType, sampleGroundHeight } = await import('/client/world/arrakis/terrain.js');
  const { beginDevour, updateWormActor } = await import('/client/worms/worm.js');
  const { updateWormBreach } = await import('/client/worms/worm-breach.js');
  const { plantThumper, updateThumper } = await import('/client/worms/thumper.js');
  const dt = 1 / 60;
  const step = () => {
    state.elapsed += dt;
    updateThumper(dt);
    updateWormActor(dt);
    const active = thumper.active;
    updateWormBreach(dt);
    return active && !thumper.active;
  };
  const home = operation.start();
  let x = home.x + 80;
  while (x < home.x + 300 && getSurfaceType(x, home.z) !== 'sand') x += 2;
  if (getSurfaceType(x, home.z) !== 'sand') throw Error('No test sand near base');
  const lure = player.position.clone().set(x, sampleGroundHeight(x, home.z), home.z);
  state.noiseHotspots.length = 0;
  // Die beyond the lure so the departing worm cannot crush the player at placement.
  player.position.copy(lure).x += 300;
  state.wormTarget.copy(player.position);
  beginDevour();
  for (let i = 0; i < 600 && state.wormPhase !== 'idle'; i++) step();
  if (!state.playerHealth || !state.wormCooldown) throw Error('Expected respawn with worm cooldown');
  const safe = player.position.clone();
  player.position.copy(lure);
  plantThumper(lure);
  for (let i = 0; i < 45 / dt; i++) {
    player.position.lerpVectors(lure, safe, Math.min(1, i * dt / 4));
    state.surfaceType = getSurfaceType(player.position.x, player.position.z);
    const consumed = step();
    if (state.playerHealth <= 0) throw Error('Player died again before the lure worked');
    if (state.wormCooldown > 0 && worm.state === 'inbound') throw Error('Skipped worm cooldown');
    if (state.wormPhase === 'breach' && consumed &&
        state.wormTarget.distanceTo(lure) <= CONFIG.wormKillRadius) return;
  }
  throw Error('No breach at the planted thumper after respawn');
};
