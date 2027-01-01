// Visits Arrakeen in a real browser: in through the gate, up a house wall, up the wall stairs,
// and away in the Raptor Scout from the landing field. Run with npm run test:arrakeen.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  let child, browser;
  const errors = [];
  try {
    child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '0', MAP_SEED: '11259375' } });
    const base = await new Promise((resolve, reject) => {
      child.stdout.on('data', d => { const m = String(d).match(/listening on :(\d+)/); if (m) resolve(`http://localhost:${m[1]}`); });
      child.stderr.on('data', d => process.stderr.write(d));
      child.on('error', reject);
    });
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    const args = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
    browser = await chromium.launch({ executablePath, headless: true, args });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}/?solo&atlas&seed=abcdef`);
    await page.waitForSelector('#atlas[open]');
    await page.click('[data-region="Arrakeen"]');
    await page.click('.land');
    await page.waitForFunction(() => document.pointerLockElement);

    // Positions are in metres from the city's centre, with y above the streets.
    const where = () => page.evaluate(async () => {
      const { player, climbing } = await import('/client/main.js'), c = GameWorld.CONFIG.arrakeen, p = player.position;
      return { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z, climbing: climbing.state.mode };
    });
    const put = (x, z, yaw) => page.evaluate(async ([x, z, yaw]) => {
      const { player, camera, climbing } = await import('/client/main.js'), c = GameWorld.CONFIG.arrakeen;
      const { samplePlayerGroundHeight } = await import('/client/world/arrakis/terrain.js');
      climbing.reset();
      player.position.set(c.x + x, samplePlayerGroundHeight(c.x + x, c.z + z), c.z + z);
      player.userData.velocity.set(0, 0, 0);
      camera.rotation.set(-0.15, yaw, 0, 'YXZ');
    }, [x, z, yaw]);
    const holdUntil = async (keys, done, ms = 20000) => {
      for (const key of keys) await page.keyboard.down(key);
      const end = Date.now() + ms;
      let at = await where();
      while (!done(at) && Date.now() < end) { await page.waitForTimeout(100); at = await where(); }
      for (const key of keys) await page.keyboard.up(key);
      assert.ok(done(at), `${keys} ended at ${JSON.stringify(at)}`);
    };

    assert.ok((await where()).z > 200, 'the atlas lands you outside the gate');
    await holdUntil(['KeyW', 'ShiftLeft'], p => p.z < -45, 30000); // gate, avenue and the Residency steps
    assert.ok((await where()).y > 4, 'up the Residency steps');
    await put(-48, 147, Math.PI / 2);
    await holdUntil(['KeyW'], p => p.y > 29); // stairs to the top of the city wall
    await put(-150, 30, Math.PI / 2);
    await page.keyboard.press('Space');
    await holdUntil(['KeyW'], p => p.y > 12); // hand over hand up a house
    await put(120, -20, -Math.PI / 2);
    await holdUntil(['KeyW', 'ShiftLeft'], p => p.x > 230); // out of the east gate
    assert.ok(Math.abs((await where()).y - 4) < 0.5, 'standing on the landing field');
    await put(253, 20, -1.2);
    await page.waitForTimeout(500);
    await page.keyboard.press('KeyE', { delay: 150 });
    await page.waitForFunction(async () => (await import('/client/main.js')).flight.piloting);
    await page.waitForSelector('#thopterRack:not([hidden])');
    const kit = () => page.evaluate(async () => {
      const { flight } = await import('/client/main.js');
      const { weapon, payload } = flight.pilot;
      return [weapon, payload, (await import('/client/state.js')).state.spiceCarry];
    });
    const carry = (await kit())[2];
    // Ambush fits both components at once. Restore the original rack for the later tests.
    await page.keyboard.press('Digit0');
    assert.deepEqual(await kit(), ['mine', 5, carry]);
    await page.waitForFunction(() => document.querySelector('[data-kit="ambush"]').getAttribute('aria-pressed') === 'true');
    assert.match(await page.locator('#thopterRack strong').innerText(), /180\/180 HULL/i);
    await page.keyboard.press('Digit7');
    for (const [key, name, count] of [['Digit2', 'lasgun', 54], ['Digit8', 'cannon', 20], ['Digit3', 'mine', 5], ['Digit4', 'scout', 0], ['Digit1', 'missile', 6]]) {
      await page.keyboard.press(key);
      assert.deepEqual(await kit(), [name, count, carry]);
    }
    await holdUntil(['Space'], p => p.y > 40);
    await page.keyboard.press('Digit3');
    assert.deepEqual(await kit(), ['missile', 6, carry]);
    const admin = name => page.evaluate(name => {
      [...document.querySelectorAll('#adminPanel .row:not(.always) button')].find(b => b.textContent === name).click();
    }, name);
    await admin('All weapons');
    await page.keyboard.press('Digit3');
    assert.deepEqual(await kit(), ['mine', 5, carry]);
    await admin('All weapons');
    await page.keyboard.press('Digit2');
    assert.deepEqual(await kit(), ['mine', 5, carry]);
    await admin('Arrakeen field');
    await page.waitForSelector('#thopterRack:not([hidden])');
    await page.keyboard.press('Digit2');
    assert.deepEqual(await kit(), ['lasgun', 54, carry]);
    const option = name => page.locator('#thopterRack [data-kit="' + name + '"]');
    await page.keyboard.press('Digit6');
    await page.waitForFunction(() => document.querySelector('[data-kit="transport"]').getAttribute('aria-pressed') === 'true');
    assert.match(await option('transport').innerText(), /4 seats/i);
    await page.keyboard.press('Digit7');
    await page.waitForFunction(() => document.querySelector('[data-kit="thumper"]').getAttribute('aria-pressed') === 'true');
    assert.match(await option('cargo').innerText(), /20 spice/i);
    assert.match(await option('transport').innerText(), /3 seats/i);
    await page.evaluate(async () => {
      window.cargoTest = { flight: (await import('/client/main.js')).flight, state: (await import('/client/state.js')).state };
      cargoTest.state.spiceCarry = 8;
    });
    await page.keyboard.press('Digit5');
    await page.waitForFunction(() => cargoTest.flight.pilot.cargo === 8);
    await page.keyboard.press('Digit1');
    assert.deepEqual(await kit(), ['cargo', 0, 0], 'changing kits must not discard cargo');
    const score = await page.evaluate(async () => {
      const { state } = await import('/client/state.js');
      const { player, flight, terrain } = await import('/client/main.js');
      const pad = GameWorld.RAPTOR_PADS.find(p => p.id === "fremen");
      const y = GameWorld.groundHeight(terrain, pad.x, pad.z);
      player.position.set(pad.x + 19, y, pad.z);
      flight.pilot.mode = 'landed';
      return state.spiceScore;
    });
    await page.waitForFunction(() => cargoTest.flight.pilot.cargo === 0 && cargoTest.state.depositToastTimer > 0);
    assert.equal(await page.evaluate(async () => (await import('/client/state.js')).state.spiceScore), score + 8);
    await admin('Solo');
    await admin('Arrakeen field');
    await page.waitForSelector('#thopterRack.solo:not([hidden])');
    assert.equal(await page.locator('#hudCraft:visible').textContent(), 'Dragonfly Solo');
    assert.equal(await page.locator('#thopterRack button:visible').count(), 5);
    assert.match(await option('cannon').innerText(), /×10/);
    assert.match(await option('missile').innerText(), /×3/);
    await page.keyboard.press('Digit2');
    await page.keyboard.press('Digit6');
    assert.deepEqual(await kit(), ['lasgun', 27, 0]);
    await admin('Dragonfly');
    await admin('Arrakeen field');
    await page.waitForSelector('#thopterRack [data-kit="transport"]:visible');
    assert.equal(await page.locator('#hudCraft:visible').textContent(), 'Dragonfly Midsize');
    assert.ok(await page.evaluate(() => {
      const { pilot, crafts } = cargoTest.flight;
      return crafts.every(c => c === pilot || Math.hypot(c.x - pilot.x, c.z - pilot.z) >= 32);
    }), 'admin arrivals leave room for previously parked aircraft');
    assert.match(await option('transport').innerText(), /3 seats/i);
    assert.match(await option('cargo').innerText(), /20 spice/i);
    await page.keyboard.press('Digit6');
    await page.waitForFunction(() => document.querySelector('#hudCargo').textContent === 'Seats 1/3');
    await admin('Call patrol');
    await page.waitForSelector('#patrolHud:not([hidden])');
    assert.match(await page.locator('#patrolHud').textContent(), /Inbound · 2 scouts/);
    assert.ok(await page.evaluate(() => cargoTest.flight.patrol.every(c => c.model.group.visible && !c.down)));
    await admin('Clear patrol');
    await page.waitForSelector('#patrolHud', { state: 'hidden' });
    assert.ok(await page.evaluate(() => cargoTest.flight.patrol.every(c => !c.model.group.visible)));
    assert.deepEqual(errors, []);
    console.log('Arrakeen gate, Residency steps, wall stairs, house climb, landing field and take-off passed');
  } finally {
    await browser?.close();
    child?.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
