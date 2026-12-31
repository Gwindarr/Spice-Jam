// Once Play appears, nothing but the player may turn or move the view: not the server's welcome,
// however late, and not a dropped connection coming back. Run with npm run test:arrival.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  let child, browser;
  try {
    child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '0' } });
    const base = await new Promise((resolve, reject) => {
      child.stdout.on('data', d => { const m = String(d).match(/listening on :(\d+)/); if (m) resolve(`http://localhost:${m[1]}`); });
      child.on('error', reject);
    });
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    const args = ['--disable-features=LocalNetworkAccessChecks', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
    if (process.platform === 'darwin') args.push('--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist');
    browser = await chromium.launch({ executablePath, headless: true, args });

    // The second page joins the other team, whose start is on the far side of the map.
    for (const late of [0, 1500]) {
      const page = await (await browser.newContext({ viewport: { width: 800, height: 500 } })).newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route(base + '/client/main.js', async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace('\nanimate();\n', () => `
window.__seen = [];
window.__t = { state, mp, player, camera, controls };
(function look() {
  requestAnimationFrame(look);
  if (!document.body.classList.contains('spice-booting')) window.__seen.push([camera.rotation.y, player.position.x, player.position.z]);
})();
animate();
`);
        await route.fulfill({ response, body });
      });
      // The page asks whether the server is up before it connects. Hold that answer back.
      if (late) await page.route(base + '/', async route => {
        if (route.request().resourceType() === 'fetch') await new Promise(done => setTimeout(done, late));
        await route.continue();
      });
      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__t?.mp.team, null, { timeout: 30000 });
      await page.waitForTimeout(1500);
      const drift = await page.evaluate(() => {
        const [first] = __seen;
        return { frames: __seen.length, turn: Math.max(...__seen.map(s => Math.abs(s[0] - first[0]))), move: Math.max(...__seen.map(s => Math.hypot(s[1] - first[1], s[2] - first[2]))) };
      });
      console.log(`welcome ${late} ms late`, JSON.stringify(drift));
      assert.ok(drift.frames > 10, 'the start screen lifted');
      assert.ok(drift.turn < 0.01 && drift.move < 0.5, `the view stays put after Play appears ${JSON.stringify(drift)}`);

      await page.locator('#overlayCta').click();
      await page.waitForFunction(() => __t.controls.isLocked);
      const again = await page.evaluate(async () => {
        __t.camera.rotation.y = 1.234;
        const before = __t.player.position.clone(), id = __t.mp.socket.id;
        await new Promise(done => setTimeout(done, 300));
        __t.mp.socket.io.engine.close();
        while (!__t.mp.team || __t.mp.socket.id === id) await new Promise(done => setTimeout(done, 50));
        await new Promise(done => setTimeout(done, 500));
        return { yaw: __t.camera.rotation.y, move: __t.player.position.distanceTo(before) };
      });
      console.log('reconnected', JSON.stringify(again));
      assert.ok(Math.abs(again.yaw - 1.234) < 0.01 && again.move < 1, `a reconnect leaves the view alone ${JSON.stringify(again)}`);
      assert.deepEqual(errors, []);
    }
    console.log('arrival ok');
  } finally {
    await browser?.close();
    child?.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
