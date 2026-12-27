// The interactive editor and terrain cache in a real browser, without a socket server.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const staticFiles = require('../static-files');
const World = require('../world');

// Drive the actual player controller with fixed timesteps so a monitor's
// refresh rate cannot hide a snap-to-ground regression on the escarpment.
async function checkDescent(page) {
  const runs = await page.evaluate(async () => {
    const { player, camera, climbing } = await import('/client/main.js');
    const { updateMovement } = await import('/client/movement.js');
    const { keyState, state } = await import('/client/state.js');
    const { position, userData } = player;
    const rim = position.clone(), yaw = camera.rotation.y;
    const results = [];
    for (const fps of [20, 60, 144]) {
      const advance = frames => {
        for (let i = 0; i < frames; i++) updateMovement(1 / fps);
      };
      const reset = () => {
        position.copy(rim);
        camera.rotation.y = yaw;
        userData.velocity.set(0, 0, 0);
        userData.collisionNormal.set(0, 0, 0);
        userData.cliff = null;
        userData.grounded = true;
        userData.jumpBuffer = 0;
        keyState.ShiftLeft = keyState.KeyC = false;
        keyState.KeyW = true;
        climbing.reset();
      };
      reset();
      keyState.ShiftLeft = true;
      advance(fps);
      const edge = userData.cliff === 'edge' && userData.grounded && position.y > rim.y - 2;
      keyState.ShiftLeft = false;
      keyState.KeyC = true;
      advance(fps * 3);
      const grip = !userData.grounded && climbing.state.mode === 'hands' && position.y < rim.y - 20;
      const hold = position.clone();
      keyState.KeyC = keyState.KeyW = false;
      advance(fps);
      const hanging = position.distanceTo(hold) < 0.05 && climbing.state.energy < 1;
      keyState.KeyW = keyState.KeyC = true;
      advance(fps * 11);
      const shelf = position.clone();
      advance(fps * 15);
      const landed = userData.grounded && position.y < 30 && state.surfaceType === 'sand' && state.playerHealth === 100;
      reset();
      position.copy(shelf);
      camera.rotation.y = yaw + Math.PI;
      advance(fps);
      const blocked = userData.cliff === 'wall' && position.y < shelf.y + 3;
      userData.jumpBuffer = 0.14;
      advance(fps * 2);
      const upward = climbing.state.mode === 'hands' && position.y > shelf.y + 8;
      climbing.state.energy = 0;
      keyState.KeyW = false;
      advance(Math.round(fps / 4));
      const falling = !userData.grounded && climbing.state.mode === 'none' && userData.velocity.y < -5;
      results.push({ fps, edge, grip, hanging, landed, blocked, upward, falling });
      reset();
    }
    keyState.KeyW = false;
    return results;
  });
  for (const run of runs) {
    assert.ok(run.edge && run.grip && run.hanging && run.landed && run.blocked && run.upward && run.falling,
      JSON.stringify(run));
  }
  console.log('Shield Wall stop, descent, hang, landing, ascent and grip loss passed at 20, 60 and 144 FPS');
}

(async () => {
  const server = http.createServer(staticFiles(path.resolve(__dirname, '..')));
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/?solo&atlas&seed=abcdef`;
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    browser = await chromium.launch({ executablePath, headless: true });
    const errors = [];
    async function open(options) {
      const page = await browser.newPage(options);
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(url);
      await page.waitForSelector('#atlas[open]');
      return page;
    }
    const page = await open({ viewport: { width: 1280, height: 800 } });
    // The first survey pin should have room for the third-person camera.
    await page.click('[data-region="2"]');
    await page.click('.land');
    await page.waitForFunction(() => document.pointerLockElement);
    const ledge = await page.evaluate(async () => {
      const { camera, player, terrain } = await import('/client/main.js');
      const { x, y, z } = player.position;
      return { x, y, z, solid: GameWorld.isBedrock(terrain, x, z),
        boom: Math.hypot(camera.position.x - x, camera.position.z - z) };
    });
    assert.ok(ledge.solid && ledge.y > 150 && ledge.boom > 7);
    assert.equal(ledge.y, World.groundHeight(World.createTerrain(0xabcdef), ledge.x, ledge.z));
    await checkDescent(page);
    await page.keyboard.press('m');
    await page.waitForSelector('#atlas[open]');
    // Exercise the streaming budget at 95 m/s without modifying the live player.
    const result = await page.evaluate(async () => {
      const { scene, camera, player, renderer, sandMaterial, terrain } = await import('/client/main.js');
      const { updateTerrainTiles, sampleGroundHeight } = await import('/client/terrain.js');
      const heights = [], durations = [];
      for (let frame = 0; frame < 360; frame++) {
        await new Promise(requestAnimationFrame);
        const x = 1900 + frame * 95 / 60, z = 1270;
        const now = performance.now();
        updateTerrainTiles(x, z);
        durations.push(performance.now() - now);
        const y = sampleGroundHeight(x, z);
        camera.position.set(x, y + 25, z);
        camera.rotation.set(-0.25, -Math.PI / 2, 0, "YXZ");
        renderer.render(scene, camera);
        if (frame % 10 !== 0) continue;
        const tiles = scene.children.filter(m => m.material === sandMaterial);
        if (!tiles.some(t => {
          const { min, max } = t.geometry.boundingBox;
          return x >= min.x && x <= max.x && z >= min.z && z <= max.z;
        })) throw new Error('missing ground at ' + x);
        heights.push([x, z, y]);
      }
      updateTerrainTiles(player.position.x, player.position.z, Infinity);
      return { heights, cached: terrain.atlas.sectors.size, p95: durations.sort((a,b) => a-b)[342] };
    });
    const terrain = World.createTerrain(0xabcdef);
    for (const [x,z,y] of result.heights) assert.equal(y, World.groundHeight(terrain, x, z));
    assert.ok(result.cached <= 192);
    console.log('Crossing into the erg, p95 tile update (ms)', result.p95);
    const map = page.locator('#atlas canvas');
    const rect = await map.boundingBox();
    const point = { x: rect.width * 0.9, y: rect.height * 0.75 };
    await page.click('[data-mode="paint"]');
    await page.click('[data-region="3"]');
    await map.click({ position: point });
    await page.waitForSelector('.undo:enabled');
    await page.click('.undo');
    assert.ok(await page.locator('.undo').isDisabled());
    await map.click({ position: point });
    await page.waitForSelector('.undo:enabled');
    await page.click('.land');
    await page.waitForFunction(() => document.pointerLockElement);
    assert.ok(new URL(page.url()).searchParams.has('chart'));
    const checkLocation = async () => page.evaluate(async () => {
      const { terrain } = await import('/client/main.js');
      return GameWorld.isBedrock(terrain, 3200, 2000);
    });
    assert.equal(await checkLocation(), true);
    await page.keyboard.press('m');
    await page.waitForSelector('#atlas[open]');
    await page.reload();
    await page.waitForSelector('#atlas[open]');
    assert.equal(await checkLocation(), true);
    await page.click('[data-mode="paint"]');
    await page.click('.reset');
    await page.click('.land');
    assert.equal(await checkLocation(), false);
    assert.equal(new URL(page.url()).searchParams.has('chart'), false);
    await page.close();

    const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.locator('[data-region="3"]').tap();
    await phone.locator('.land').tap();
    await phone.waitForSelector('#overlay.hidden', { state: 'attached' });
    await phone.locator('#atlasToggle').tap();
    await phone.waitForSelector('#atlas[open]');
    assert.deepEqual(errors, []);
    console.log('Atlas painting, undo, link reload, restore and touch navigation passed');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
