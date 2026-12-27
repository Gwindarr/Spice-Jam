// Plays the game in a real browser: climbing, holstering, weapons, worm riding and flight in solo
// play, then two connected players. Run with npm run test:play. Prints the frame rate it saw.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

const HOOK = `
window.__t = { trainingDummy, lasgunBeam, THREE, ray: raycastWorldCollision, state, mp, player, camera, controls, worm, climbing, flight, wormRide, remotePlayers,
  monuments: rockMonuments, samplePlayerGroundHeight, sampleGroundHeight };
animate();
`;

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
    const args = ['--disable-features=LocalNetworkAccessChecks', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'];
    if (process.platform === 'darwin') args.push('--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist');
    if (process.env.UNCAPPED) args.push('--disable-gpu-vsync', '--disable-frame-rate-limit'); // for measuring headroom
    browser = await chromium.launch({ executablePath, headless: true, args });

    async function open(query) {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.route(base + '/client/main.js', async route => {
        const response = await route.fetch();
        const body = await response.text();
        assert.ok(body.includes('\nanimate();\n'), 'startup hook');
        await route.fulfill({ response, body: body.replace('\nanimate();\n', () => HOOK) });
      });
      await page.goto(`${base}/?seed=abcdef${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__t);
      await page.locator('#overlayCta').click();
      await page.waitForFunction(() => window.__t.controls.isLocked);
      return page;
    }
    const read = page => page.evaluate(() => {
      const t = window.__t, p = t.player.position, d = t.player.userData;
      return {
        x: p.x, y: p.y, z: p.z, up: p.y - t.sampleGroundHeight(p.x, p.z), hp: t.state.playerHealth, climb: t.climbing.state.mode,
        knifeInHand: d.knifeRoot.visible, stowed: Boolean(d.stowed?.knife.visible), weapon: t.state.equippedWeapon,
        riding: t.wormRide.active, piloting: t.flight.piloting, mode: t.flight.mode, speed: t.flight.speed,
      };
    });
    const place = (page, x, z, yaw) => page.evaluate(([x, z, yaw]) => {
      const t = window.__t;
      t.player.position.set(x, t.samplePlayerGroundHeight(x, z), z);
      t.player.userData.velocity.set(0, 0, 0);
      t.camera.rotation.set(-0.1, yaw, 0);
      t.state.spawnProtectionTimer = 0;
      t.state.playerHealth = 100;
    }, [x, z, yaw]);
    const tap = async (page, key, ms = 160) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
    const until = async (page, what, test, timeout = 15000) => {
      const end = Date.now() + timeout;
      for (;;) {
        const now = await read(page);
        if (test(now)) return now;
        if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(now)}`);
        await page.waitForTimeout(100);
      }
    };
    // Board the craft the player is standing beside, take off, fly, land and get out.
    async function flyAndLand(page) {
      await tap(page, 'KeyE');
      await until(page, 'boards the craft', s => s.piloting);
      await tap(page, 'Space', 1500);
      const high = await until(page, 'takes off', s => s.mode !== 'landed' && s.up > 10);
      await tap(page, 'KeyE');
      assert.ok((await read(page)).piloting, 'cannot step out in the air');
      await page.keyboard.down('KeyW');
      await until(page, 'reaches cruise speed', s => s.speed > 40);
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyS');
      const down = await until(page, 'lands', s => s.mode === 'landed', 30000);
      await page.keyboard.up('KeyS');
      assert.ok(Math.hypot(down.x - high.x, down.z - high.z) > 30, 'flew somewhere');
      await tap(page, 'KeyE');
      return until(page, 'gets out', s => !s.piloting);
    }

    // ── Solo ──
    const solo = await open('&solo');
    await place(solo, -690, -690, 0);
    await tap(solo, 'KeyH');
    await until(solo, 'holsters', s => s.stowed && !s.knifeInHand);
    await tap(solo, 'KeyH');
    await until(solo, 'draws', s => !s.stowed && s.knifeInHand);
    for (const [key, weapon] of [['Digit2', 'maula'], ['Digit3', 'lasgun'], ['Digit1', 'knife']]) {
      await tap(solo, key);
      await solo.mouse.down(); await solo.waitForTimeout(400); await solo.mouse.up();
      await until(solo, 'switches to ' + weapon, s => s.weapon === weapon);
    }

    // Hands stay on the weapon, and shots leave the barrel and land, from point-blank to far.
    const gaps = page => page.evaluate(() => {
      const { THREE, player, lasgunBeam } = window.__t, arms = player.userData.armState, gun = arms.weapons.lasgun;
      player.updateMatrixWorld(true);
      const at = (x, y) => gun.localToWorld(new THREE.Vector3(x, y, 0));
      const hand = side => arms.arms[side].hand.getWorldPosition(new THREE.Vector3());
      let left = Infinity;
      for (let y = 0.8; y <= 1.36; y += 0.01) left = Math.min(left, hand('left').distanceTo(at(-0.24, y)));
      const barrel = at(0, 1).sub(at(0, 0)).normalize();
      return { right: hand('right').distanceTo(at(-0.34, 0.66)), left,
        beamAngle: new THREE.Vector3(0, 1, 0).applyQuaternion(lasgunBeam.group.quaternion).angleTo(barrel) * 57.3 };
    });
    const dummy = () => solo.evaluate(() => { const d = window.__t.trainingDummy; return { x: d.group.position.x, z: d.group.position.z, health: d.health, dead: d.dead }; });
    for (const [key, weapon] of [['Digit2', 'maula'], ['Digit3', 'lasgun'], ['Digit1', 'knife']]) {
      await tap(solo, key);
      for (const range of weapon === 'knife' ? [2.5, 4.5] : [2.5, 4, 6, 25]) {
        const d = await dummy();
        await place(solo, d.x, d.z + range, 0);
        await solo.evaluate(() => { const { state, trainingDummy } = window.__t; trainingDummy.health = 100; trainingDummy.poisonTimer = 0; state.maulaLoaded = true; state.maulaReserveAmmo = 3; state.maulaReloadTimer = 0; state.maulaCooldown = 0; state.lasgunCharge = 1; });
        // Turn until the crosshair is on the target; the camera orbits, so this takes a few frames.
        for (let i = 0; i < 12; i += 1) {
          await solo.evaluate(() => {
            const { THREE, camera, trainingDummy } = window.__t;
            const to = trainingDummy.targetPivot.getWorldPosition(new THREE.Vector3()).sub(camera.position);
            camera.rotation.set(Math.atan2(to.y, Math.hypot(to.x, to.z)), Math.atan2(-to.x, -to.z), 0, 'YXZ');
          });
          await solo.waitForTimeout(30);
        }
        await solo.mouse.down();
        await solo.waitForTimeout(200);
        if (weapon === 'lasgun') {
          const g = await gaps(solo);
          assert.ok(g.right < 0.1 && g.left < 0.1, `hands on the lasgun at ${range}: ${JSON.stringify(g)}`);
          if (range > 5) assert.ok(g.beamAngle < 3, 'the beam follows the barrel: ' + JSON.stringify(g));
        }
        await solo.mouse.up();
        await solo.waitForTimeout(700);
        const after = await dummy();
        assert.ok(after.dead || after.health < 95, `${weapon} hits at ${range}: ${JSON.stringify(after)}`);
        if (after.dead) await solo.waitForFunction(() => !window.__t.trainingDummy.dead, {}, { timeout: 30000 });
      }
    }

    // Putting the lasgun away stops the beam.
    await tap(solo, 'Digit3');
    await solo.evaluate(() => { window.__t.state.lasgunCharge = 1; });
    await solo.mouse.down();
    await solo.waitForFunction(() => window.__t.state.lasgunFiring);
    await tap(solo, 'KeyH');
    await solo.waitForTimeout(300);
    assert.ok(await solo.evaluate(() => !window.__t.state.lasgunFiring && !window.__t.lasgunBeam.group.visible), 'holstering stops the beam');
    await solo.mouse.up();
    await tap(solo, 'KeyH');
    await tap(solo, 'Digit1');

    // Jump onto the first spire formation and climb it.
    const spire = await solo.evaluate(() => { const m = window.__t.monuments[0]; return { x: m.x, z: m.z }; });
    await place(solo, spire.x + 30, spire.z, Math.PI / 2);
    await solo.keyboard.down('KeyW');
    await solo.waitForTimeout(2500);
    await tap(solo, 'Space');
    const wall = await until(solo, 'jump latches onto rock', s => s.climb === 'hands');
    assert.ok(wall.stowed, 'weapon is put away while climbing');
    const high = await until(solo, 'climbs', s => s.y > wall.y + 12);
    await solo.keyboard.up('KeyW');
    assert.ok(high.hp > 0);

    // Mount a worm that is leaving, then leap off.
    await place(solo, -450, -450, 0.6);
    await solo.evaluate(() => {
      const { worm, player } = window.__t, p = player.position;
      worm.state = 'retreat'; worm.retreatTime = 0;
      worm.position.set(p.x + 22, 0, p.z - 8); worm.velocity.set(6, 0, -6);
      worm.targetHotspot = p.clone().set(p.x + 900, 0, p.z - 900);
    });
    await solo.waitForTimeout(400);
    await tap(solo, 'KeyE');
    await until(solo, 'mounts the worm', s => s.riding);
    await solo.waitForTimeout(2500);
    await tap(solo, 'Space');
    await until(solo, 'leaps off the worm', s => !s.riding);

    const pad = await solo.evaluate(() => { const g = window.__t.flight.crafts[0].model.group.position; return { x: g.x, z: g.z }; });
    await place(solo, pad.x + 9, pad.z, Math.PI / 2);
    await solo.waitForTimeout(400);
    await flyAndLand(solo);

    // Frame rate over the open desert.
    await place(solo, -560, -570, 2.9);
    const fps = await solo.evaluate(() => new Promise(resolve => {
      const times = []; let last = performance.now();
      const tick = now => { times.push(now - last); last = now; if (times.length < 300) requestAnimationFrame(tick); else {
        times.sort((a, b) => a - b);
        resolve({ typical: Math.round(1000 / times[150]), slowest1Percent: Math.round(1000 / times[296]) }); } };
      requestAnimationFrame(tick);
    }));

    // Fly at a rock formation off-centre at full speed: the hull must stay out of the rock.
    await place(solo, pad.x + 9, pad.z, Math.PI / 2);
    await solo.evaluate(() => { const t = window.__t, c = t.flight.crafts[0]; Object.assign(c, { x: c.pad.x, y: null, z: c.pad.z }); });
    await solo.waitForTimeout(400);
    await tap(solo, 'KeyE');
    await until(solo, 'boards again', s => s.piloting);
    await solo.evaluate(([x, z]) => {
      const t = window.__t, c = t.flight.crafts[0], o = new t.THREE.Vector3(), d = new t.THREE.Vector3();
      t.player.position.set(x - 30, t.sampleGroundHeight(x - 30, z - 150) + 12, z - 150);
      c.yaw = 0.3; c.mode = 'hover';
      t.camera.rotation.set(0, c.yaw + Math.PI, 0);
      t.deepest = 0;
      const tick = () => {
        requestAnimationFrame(tick);
        const p = t.player.position, f = [Math.sin(c.yaw), Math.cos(c.yaw)];
        for (const [vx, vz, reach] of [[f[0], f[1], 11.5], [f[1], -f[0], 5.5], [-f[1], f[0], 5.5]]) {
          for (const up of [3, 6]) {
            const hit = t.ray(o.set(p.x, p.y + up, p.z), d.set(vx, 0, vz), reach);
            if (hit) t.deepest = Math.max(t.deepest, reach - hit.distance);
          }
        }
      };
      tick();
    }, [spire.x, spire.z]);
    await solo.keyboard.down('KeyW'); await solo.keyboard.down('ShiftLeft');
    await solo.waitForTimeout(3500);
    await solo.keyboard.up('ShiftLeft'); await solo.keyboard.up('KeyW');
    const deepest = await solo.evaluate(() => window.__t.deepest);
    assert.ok(deepest < 1.5, `the hull went ${deepest.toFixed(1)} units into rock`);
    await solo.context().close();

    // ── Two connected players ──
    const a = await open(''), b = await open('');
    for (const page of [a, b]) {
      await page.waitForFunction(() => window.__t.mp.connected);
      await page.evaluate(() => { window.__corrections = 0; window.__t.mp.socket.on('positionCorrection', () => { window.__corrections++; }); });
    }
    const idA = await a.evaluate(() => window.__t.mp.socket.id);
    // What B sees of A and of A's craft.
    const seen = () => b.evaluate(id => {
      const t = window.__t, rp = t.remotePlayers.get(id);
      const craft = t.flight.crafts.find(c => c.id === rp?.data.team) || t.flight.crafts.find(c => c.occupant === id);
      const g = craft?.model.group.position;
      return rp && { visible: rp.mesh.visible, holstered: Boolean(rp.data.holstered), stowed: Boolean(rp.mesh.userData.stowed?.knife.visible),
        inHand: rp.mesh.userData.knifeRoot.visible, swing: rp.mesh.userData.armState.swing, stride: rp.mesh.userData.strideAmount, aimPitch: rp.data.aimPitch,
        x: rp.mesh.position.x, y: rp.mesh.position.y, z: rp.mesh.position.z, occupied: craft?.occupant === id, craft: g && { x: g.x, y: g.y, z: g.z } };
    }, idA);
    const untilSeen = async (what, test, timeout = 10000) => {
      const end = Date.now() + timeout;
      for (;;) { const s = await seen(); if (s && test(s)) return s; if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`); await b.waitForTimeout(100); }
    };
    await untilSeen('B sees A', s => s.visible);
    await tap(a, 'KeyH');
    await untilSeen('B sees A holster', s => s.holstered && s.stowed && !s.inHand);
    await tap(a, 'KeyH');
    await untilSeen('B sees A draw', s => s.inHand && !s.stowed);
    await a.evaluate(() => { window.__t.camera.rotation.x = 0.4; });
    await untilSeen('B sees where A aims', s => Math.abs(s.aimPitch - 0.4) < 0.05);
    await a.evaluate(() => { window.__t.camera.rotation.x = -0.1; });
    await a.mouse.down(); await a.mouse.up();
    await untilSeen('B sees A swing', s => s.swing < 1, 2000);
    // Walk A to its own craft in steps the server accepts.
    for (;;) {
      const left = await a.evaluate(() => {
        const t = window.__t, c = t.flight.crafts.find(c => c.id === t.mp.team).model.group.position, p = t.player.position;
        const dx = c.x + 9 - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
        if (d > 1) { const s = Math.min(d, 1.6); p.x += dx / d * s; p.z += dz / d * s; p.y = t.samplePlayerGroundHeight(p.x, p.z); }
        return d;
      });
      if (left <= 1) break;
      await a.waitForTimeout(100);
    }
    await a.waitForTimeout(500);
    const flying = flyAndLand(a);
    const inAir = await untilSeen('B sees A\'s craft fly', s => s.occupied && !s.visible && s.craft.y > 60, 15000);
    assert.ok(Math.hypot(inAir.craft.x - inAir.x, inAir.craft.z - inAir.z) < 2, 'the craft follows its pilot');
    const out = await flying;
    const landed = await untilSeen('B sees A get out', s => s.visible && !s.occupied);
    const steps = untilSeen('B sees A walk', s => s.stride > 0.4);
    // The craft must still be there after its pilot walks off.
    await tap(a, 'KeyW', 1500);
    await steps;
    await a.waitForTimeout(2000);
    for (const page of [a, b]) {
      const craft = await page.evaluate(() => window.__t.flight.crafts.map(c => ({ x: c.model.group.position.x, z: c.model.group.position.z, shown: c.model.group.visible })));
      assert.ok(craft.some(c => c.shown && Math.hypot(c.x - out.x, c.z - out.z) < 15), 'craft stays where it landed: ' + JSON.stringify({ craft, out, landed }));
      assert.equal(await page.evaluate(() => window.__corrections), 0, 'the server accepted every move');
    }
    assert.deepEqual(errors, [], 'no browser errors');
    console.log(JSON.stringify({ solo: 'ok', twoPlayers: 'ok', fps, errors }, null, 2));
  } catch (e) {
    if (errors.length) console.error('Browser errors:', errors);
    throw e;
  } finally {
    await browser?.close();
    child?.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
