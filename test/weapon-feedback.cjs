// Run at the end of an isolated solo tab. Step between input events without
// waiting for RAF, including shots and weapon switches within one frame.
module.exports = async function checkWeaponFeedback() {
  const { player, camera, sfx, raptorWeapons, trainingDummy } = await import('/client/main.js');
  const { state, mp, remotePlayers, remoteDarts } = await import('/client/state.js');
  const { equipWeapon, tryPrimaryAttack, updateTrigger } = (await import('/client/main.js')).weaponController;
  const { applyRespawnMaulaLoadout, refillMaulaToFull, setMaulaAmmo, updateMaulaCombat } = await import('/client/weapons/maula.js');
  const { updatePlayerArms } = await import('/client/weapons/weapon-pose.js');
  const { refreshHud } = await import('/client/hud.js');
  const { addRemotePlayer, spawnRemoteDart, updateRemoteCombatFx } = await import('/client/multiplayer/remote-players.js');
  const check = (ok, message) => { if (!ok) throw Error(message); };
  check(!mp.connected && !mp.socket, 'Expected an isolated solo tab');
  const events = [];
  for (const name of ['rifleFire', 'maulaFire', 'maulaReload', 'maulaReady', 'lasgunFire', 'lanceFire', 'hammerFire']) {
    sfx[name].play = () => events.push(name);
  }
  const pointer = type => document.dispatchEvent(new PointerEvent(type, { button: 0 }));
  const arms = player.userData.armState;
  equipWeapon('rifle');
  state.holstered = true;
  const rounds = state.rifleAmmo;
  pointer('pointerdown');
  updateTrigger();
  check(!state.holstered && state.rifleAmmo === rounds, 'Drawing the rifle fired it');
  pointer('pointerup');
  pointer('pointerdown');
  check(state.rifleAmmo === rounds - 1 && events.join() === 'rifleFire', 'Missing first rifle report');
  updatePlayerArms(.03);
  check(arms.recoil > .8, 'No kick');
  updatePlayerArms(.18);
  check(arms.recoil === 0, 'Rifle did not settle before next round');
  state.nextRifleAt = 0;
  updateTrigger();
  check(state.rifleAmmo === rounds - 2, 'Held rifle did not repeat');
  equipWeapon('maula');
  equipWeapon('rifle');
  state.nextRifleAt = 0;
  updateTrigger();
  pointer('pointerup');
  check(state.rifleAmmo === rounds - 2, 'Held trigger transferred through weapon change');

  equipWeapon('launcher');
  Object.assign(state, { rockets: 2, nextRocketAt: 0 });
  events.length = 0;
  pointer('pointerdown');
  pointer('pointerup');
  check(state.rockets === 1 && events.join() === state.launcher.kind + 'Fire', 'Launcher shot missing');
  check(!tryPrimaryAttack() && state.rockets === 1, 'Launcher ignored cooldown');
  state.nextRocketAt = 0;
  state.rockets = 0;
  check(!tryPrimaryAttack() && state.rifleAmmo === rounds - 2, 'Empty launcher fired or consumed rifle ammo');

  events.length = 0;
  equipWeapon('maula');
  setMaulaAmmo(0);
  check(!state.maulaLoaded && state.maulaReserveAmmo === 0, 'Empty Maula restored a dart');
  applyRespawnMaulaLoadout();
  check(state.maulaLoaded && state.maulaReserveAmmo === 0, 'Respawn should grant one dart');
  check(refillMaulaToFull() === 3 && state.maulaReserveAmmo === 3, 'Refill should leave one loaded and three in reserve');
  setMaulaAmmo(3);
  check(state.maulaLoaded && state.maulaReserveAmmo === 2, 'Restored dart count includes the loaded dart');
  pointer('pointerdown');
  pointer('pointerup');
  check(events.join() === 'maulaFire', 'Reload masks the shot');
  updateMaulaCombat(.6);
  check(events.length === 1, 'Reload before chamber stroke');
  updateMaulaCombat(.32);
  updatePlayerArms(.92);
  check(arms.weapons.maula.userData.lever.rotation.z > -.1, 'Lever missed the chamber stroke');
  updateMaulaCombat(1.2);
  check(events.join() === 'maulaFire,maulaReload,maulaReady' && state.maulaLoaded, 'Reload cue sequence');

  for (const fps of [30, 60, 120]) {
    state.hitMarkerTimer = .18;
    for (let i = 0; i < fps / 10; i++) refreshHud(1 / fps);
    check(Math.abs(state.hitMarkerTimer - .08) < .0001, 'Hit marker depends on frame rate');
  }

  events.length = 0;
  const pos = player.position.clone();
  const direction = camera.getWorldDirection(pos.clone());
  const target = pos.clone().addScaledVector(direction, 20);
  addRemotePlayer({ id: 'other', team: 'fremen', ...pos, equipped: 'maula', rotY: player.rotation.y });
  const rp = remotePlayers.get('other');
  spawnRemoteDart({ id: 'other', ...pos, darts: 1, direction });
  const muzzle = rp.mesh.userData.maulaMuzzle.getWorldPosition(pos.clone());
  check(muzzle.distanceTo(remoteDarts.at(-1).mesh.position) < .001, 'Remote dart missed the muzzle');
  Object.assign(rp.data, { equipped: 'lasgun', beamEnd: target });
  updateRemoteCombatFx(.01);
  updateRemoteCombatFx(.01);
  check(events.join() === 'maulaFire,lasgunFire', 'Expected one nearby report per attack');

  // A loopback echo must add the projectile without playing its report twice.
  for (const kind of ['rifle', 'lance', 'hammer']) {
    events.length = 0;
    mp.socket = { id: 'me', emit() {} };
    mp.connected = true;
    const ordnance = raptorWeapons.ordnance;
    ordnance.fireOnFoot(pos, direction, kind);
    check(events.join() === kind + 'Fire', 'Wrong or delayed report for ' + kind);
    ordnance.launch({ ...pos, id: kind, owner: 'me', source: 'me', kind, d: direction, age: 0 });
    check(events.length === 1, 'Duplicate network report');
    mp.connected = false;
    mp.socket = null;
  }
  // A complete launch/impact pair can arrive between frames. Use a clear
  // stretch of sky and cap the segment at the server's reported endpoint.
  const ordnance = raptorWeapons.ordnance;
  const pivot = trainingDummy.targetPivot.getWorldPosition(pos.clone());
  pivot.y += 200;
  trainingDummy.group.position.y += 200;
  const hp = trainingDummy.health;
  mp.socket = { id: 'me', emit() {} };
  mp.connected = true;
  function shot(id, owner, length, snapshot = false) {
    const start = pivot.clone();
    start.z += 10;
    ordnance.launch({ ...start, id, owner, source: owner, kind: 'rifle', d: { x: 0, y: 0, z: -1 }, age: 0 }, snapshot);
    const impact = { ...start, z: start.z - length, id, blocked: true };
    ordnance.impact(impact);
    ordnance.impact(impact);
  }
  shot('stopped', 'me', 3);
  shot('history', 'me', 16, true);
  shot('other-round', 'other', 16);
  check(trainingDummy.health === hp, 'Cover, snapshot or remote shot caused local damage');
  shot('batched', 'me', 16);
  check(trainingDummy.health === hp - ThopterKit.rifle.foot, 'Batched impact must deal damage exactly once');
  mp.connected = false;
  mp.socket = null;
};