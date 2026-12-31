// Real client input and server launches. These three targets exist only in
// the browser, so an online session must check them along the returned path.
const assert = require('node:assert/strict');

module.exports = async function onlineRifle(page) {
  await page.waitForFunction(() => window.__t.mp.connected && __t.mp.team && __t.controls.isLocked);
  await page.evaluate(async () => {
    const { shieldedDummies } = await import('/client/main.js');
    const { trainingDummy, npcs, player, samplePlayerGroundHeight, mp } = __t;
    const bots = [trainingDummy, npcs[2], shieldedDummies[0]];
    const positions = bots.map(bot => bot.group.position.clone());
    bots.forEach((bot, i) => {
      const x = player.position.x + (i - 1) * 6, z = player.position.z - 14;
      bot.group.position.set(x, samplePlayerGroundHeight(x, z), z);
    });
    const rounds = [];
    const record = p => { if (p.owner === mp.socket.id && p.kind === 'rifle') rounds.push(p.id); };
    mp.socket.on('thopterLaunch', record);
    window.rangeTest = { bots, rounds, restore() {
      mp.socket.off('thopterLaunch', record);
      bots.forEach((bot, i) => bot.group.position.copy(positions[i]));
    } };
  });
  await page.waitForFunction(() => __t.state.hasPlayed && !__t.state.paused);
  await page.keyboard.press('Digit4');
  await page.waitForFunction(() => __t.state.equippedWeapon === 'rifle');
  const ammo = await page.evaluate(() => __t.state.rifleAmmo);
  for (const [index, hp, shield] of [[0,55,1], [1,55,1], [2,100,1], [2,100,1], [2,100,1], [2,100,1], [1,10,1]]) {
    await page.evaluate(async i => {
      const { THREE, camera } = __t;
      for (let frame = 0; frame < 18; frame++) {
        const d = rangeTest.bots[i].targetPivot.getWorldPosition(new THREE.Vector3()).sub(camera.position);
        camera.rotation.set(Math.atan2(d.y, Math.hypot(d.x, d.z)), Math.atan2(-d.x, -d.z), 0, 'YXZ');
        await new Promise(requestAnimationFrame);
      }
    }, index);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(400);
    const result = await page.evaluate(i => [rangeTest.bots[i].health,
      Math.round(rangeTest.bots[2].shieldCharge * 100)], index);
    assert.deepEqual(result, [hp, Math.round(shield * 100)], 'Online rifle damage and sustained shield protection');
  }
  assert.deepEqual(await page.evaluate(() => [rangeTest.rounds.length, __t.state.rifleAmmo]), [7, ammo - 7]);
  await page.evaluate(() => { rangeTest.restore(); delete window.rangeTest; });
  await page.keyboard.press('Digit1');
  await page.waitForFunction(() => __t.state.equippedWeapon === 'knife');
  console.log('Online rifle hit the dummy, bot and shield on seven accepted shots');
};
