// Flies the Guild Lighter up to orbit, points it at the planet and flies it home, solo and online.
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const HOOK = '\nwindow.__t={THREE,state,mp,keyState,player,camera,controls,flight,spaceSystem,scene,renderer,updateDayNight,samplePlayerGroundHeight,updateTerrainTiles,updateSurfaceVisibility};\nanimate();\n';

// Same broadside view as the reported gold rectangle. Compare against the
// actual sky at each altitude, so lighting changes don't break the check.
async function checkHeighliner(page) {
  const contrast = await page.evaluate(() => {
    const { camera, renderer, scene, state, spaceSystem, updateDayNight } = __t;
    const ship = spaceSystem.heighliner.group;
    const position = camera.position.clone(), rotation = camera.quaternion.clone();
    const time = state.adminDayTime;
    state.adminDayTime = 0.14;
    const gl = renderer.getContext();
    function sample() {
      renderer.render(scene, camera);
      const pixels = new Uint8Array(16 * 8 * 4);
      gl.readPixels(gl.drawingBufferWidth / 2 - 8, gl.drawingBufferHeight / 2 - 4, 16, 8, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    }
    function check(y, x = -1440) {
      camera.position.set(x, y, -270);
      camera.lookAt(ship.position);
      updateDayNight(0);
      spaceSystem.update(0);
      const visible = ship.visible;
      const actual = sample();
      ship.visible = false;
      const sky = sample();
      ship.visible = visible;
      return actual.reduce((sum, channel, i) => sum + Math.abs(channel - sky[i]), 0) / actual.length;
    }
    // The hull is three kilometres long, so it clears the haze higher up than a small ship would.
    const results = [check(540), check(710), check(780), check(900), check(780, -4800), check(540)];
    state.adminDayTime = time;
    camera.position.copy(position);
    camera.quaternion.copy(rotation);
    updateDayNight(0);
    spaceSystem.update(0);
    return results;
  });
  const [low, faint, mid, clear, distant, descent] = contrast;
  assert.deepEqual([low, distant, descent], [0, 0, 0], 'no hull painted in distant desert haze');
  assert.ok(faint > 0 && faint < mid && mid < clear, 'hull fades into view on ascent: ' + contrast);
}

async function checkCity(page) {
  const views = await page.evaluate(() => {
    const { camera, scene, flight, updateDayNight, spaceSystem, updateTerrainTiles, updateSurfaceVisibility } = __t;
    const city = scene.getObjectByName('Arrakeen');
    const raptor = flight.crafts.find(c => c.id === 'arrakeen').model.group;
    const start = camera.position.clone();
    function at(x, y, z) {
      camera.position.set(x, y, z);
      updateDayNight(0);
      spaceSystem.update(0);
      updateTerrainTiles(x, z, Infinity);
      updateSurfaceVisibility();
      return [city.visible, raptor.visible];
    }
    const local = () => at(1160, 360, -1720);
    const results = [local(), at(1160, 1500, -1720), at(-800, 780, 450), local()];
    at(start.x, start.y, start.z);
    return results;
  });
  assert.deepEqual(views, [[true, true], [false, false], [false, false], [true, true]],
    'city and parked Raptor require visible terrain, including during reentry');
}

// The Heighliner is solid: its flank stops the Lighter, the lit bay lets it in, and it lands
// in the hold. The test places the craft beside the hull instead of flying the whole way up.
async function dock(page) {
  const place = (dx, dy, dz) => page.evaluate(([dx, dy, dz]) => {
    const H = GameWorld.HEIGHLINER;
    __t.player.position.set(H.x + dx, H.deckY + dy, H.z + dz);
    __t.camera.rotation.set(0, -Math.PI / 2, 0, 'YXZ'); // facing the port flank
  }, [dx, dy, dz]);
  const where = () => page.evaluate(() => {
    const H = GameWorld.HEIGHLINER, p = __t.player.position;
    return { x: p.x - H.x, y: p.y - H.deckY, z: p.z - H.z, speed: __t.flight.speed, mode: __t.flight.mode,
      piloting: __t.flight.piloting, health: __t.state.playerHealth, peace: __t.spaceSystem.isGuildPeaceActive() };
  });
  const bay = await page.evaluate(() => GameWorld.HEIGHLINER.bay), half = await page.evaluate(() => GameWorld.HEIGHLINER.halfWidth);
  await page.keyboard.down('Space');
  await page.waitForTimeout(1200);
  await page.keyboard.up('Space');
  // Straight at solid hull, well aft of the bay.
  await place(-half - 110, 60, bay.z - 260);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(5000);
  await page.keyboard.up('KeyW');
  const stopped = await where();
  assert.ok(stopped.x < -half && stopped.x > -half - 40, `the hull stops the Lighter at its flank: ${JSON.stringify(stopped)}`);
  assert.ok(stopped.health > 0, 'and it survives the bump');
  // In through the bay.
  await place(-half - 110, 16, bay.z);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => __t.player.position.x - GameWorld.HEIGHLINER.x > -GameWorld.HEIGHLINER.deckHalfWidth + 40, null, { timeout: 30000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.down('KeyS');
  await page.waitForFunction(() => __t.flight.speed < 1, null, { timeout: 10000 });
  await page.keyboard.up('KeyS');
  await page.keyboard.down('KeyC');
  await page.waitForFunction(() => __t.flight.mode === 'landed', null, { timeout: 20000 });
  await page.keyboard.up('KeyC');
  const landed = await where();
  assert.ok(Math.abs(landed.x) < 110 && Math.abs(landed.z - bay.z) < bay.halfWidth && Math.abs(landed.y) < 6 && landed.peace,
    `landed in the hold: ${JSON.stringify(landed)}`);
  await page.waitForTimeout(250);
  await page.keyboard.press('KeyE', { delay: 120 });
  await page.waitForFunction(() => !__t.flight.piloting);
  await page.waitForTimeout(600);
  const afoot = await where();
  assert.ok(Math.abs(afoot.y) < 1.5 && Math.abs(afoot.x) < 110, `on foot on the deck: ${JSON.stringify(afoot)}`);
}

async function fly(browser, base, query, online) {
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
  page.on('pageerror', e => errors.push(e.stack));
  await page.route(base + '/client/main.js', async r => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace('\nanimate();\n', () => HOOK) });
  });
  await page.goto(base + query);
  await page.waitForFunction(() => window.__t, null, { timeout: 30000 });
  if (!online) {
    await checkHeighliner(page);
    await checkCity(page);
  }
  await page.locator('#overlayCta').click();
  // Input ignores keys directed at Play even after pointer lock is acquired.
  await page.waitForFunction(() => __t.controls.isLocked && document.activeElement !== document.querySelector('#overlayCta'));
  if (online) await page.waitForFunction(() => __t.mp.connected && Boolean(__t.mp.team));
  const id = await page.evaluate(() => {
    const p = __t.player.position;
    const near = c => Math.hypot(c.x - p.x, c.z - p.z);
    return __t.flight.crafts.filter(c => c.modelType === 'lighter').sort((a, b) => near(a) - near(b))[0].id;
  });
  if (!online) {
    await page.evaluate(id => {
      const c = __t.flight.crafts.find(c => c.id === id);
      __t.player.position.set(c.x + 9, __t.samplePlayerGroundHeight(c.x + 9, c.z + 9), c.z + 9);
    }, id);
  } else {
    // The server only accepts honest movement, so walk there.
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => __t.keyState.KeyW);
    await page.waitForFunction(id => {
      const c = __t.flight.crafts.find(c => c.id === id), p = __t.player.position;
      __t.camera.rotation.set(-0.2, Math.atan2(-(c.x - p.x), -(c.z - p.z)), 0, 'YXZ');
      return Math.hypot(c.x - p.x, c.z - p.z) < 13;
    }, id, { timeout: 60000 });
    await page.keyboard.up('KeyW');
  }
  await page.waitForTimeout(500);
  await page.keyboard.press('KeyE', { delay: 120 });
  await page.waitForFunction(() => __t.flight.isLighter, null, { timeout: 5000 });

  const look = pitch => page.evaluate(p => __t.camera.rotation.set(p, __t.camera.rotation.y, 0, 'YXZ'), pitch);
  const height = (op, y) => page.waitForFunction(([op, y]) => (op === '>' ? __t.player.position.y > y : __t.player.position.y < y), [op, y], { timeout: 60000 });
  const read = () => page.evaluate(id => {
    const craft = __t.flight.crafts.find(c => c.id === id), flames = [];
    craft.model.group.traverse(o => {
      if (o.isMesh && o.geometry.type === 'ConeGeometry' && o.material.blending === __t.THREE.AdditiveBlending) flames.push(o.visible && o.parent.visible);
    });
    return { y: __t.player.position.y, speed: __t.flight.speed, pitch: craft.pitch, rear: flames.slice(0, 4).some(Boolean), belly: flames.slice(4).some(Boolean), health: __t.state.playerHealth };
  }, id);

  assert.equal((await read()).belly, false, 'no jets on the pad');
  await look(-0.28);
  await page.keyboard.down('Space');
  await page.waitForTimeout(1200);
  assert.equal((await read()).belly, true, 'belly jets lift it off');
  await page.keyboard.down('ShiftLeft');
  await height('>', 1200);
  assert.ok(await page.evaluate(() => __t.flight.pilot.model.group.visible), 'the flying Lighter remains visible in orbit');
  await page.keyboard.up('Space');
  await look(0);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyS');
  await page.waitForFunction(() => __t.flight.speed < 1, null, { timeout: 6000 });
  const braking = await read();
  assert.equal(braking.rear, false, 'braking cuts thrust even with W and Shift held');
  await page.keyboard.up('KeyS');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  // The browser loses focus during a burn and never receives the release.
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', shiftKey: true })));
  await page.waitForFunction(() => __t.flight.speed > 100);
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(3000);
  const rest = await read();
  assert.ok(rest.speed < 1, 'no stuck throttle after switching away');
  assert.deepEqual([rest.rear, rest.belly], [false, false], 'no jets while coasting');

  await look(-1.1);
  await page.waitForTimeout(1800);
  const aimed = await read();
  assert.ok(Math.abs(aimed.pitch + 1.1) < 0.08, `nose points at the planet (${aimed.pitch})`);
  assert.ok(Math.abs(aimed.y - rest.y) < 5, 'turning the nose at rest does not move the ship');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  const dive = await read();
  assert.ok(dive.y < aimed.y - 30, 'flies where the nose points');
  assert.deepEqual([dive.rear, dive.belly], [true, false], 'only the main engines burn under way');
  await page.keyboard.down('ShiftLeft');
  await height('<', 420);
  await page.keyboard.up('ShiftLeft');
  await look(-0.28);
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(2500);
  assert.ok((await read()).speed < 1, 'throttle also cuts after reentry');
  await page.keyboard.down('KeyC');
  await page.waitForFunction(() => __t.flight.mode === 'landed', null, { timeout: 60000 });
  await page.keyboard.up('KeyC');
  assert.equal((await read()).health, 100);
  assert.equal(await page.evaluate(() => __t.scene.fog.far), 1320, 'ground haze is back');
  if (!online) {
    await page.keyboard.press('KeyE', { delay: 120 });
    await page.waitForFunction(() => !__t.flight.piloting);
    // The game reads E once a frame. Let it see the release before the next press.
    await page.waitForTimeout(250);
    await page.keyboard.press('KeyE', { delay: 120 });
    await page.waitForFunction(() => __t.flight.isLighter);
    const reboarded = await read();
    assert.deepEqual([reboarded.speed, reboarded.rear, reboarded.belly], [0, false, false]);
    await dock(page);
  }
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: '0', MAP_SEED: '11259375' } });
  let browser;
  try {
    const base = await new Promise((resolve, reject) => {
      child.once('exit', code => reject(Error(`server exited ${code}`)));
      child.stdout.on('data', d => { const m = String(d).match(/listening on :(\d+)/); if (m) resolve('http://localhost:' + m[1]); });
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-renderer-backgrounding'] });
    await fly(browser, base, '/?solo&seed=abcdef', false);
    console.log('Guild Lighter to orbit and back, solo: passed');
    await fly(browser, base, '/', true);
    console.log('Guild Lighter to orbit and back, online: passed');
  } finally {
    await browser?.close();
    child.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
