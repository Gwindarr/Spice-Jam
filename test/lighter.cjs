// Flies the Guild Lighter up to orbit, points it at the planet and flies it home, solo and online.
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const HOOK = '\nwindow.__t={THREE,state,player,camera,controls,flight,spaceSystem,scene,samplePlayerGroundHeight};\nanimate();\n';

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
  await page.locator('#overlayCta').click();
  await page.waitForFunction(() => __t.controls.isLocked);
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
    return { y: __t.player.position.y, pitch: craft.pitch, rear: flames.slice(0, 4).some(Boolean), belly: flames.slice(4).some(Boolean), health: __t.state.playerHealth };
  }, id);

  assert.equal((await read()).belly, false, 'no jets on the pad');
  await look(-0.28);
  await page.keyboard.down('Space');
  await page.waitForTimeout(1200);
  assert.equal((await read()).belly, true, 'belly jets lift it off');
  await page.keyboard.down('ShiftLeft');
  await height('>', 1200);
  await page.keyboard.up('Space');
  await page.keyboard.up('ShiftLeft');
  await page.waitForTimeout(3000);
  const rest = await read();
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
  await page.keyboard.down('KeyC');
  await page.waitForFunction(() => __t.flight.mode === 'landed', null, { timeout: 60000 });
  await page.keyboard.up('KeyC');
  assert.equal((await read()).health, 100);
  assert.equal(await page.evaluate(() => __t.scene.fog.far), 1320, 'ground haze is back');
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
