// The interactive editor and terrain cache in a real browser, without a socket server.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const staticFiles = require('../server/static-files');
const World = require('../shared/world');

// Drive the actual player controller with fixed timesteps so a monitor's
// refresh rate cannot hide a snap-to-ground regression on the escarpment.
async function checkDescent(page) {
  const runs = await page.evaluate(async () => {
    const { player, camera, climbing } = await import('/client/main.js');
    const { updateMovement } = await import('/client/player/movement.js');
    const { keyState, state } = await import('/client/state.js');
    const { renderCamera, updateCameraRig } = await import('/client/player/camera.js');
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
      const checkLook = (move = false) => {
        const aim = camera.quaternion.clone();
        const heading = camera.rotation.y;
        if (move) advance(1);
        updateCameraRig(1 / fps);
        const view = renderCamera();
        const offset = view.position.clone().sub(position);
        const lateral = offset.x * Math.cos(heading) - offset.z * Math.sin(heading);
        if (view.quaternion.angleTo(aim) > 1e-5 || Math.abs(lateral) > 2.1) {
          throw Error('Climbing took over the view at ' + fps + ' FPS');
        }
      };
      const pitch = camera.rotation.x;
      for (const turn of [0, 0.35, Math.PI, 0]) {
        camera.rotation.set(pitch + (turn ? 0.24 : 0), yaw + turn, 0, 'YXZ');
        checkLook();
      }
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
      // Jump into the wall and lose grip on the very next frame. Check the
      // rendered view as well as the orientation owned by the input controls.
      reset();
      position.copy(shelf);
      camera.rotation.y = yaw + Math.PI;
      advance(fps);
      checkLook();
      userData.jumpBuffer = 0.14;
      for (let i = 0; i < fps && climbing.state.mode !== 'hands'; i++) {
        checkLook(true);
      }
      if (climbing.state.mode !== 'hands' || userData.cliff !== 'grip') throw Error('Missed wall on jump');
      const before = camera.quaternion.clone();
      document.dispatchEvent(new MouseEvent('mousemove', { movementX: 70, movementY: -32 }));
      if (camera.quaternion.angleTo(before) < 0.01) throw Error('Mouse look blocked on grip');
      climbing.state.energy = 0;
      checkLook(true);
      if (climbing.state.mode === 'hands') throw Error('Expected a one-frame grip');
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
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
  console.log('Shield Wall descent, landing, ascent, manual look and one-frame grip passed at 20, 60 and 144 FPS');
}

// Traverse both doors with the ordinary movement controller. The only
// repositioning is the start of each run, at the foot of the scramble.
async function checkSietch(page) {
  await page.evaluate(async () => {
    const { player, terrain, camera, climbing, scene, sietchDoors } = await import('/client/main.js');
    const { state, keyState } = await import('/client/state.js');
    const { DOORS } = await import('/client/world/arrakis/sietch-site.js');
    const { sampleGroundHeight } = await import('/client/world/arrakis/terrain.js');
    const { updateMovement } = await import('/client/player/movement.js');
    const { position, userData } = player;
    const rim = position.clone(), yaw = camera.rotation.y;
    const site = terrain.overlook.site;
    if (!site || !scene.getObjectByName('Shield Wall sietch')?.visible) throw Error('Missing sietch');
    const across = () => site.z - position.z;
    const out = () => position.x - site.x;
    const reset = () => {
      climbing.reset();
      userData.velocity.set(0, 0, 0);
      userData.collisionNormal.set(0, 0, 0);
      userData.cliff = null;
      userData.grounded = true;
      userData.jumpBuffer = 0;
    };
    // Nothing outside may give the sietch away, and both seals start shut.
    if (/sietch/i.test(terrain.overlook.note || '')) throw Error('The overlook note points at the sietch');
    if (sietchDoors.doors.length !== 2 || sietchDoors.doors.some(d => d.open)) throw Error('Door seals should start shut');
    const setDoors = (open) => {
      sietchDoors.doors.forEach((door, i) => { sietchDoors.setOpen(i, open); door.open = open ? 1 : 0; });
    };
    for (const fps of [20, 60, 144]) {
      // Walking at a shut seal goes nowhere, from either side.
      function stopped(angle, door, inside) {
        camera.rotation.y = angle;
        keyState.KeyW = true;
        for (let i = 0; i < 2.5 * fps; i++) updateMovement(1 / fps);
        keyState.KeyW = false;
        for (let i = 0; i < 0.38 * fps; i++) updateMovement(1 / fps);
        if (inside ? out() > door.v - 0.4 : out() < door.v + 0.4) {
          throw Error('Walked through a shut door seal at ' + fps + ' FPS at ' + position.toArray());
        }
      }
      // Press E beside a seal and wait for it to slide.
      function press(door, open) {
        sietchDoors.update(1 / fps, false);
        if (!/door seal/.test(sietchDoors.prompt)) throw Error('No door prompt at ' + position.toArray());
        sietchDoors.update(1 / fps, true);
        for (let i = 0; i < 1.4 * fps; i++) sietchDoors.update(1 / fps, false);
        if (door.open !== (open ? 1 : 0)) throw Error('Door seal did not ' + (open ? 'open' : 'close') + ' at ' + fps + ' FPS');
      }
      function walk(angle, arrived, level, jump = false) {
        camera.rotation.y = angle;
        keyState.KeyW = true;
        let climbed = false;
        for (let i = 0; i < 12 * fps && !arrived(); i++) {
          if (jump && i === Math.ceil(fps * 0.15)) {
            for (const event of ['keydown', 'keyup']) {
              document.dispatchEvent(new KeyboardEvent(event, { code: 'Space' }));
            }
          }
          updateMovement(1 / fps);
          if (climbing.state.mode === 'hands') climbed = true;
        }
        keyState.KeyW = false;
        for (let i = 0; i < 0.38 * fps; i++) updateMovement(1 / fps);
        if (!arrived() || !userData.grounded || Math.abs(position.y - site.y - level) > 1 ||
            state.playerHealth !== 100 || climbed !== jump) {
          throw Error('Sietch traversal failed at ' + fps + ' FPS on level ' + level + ' at across ' + across().toFixed(2) +
            ', out ' + out().toFixed(2) + ', height ' + (position.y - site.y).toFixed(2) + (userData.grounded ? '' : ', airborne'));
        }
      }
      position.set(site.x + 90, 0, site.z - 34);
      position.y = sampleGroundHeight(position.x, position.z);
      reset();
      walk(Math.PI / 2, () => out() < 76.7, -134, true);
      walk(Math.PI / 2, () => out() < 59, -84, true);
      const [upper, lower] = sietchDoors.doors;
      setDoors(false);
      sietchDoors.update(1 / fps, false);
      if (sietchDoors.prompt) throw Error('Door prompt shows from ' + (out() - lower.v).toFixed(1) + ' m away');
      stopped(Math.PI / 2, lower, false);
      press(lower, true);
      walk(Math.PI / 2, () => out() < -24, 0);
      // The seal shuts itself once its opener has gone.
      sietchDoors.update(1 / fps, false);
      for (let i = 0; i < 1.4 * fps; i++) sietchDoors.update(1 / fps, false);
      if (lower.open) throw Error('Lower door seal stayed open');
      walk(Math.PI, () => across() < 1, 0);
      if (sampleGroundHeight(position.x, position.z) < position.y + 16) throw Error('Missing rock above the hall');
      // Out through the upper seal and back in.
      walk(-Math.PI / 2, () => out() > -3, 0);
      stopped(-Math.PI / 2, upper, true);
      press(upper, true);
      walk(-Math.PI / 2, () => out() > 19, 0);
      walk(Math.PI / 2, () => out() < -31, 0);
      // The lookout: through the hall's side door and up its stair.
      walk(Math.PI, () => across() < -15.4, 0);
      walk(-Math.PI / 2, () => out() > -4, 11);
      if (sampleGroundHeight(position.x, position.z) < position.y + 5) throw Error('Missing rock above the lookout');
      walk(Math.PI / 2, () => out() < -31, 0);
      walk(0, () => across() > -6, 0);
      walk(-Math.PI / 2, () => out() > -27.6, 0);
      // The quarters: along the spine and into a cell.
      walk(0, () => across() > 49.9, 0);
      walk(-Math.PI / 2, () => out() > -21.5, 0);
      if (sampleGroundHeight(position.x, position.z) < position.y + 5) throw Error('Missing rock above the quarters');
      walk(Math.PI / 2, () => out() < -24.6, 0);
      // The water cache: down its stair to the edge of the basin.
      walk(0, () => across() > 97, -14);
      if (sampleGroundHeight(position.x, position.z) < position.y + 12) throw Error('Missing rock above the water cache');
      walk(Math.PI, () => across() < 36, 0);
      setDoors(true);
      walk(-Math.PI / 2, () => out() > 55, -84);
      setDoors(false);
    }
    sietchDoors.update(0, false);
    position.copy(rim);
    camera.rotation.y = yaw;
    reset();
  });
  console.log('Sietch climbs, door seals, lookout, quarters, water cache and stair traversal passed at 20, 60 and 144 FPS');
}

// Fly the same route through the pass with the actual movement and input
// handlers. The camera can turn independently of the pilot.
async function checkGlider(page) {
  const flights = await page.evaluate(async () => {
    const { player, camera, climbing, terrain, sandMaterial, scene } = await import('/client/main.js');
    const { MAX_RIDGE_LIFT, sampleRidgeLift } = await import('/client/world/arrakis/ridge-lift.js');
    const { updateMovement, isHolstered } = await import('/client/player/movement.js');
    const { glider, state, ui } = await import('/client/state.js');
    const { refreshHud } = await import('/client/hud.js');
    const { tryPrimaryAttack } = (await import('/client/main.js')).weaponController;
    const { position, userData } = player;
    const start = position.clone(), yaw = camera.rotation.y;
    const results = [];
    const key = (code, down) => document.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    const tap = code => { key(code, true); key(code, false); };
    const { uWind, uGust } = sandMaterial.userData.uniforms;
    const wind = uWind.value, gust = uGust.value;
    const face = { x: -175, y: 180, z: -3010 };
    const breeze = sampleRidgeLift(terrain, face, wind, 0.12);
    if (sampleRidgeLift(terrain, face, wind, 1) !== MAX_RIDGE_LIFT ||
        !(breeze > 2.9 && breeze < MAX_RIDGE_LIFT) ||
        sampleRidgeLift(terrain, face, wind, 0) ||
        sampleRidgeLift(terrain, face, wind.clone().negate(), 1) ||
        sampleRidgeLift(terrain, { ...face, y: 450 }, wind, 1) ||
        sampleRidgeLift(terrain, { ...face, y: 25 }, wind, 1) ||
        sampleRidgeLift(terrain, start, wind, 1)) throw Error('Ridge wind or altitude mask failed');
    if (!scene.getObjectByName('Ridge sand')?.visible) throw Error('Missing wind cues at the rim');

    function flyPass(fps, ridge, coast = false) {
      // Cross the wall even at the minimum gust used by the weather cycle.
      uGust.value = coast && fps === 60 ? 0.12 : 0.75;
      const step = () => updateMovement(1 / fps);
      position.copy(start);
      camera.rotation.y = yaw;
      userData.velocity.set(0, 0, 0);
      userData.collisionNormal.set(0, 0, 0);
      userData.grounded = true;
      climbing.reset();
      if (fps === 60) {
        tap('Space');
        for (let i = 0; i < 12; i++) step();
        tap('Space');
      } else {
        key('Space', true);
        for (let i = 0; i < fps * 0.25; i++) step();
        key('Space', false);
      }
      const launched = glider.active && !userData.grounded && isHolstered() && !tryPrimaryAttack();
      camera.rotation.y += 0.8;
      // The early turn takes the middle of the pass. The later turn
      // stays in the updraft at the same airspeed.
      for (let i = 0; i < fps * (ridge ? 5.75 : 3); i++) step();
      const straight = glider.spread === 1 && Math.abs(glider.yaw - yaw) < 0.01 &&
        position.x > start.x + 80 && Math.abs(position.z - start.z) < 10 && userData.velocity.y > -5;
      camera.rotation.y = yaw;
      if (coast) {
        // Check world altitude, not clearance above the rising terrain.
        if (!launched || !straight) throw Error('Failed straight launch at ' + fps);
        const approachY = position.y;
        for (let i = 0; i < fps * 16; i++) {
          step();
          if (!glider.active || Math.abs(glider.yaw - yaw) > 0.01 ||
              Math.abs(camera.rotation.y - yaw) > 0.01 || glider.speed > 35.1) {
            throw Error('Coasting changed heading, accelerated or hit the wall at ' + fps);
          }
          if (i === fps * 2) {
            refreshHud();
            const climb = userData.velocity.y;
            if (climb < 5 || ui.ridgeHud.hidden || ui.ridgeValue.textContent !== '+' + climb.toFixed(1) + ' m/s') {
              throw Error('Missing climb or incorrect vertical speed at ' + fps);
            }
          }
          if (i === fps * 7 && (position.y < approachY + 75 || position.x < 0)) {
            throw Error('Failed to climb above the first crest at ' + fps);
          }
        }
        if (userData.velocity.y >= 0 || position.x < 300) throw Error('Did not glide beyond the lift band');
        tap('Space'); // fold
        return;
      }
      key('KeyD', true);
      for (let i = 0; i < Math.round(fps * (ridge ? 1.5 : 1.6)); i++) step();
      key('KeyD', false);
      const turned = glider.bank > 0.5 && userData.velocity.z > 25;
      let flared = false, braking = false, climbFrames = 0;
      for (let i = 0; glider.active && i < fps * 160; i++) {
        if (!braking && glider.height < 15) {
          key('KeyS', true);
          braking = true;
        }
        step();
        if (glider.ridgeLift > 0 && userData.velocity.y > 5) climbFrames++;
        if (glider.speed > 35.1) throw Error('Ridge lift increased cruise speed');
        if (braking && glider.active && glider.speed < 25 && userData.velocity.y > -3) flared = true;
      }
      const climbSeconds = climbFrames / fps;
      if (ridge ? climbSeconds < 7 : climbSeconds > 2) {
        throw Error('Wrong climb duration at ' + fps + ' FPS: ' + climbSeconds);
      }
      refreshHud();
      const landed = !glider.active && !glider.ridgeLift && ui.ridgeHud.hidden &&
        userData.grounded && !isHolstered() &&
        glider.age > 45 && position.z > start.z + 1450 && state.playerHealth === 100 && state.surfaceType === 'sand';
      const stop = position.clone();
      for (let i = 0; i < fps; i++) step();
      key('KeyS', false);
      tap('KeyG');
      const stayed = position.distanceTo(stop) < 2 && !glider.active;
      results.push({ fps, ridge, launched, straight, turned, flared, landed, stayed });
    }
    for (const fps of [20, 60, 144]) {
      flyPass(fps, true, true);
      flyPass(fps, false);
      flyPass(fps, true);
    }
    uGust.value = gust;
    const floor = position.clone();
    const advance = frames => {
      for (let i = 0; i < frames; i++) updateMovement(1 / 60);
    };
    key('Space', true);
    advance(60);
    key('Space', false);
    if (!userData.grounded || glider.active) throw Error('Ordinary jump deployed glider');

    position.y += 120;
    userData.grounded = false;
    userData.coyoteTimer = 0; // Simulate mid-flight, beyond the ledge jump window.
    tap('Space');
    camera.rotation.x = -0.28; // W follows the view. Start at level pitch after looking down the cliff.
    key('KeyW', true);
    advance(180);
    key('KeyW', false);
    if (!glider.active || glider.speed > 36 || userData.velocity.y < -5) throw Error('Forward caused a dive');
    key('KeyC', true);
    advance(90);
    key('KeyC', false);
    if (glider.speed < 46 || userData.velocity.y > -10) throw Error('Dive did not gain speed');
    key('KeyS', true);
    advance(48);
    key('KeyS', false);
    if (glider.speed > 40 || userData.velocity.y < 0) throw Error('Pull-up did not trade speed for lift');
    tap('Space');
    advance(12);
    if (glider.active || userData.grounded) throw Error('Fold failed');
    tap('Space');
    advance(36);
    if (!glider.active || glider.spread !== 1) throw Error('Redeploy failed');
    tap('Space');

    // A very late opening still hits the ground hard.
    position.copy(floor);
    position.y += 9;
    userData.grounded = false;
    userData.velocity.set(0, -90, 0);
    tap('KeyG');
    const opened = glider.active;
    for (let i = 0; i < 15 && !userData.grounded; i++) updateMovement(1 / 60);
    if (!opened || glider.active || state.playerHealth >= 100) throw Error('Late opening bypassed impact');
    return results;
  });
  for (const flight of flights) {
    assert.ok(flight.launched && flight.straight && flight.turned && flight.flared &&
      flight.landed && flight.stayed, JSON.stringify(flight));
  }
  console.log('Glider launch, coast, ridge lift, bank, dive, flare, fold, redeploy and landing checks passed');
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
    // The static test server lacks the game server's generated world seed.
    await page.route(new URL('/seed.js', url).href, route =>
      route.fulfill({ contentType: 'text/javascript', body: 'window.SPICE_SERVER_SEED = 0xabcdef;' }));
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(url);
      await page.waitForSelector('#atlas[open]');
      return page;
    }
    async function checkAtlasLocation(page) {
      const marker = await page.evaluate(async () => {
        const { player } = await import('/client/main.js');
        const chart = document.querySelector('#atlas .chart').getBoundingClientRect();
        const dot = document.querySelector('#atlas .here').getBoundingClientRect();
        return {
          dx: dot.x + dot.width / 2 - chart.x - chart.width * (0.5 + player.position.x / GameWorld.Atlas.SIZE),
          dz: dot.y + dot.height / 2 - chart.y - chart.height * (0.5 + player.position.z / GameWorld.Atlas.SIZE),
          atlas: document.querySelector('#atlasToggle').getBoundingClientRect().top,
          admin: document.querySelector('#adminToggle').getBoundingClientRect().top,
        };
      });
      assert.ok(Math.abs(marker.dx) < 1 && Math.abs(marker.dz) < 1, JSON.stringify(marker));
      assert.equal(marker.atlas, 64);
      assert.ok(marker.admin > marker.atlas);
    }
    const page = await open({ viewport: { width: 1280, height: 800 } });
    await checkAtlasLocation(page);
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
    await checkSietch(page);
    await checkGlider(page);
    await page.keyboard.press('m');
    await page.waitForSelector('#atlas[open]');
    // Exercise the streaming budget at 95 m/s without modifying the live player.
    const result = await page.evaluate(async () => {
      const { scene, camera, player, renderer, sandMaterial, terrain } = await import('/client/main.js');
      const { updateTerrainTiles, sampleGroundHeight } = await import('/client/world/arrakis/terrain.js');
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
      return GameWorld.isBedrock(terrain, 4800, 3000);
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
    // Fly from the low plain over a high crown, then out over the far face.
    const crossing = await page.evaluate(async () => {
      const { flight, player, camera, terrain } = await import('/client/main.js');
      flight.boarded(flight.crafts[0].id);
      const x = -2844, z = -2850;
      player.position.set(x, GameWorld.groundHeight(terrain, x, z), z);
      camera.rotation.set(0, Math.PI, 0, "YXZ");
      const input = { active: true, turn: 0, forward: 0, climb: 1, jet: false };
      for (let i = 0; i < 500; ++i) flight.fly(0.05, input);
      const high = player.position.y;
      Object.assign(input, { climb: 0, forward: 1, jet: true });
      let clearance = Infinity;
      for (let i = 0; i < 280; ++i) {
        flight.fly(0.05, input);
        const p = player.position;
        clearance = Math.min(clearance, p.y - GameWorld.groundHeight(terrain, p.x, p.z));
      }
      return { high, clearance, endY: player.position.y, endZ: player.position.z };
    });
    assert.equal(crossing.high, require('../shared/tuning').raptorMaxElevation);
    assert.ok(crossing.endZ > -1610 && crossing.clearance > 60 && crossing.endY > crossing.high - 10, JSON.stringify(crossing));
    console.log('Raptor crossed the Shield Wall with', Math.round(crossing.clearance), 'm clearance');
    await page.close();

    const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.locator('[data-region="3"]').tap();
    await phone.locator('.land').tap();
    await phone.waitForSelector('#overlay.hidden', { state: 'attached' });
    await phone.locator('#atlasToggle').tap();
    await phone.waitForSelector('#atlas[open]');
    await checkAtlasLocation(phone);
    await phone.locator('[data-region="2"]').tap();
    await phone.locator('.land').tap();
    const pilot = await phone.evaluateHandle(async () => ({
      player: (await import('/client/main.js')).player,
      glider: (await import('/client/state.js')).glider,
    }));
    await phone.waitForFunction(({ player }) => player.getObjectByName('Stowed glider')?.visible, pilot);
    await phone.locator('.mc-jump').tap();
    await phone.waitForFunction(({ player }) => !player.userData.grounded, pilot);
    await phone.locator('.mc-jump').tap();
    await phone.waitForFunction(({ glider, player }) =>
      glider.active && glider.spread === 1 && player.getObjectByName('Fabric glider')?.visible, pilot);
    const span = await pilot.evaluate(({ player }) => {
      const wing = player.getObjectByName('Glider sail');
      const { geometry } = wing.children[0];
      geometry.computeBoundingBox();
      return 2 * geometry.boundingBox.max.x * wing.scale.x;
    });
    assert.ok(Math.abs(span - 12.8) < 0.01, 'compact deployed wingspan: ' + span);
    assert.equal(await pilot.evaluate(({ player }) => player.getObjectByName('Stowed glider').visible), false);
    assert.equal(await phone.locator('.mc-attack').isVisible(), false);
    assert.equal(await phone.locator('.mc-dive').isVisible(), true);
    assert.equal(await phone.locator('.mc-jump').textContent(), 'Fold');
    await phone.locator('.mc-jump').tap();
    assert.equal(await phone.locator('.mc-dive').isVisible(), false);
    assert.equal(await phone.locator('.mc-jump').textContent(), 'Jump');
    await phone.waitForFunction(({ player }) =>
      !player.getObjectByName('Fabric glider').visible && player.getObjectByName('Stowed glider').visible, pilot);
    assert.deepEqual(errors, []);
    console.log('Atlas painting, undo, link reload, restore and touch navigation passed');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(err => { console.error(err); process.exitCode = 1; });
