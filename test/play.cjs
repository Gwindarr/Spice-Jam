// Plays the game in a real browser: climbing, holstering, weapons, worm riding and flight in solo
// play, then connected players. Run with npm run test:play. Prints the frame rate it saw.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');

const HOOK = `
window.__t = { scene, breachStyle, trainingDummy, lasgunBeam, THREE, ray: raycastWorldCollision, state, mp, player, camera, controls, worm, climbing, flight, glider, wormRide, remotePlayers, raptorWeapons, thumper, npcs,
  homeDepot, wormBody, rideReins, monuments: rockMonuments, samplePlayerGroundHeight, sampleGroundHeight };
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
      // The input handler ignores keys while Play still has focus.
      await page.waitForFunction(() => window.__t.controls.isLocked && document.activeElement !== document.querySelector('#overlayCta'));
      return page;
    }
    if (process.argv.includes('--cloak')) {
      await require('./online-cloak.cjs')(open);
      assert.deepEqual(errors, []);
      return;
    }
    const read = page => page.evaluate(() => {
      const t = window.__t, p = t.player.position, d = t.player.userData;
      return {
        x: p.x, y: p.y, z: p.z, up: p.y - t.sampleGroundHeight(p.x, p.z), hp: t.state.playerHealth, climb: t.climbing.state.mode,
        knifeInHand: d.knifeRoot.visible, stowed: Boolean(d.stowed?.knife.visible), weapon: t.state.equippedWeapon,
        riding: t.wormRide.active, worm: t.state.wormPhase, gliding: t.glider.active, grounded: d.grounded, piloting: t.flight.piloting, mode: t.flight.mode, speed: t.flight.speed,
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
    // Points the camera at the middle of a craft's hull. which: its index, or "team" for the player's own.
    const aimAtCraft = (page, which) => page.evaluate(which => {
      const t = window.__t, c = which === 'team' ? t.flight.crafts.find(c => c.id === t.mp.team) : t.flight.crafts[which];
      const g = c.model.group.position, p = t.player.position; // the camera trails the player, so aim from their head
      const dx = g.x - p.x, dy = g.y - (p.y + 4.6), dz = g.z - p.z;
      t.camera.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(-dx, -dz), 0);
    }, which);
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
    async function flyAndLand(page, checkHover) {
      await tap(page, 'KeyE');
      await until(page, 'boards the craft', s => s.piloting);
      await tap(page, 'Space', 1500);
      const high = await until(page, 'takes off', s => s.mode !== 'landed' && s.up > 10);
      await tap(page, 'KeyE');
      assert.ok((await read(page)).piloting, 'cannot step out in the air');
      if (checkHover) await checkHover();
      await page.keyboard.down('KeyW');
      await until(page, 'reaches cruise speed', s => s.speed > 40);
      // The nose follows the view: look up to climb, look down to dive, level holds height.
      const pitchTo = x => page.evaluate(x => { window.__t.camera.rotation.x = x; }, x);
      const before = await read(page);
      await pitchTo(0.15);
      await page.waitForTimeout(1500);
      const climbed = await read(page);
      assert.ok(climbed.y > before.y + 12, `looking up climbs (${before.y.toFixed(1)} to ${climbed.y.toFixed(1)})`);
      await pitchTo(-0.6);
      await page.waitForTimeout(1200);
      const dived = await read(page);
      assert.ok(dived.y < climbed.y - 6, `looking down dives (${climbed.y.toFixed(1)} to ${dived.y.toFixed(1)})`);
      await pitchTo(-0.28);
      await page.waitForTimeout(900);
      const levelA = await read(page);
      await page.waitForTimeout(600);
      assert.ok(Math.abs((await read(page)).y - levelA.y) < 3, 'a level view holds height');
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyS');
      const down = await until(page, 'lands', s => s.mode === 'landed', 30000);
      await page.keyboard.up('KeyS');
      assert.ok(Math.hypot(down.x - high.x, down.z - high.z) > 30, 'flew somewhere');
      await tap(page, 'KeyE');
      return until(page, 'gets out', s => !s.piloting);
    }

    // ── Solo ──
    const solo = await open('&solo&sandbox');
    // Follow the sun through both horizons, including a direct jump to midnight.
    const sunlight = await solo.evaluate(async () => {
      const { sun } = await import('/client/main.js');
      const samples = [];
      const previous = __t.state.adminDayTime;
      for (const time of [0, .247, .25, .5, .75, .753, .8]) {
        __t.state.adminDayTime = time;
        await new Promise(requestAnimationFrame);
        const { autoUpdate, intensity } = sun.shadow;
        samples.push([autoUpdate, intensity > 0 && intensity < 1 ? 'fade' : intensity]);
      }
      __t.state.adminDayTime = previous;
      return samples;
    });
    assert.deepEqual(sunlight, [
      [true, 1], [true, 'fade'], [false, 0], [false, 0], [false, 0], [true, 'fade'], [true, 1],
    ], 'sun shadows stop overnight and return at sunrise');

    // A passing worm is within mounting range while the player banks. Even a
    // tap entirely between frames must deposit once and never queue a ride.
    const bank = await solo.evaluate(() => __t.homeDepot().worldPos.toArray());
    await place(solo, bank[0], bank[2], -Math.PI / 2);
    const bankBefore = await solo.evaluate(() => {
      const { player, state, worm } = __t, p = player.position;
      state.spiceCarry = 5;
      worm.state = 'retreat';
      worm.retreatTime = 0;
      worm.position.set(p.x + 46, 0, p.z);
      worm.velocity.set(8, 0, 0);
      worm.targetHotspot = p.clone().set(p.x + 650, 0, p.z);
      return state.spiceScore;
    });
    await solo.waitForFunction(() => __t.state.nearDepot && __t.state.spiceCarry === 5);
    await solo.evaluate(() => {
      for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE' }));
    });
    await solo.waitForTimeout(600);
    const deposit = await solo.evaluate(() => {
      const { state, wormRide, worm } = __t;
      worm.state = 'off_map';
      worm.velocity.set(0, 0, 0);
      worm.targetHotspot = null;
      return [state.spiceScore, state.spiceCarry, state.nearDepot, wormRide.active, wormRide.mountBuffer];
    });
    assert.deepEqual(deposit, [bankBefore + 5, 0, true, false, 0], 'banking never mounts a worm');

    // The head turns first. Farther back the rider and both hooks should still
    // point along the moving plate until the bend reaches them.
    const turn = await solo.evaluate(async () => {
      const { player, camera, worm, wormBody, rideReins, THREE } = __t;
      const { startLocalRide, stopLocalRide, updateWormRide, updateRidePose } = await import('/client/worms/worm-ride.js');
      worm.state = 'ridden';
      worm.rideTime = 0;
      worm.position.set(-450, 0, -450);
      worm.velocity.set(62, 0, 0);
      camera.rotation.set(-0.15, -Math.PI / 2, 0, 'YXZ');
      wormBody.update(2, worm.position, worm.velocity, true);
      startLocalRide(50, GameTuning.wormBodySpacing * 11);
      const motion = new THREE.Vector3();
      for (let i = 0; i < 300; i++) {
        if (i === 120) camera.rotation.y = Math.PI / 2;
        motion.copy(player.position);
        updateWormRide(1 / 60);
        wormBody.update(1 / 60, worm.position, worm.velocity, true);
      }
      updateRidePose(1 / 60);
      motion.sub(player.position).negate().setY(0).normalize();
      const facing = player.getWorldDirection(new THREE.Vector3());
      const [left, right] = rideReins.hooks;
      const hooks = left.position.clone().lerp(right.position, 0.5).sub(player.position).setY(0).normalize();
      const result = [worm.velocity.x < 0, motion.x > 0, facing.dot(motion) > 0.95, hooks.dot(motion) > 0.95];
      stopLocalRide();
      worm.state = 'off_map';
      worm.velocity.set(0, 0, 0);
      return result;
    });
    assert.deepEqual(turn, [true, true, true, true], 'rider and reins face along the local path');
    await place(solo, -690, -690, 0);
    await tap(solo, 'KeyH');
    await until(solo, 'holsters', s => s.stowed && !s.knifeInHand);
    await tap(solo, 'KeyH');
    await until(solo, 'draws', s => !s.stowed && s.knifeInHand);

    // A guard remembers seeing you even after turning away. Only breaking
    // contact restores the opening, and a loud approach gives it away.
    const guard = await solo.evaluate(() => {
      const n = __t.guard = __t.npcs.find(n => !n.patrol && !n.shieldActive);
      n.root.rotation.y = 0;
      n.alertUntil = 0;
      __t.state.noiseLevel = __t.state.noiseImpulse = 0;
      return n.root.position.toArray();
    });
    await place(solo, guard[0], guard[2] + 4, 0);
    const hint = text => solo.waitForFunction(text => document.querySelector('#hudStatus').textContent === text, text, { timeout: 3000 });
    await hint('Enemy alert');
    await solo.evaluate(() => { __t.guard.root.rotation.y = Math.PI; });
    await solo.mouse.down(); await solo.mouse.up();
    await solo.waitForFunction(() => __t.guard.health < 100);
    assert.ok([62, 75].includes(await solo.evaluate(() => __t.guard.health)), 'circling cannot backstab');
    await place(solo, -690, -690, 0);
    await solo.evaluate(() => { __t.guard.health = 100; __t.guard.alertUntil = __t.state.elapsed + .1; });
    await solo.waitForFunction(() => !__t.state.knifeCooldown && __t.state.elapsed > __t.guard.alertUntil);
    await place(solo, guard[0], guard[2] + 4, 0);
    await hint('Backstab · 3×');
    await solo.evaluate(() => { __t.state.noiseImpulse = .5; });
    await hint('Enemy alert');
    await solo.evaluate(() => {
      __t.state.noiseLevel = __t.state.noiseImpulse = __t.guard.alertUntil = 0;
    });
    await hint('Backstab · 3×');
    await solo.mouse.down(); await solo.mouse.up();
    await solo.waitForSelector('.damage-number.backstab');
    assert.equal(await solo.evaluate(() => __t.guard.health), 25, 'exactly 75, no extra critical');
    await hint('Enemy alert');
    await place(solo, -690, -690, 0);

    for (const [key, weapon] of [['Digit2', 'maula'], ['Digit3', 'lasgun'], ['Digit4', 'rifle'], ['Digit1', 'knife']]) {
      await tap(solo, key);
      await solo.mouse.down(); await solo.waitForTimeout(400); await solo.mouse.up();
      await until(solo, 'switches to ' + weapon, s => s.weapon === weapon);
    }

    await tap(solo, 'Digit5');
    await until(solo, 'launcher drawn', s => s.weapon === 'launcher');
    assert.equal(await solo.evaluate(() => __t.player.userData.launcherRoot.userData.kind), 'lance');
    await tap(solo, 'KeyH');
    assert.ok(await solo.evaluate(() => __t.player.userData.stowed.launcher.visible));
    await tap(solo, 'KeyH');
    await solo.mouse.down(); await solo.mouse.up();
    await solo.mouse.down(); await solo.mouse.up();
    assert.equal(await solo.evaluate(() => __t.state.rockets), 3, 'one shot during the reload');

    // Hands stay on the weapon, and shots leave the barrel and land, from point-blank to far.
    const gaps = page => page.evaluate(() => {
      const { THREE, player, lasgunBeam } = window.__t, arms = player.userData.armState, gun = arms.weapons[arms.weapon];
      player.updateMatrixWorld(true);
      const at = (x, y) => gun.localToWorld(new THREE.Vector3(x, y, 0));
      const hand = side => arms.arms[side].hand.getWorldPosition(new THREE.Vector3());
      let left = Infinity;
      for (let y = 1.4; y <= 1.8; y += 0.01) left = Math.min(left, hand('left').distanceTo(at(-0.1, y)));
      const barrel = at(0, 1).sub(at(0, 0)).normalize();
      return { right: hand('right').distanceTo(at(-0.23, 0.68)), left,
        beamAngle: new THREE.Vector3(0, 1, 0).applyQuaternion(lasgunBeam.group.quaternion).angleTo(barrel) * 57.3 };
    });
    const dummy = () => solo.evaluate(() => { const d = window.__t.trainingDummy; return { x: d.group.position.x, z: d.group.position.z, health: d.health, dead: d.dead }; });
    for (const [key, weapon] of [['Digit2', 'maula'], ['Digit3', 'lasgun'], ['Digit4', 'rifle'], ['Digit1', 'knife']]) {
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
        if (weapon === 'lasgun' || weapon === 'rifle') {
          const g = await gaps(solo);
          assert.ok(g.right < 0.1 && g.left < 0.1, `hands on the ${weapon} at ${range}: ${JSON.stringify(g)}`);
          if (weapon === 'lasgun' && range > 5) assert.ok(g.beamAngle < 3, 'the beam follows the barrel: ' + JSON.stringify(g));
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

    // Start a ride on open sand and build speed before each dismount.
    async function rideWorm() {
      await place(solo, -450, -450, 0.6);
      await solo.evaluate(() => {
        const { worm, player } = window.__t, p = player.position;
        worm.state = 'retreat'; worm.retreatTime = 0;
        worm.position.set(p.x + 22, 0, p.z - 8); worm.velocity.set(6, 0, -6);
        worm.targetHotspot = p.clone().set(p.x + 900, 0, p.z - 900);
      });
      await solo.waitForTimeout(400);
      await tap(solo, 'KeyE');
      await solo.waitForFunction(() => window.__t.wormRide.active && window.__t.wormRide.seated >= 2);
    }
    // W and Shift speed the worm up, S slows it, and E gets off.
    await rideWorm();
    const wormSpeed = async key => {
      if (key) await solo.keyboard.down(key);
      await solo.waitForTimeout(2500);
      const v = await solo.evaluate(() => Math.hypot(window.__t.worm.velocity.x, window.__t.worm.velocity.z));
      if (key) await solo.keyboard.up(key);
      return v;
    };
    const [steady, slow, spurred] = [await wormSpeed(null), await wormSpeed('KeyS'), await wormSpeed('ShiftLeft')];
    assert.ok(slow < steady - 15 && spurred > steady + 15, `worm speeds: slow ${slow.toFixed(0)}, steady ${steady.toFixed(0)}, spurred ${spurred.toFixed(0)}`);
    await tap(solo, 'KeyE');
    await until(solo, 'E gets off the worm', s => !s.riding && s.grounded);

    await rideWorm();
    await solo.keyboard.press('Space');
    await until(solo, 'ordinary leap off the worm', s => !s.riding && !s.gliding && s.grounded);

    await rideWorm();
    const launch = await read(solo);
    await solo.keyboard.down('Space');
    await until(solo, 'takes off from the crown', s => s.gliding && !s.riding && !s.grounded && s.up > 12);
    await solo.keyboard.up('Space');
    // Holding forward, the wing follows the view down into a dive and up into a flare.
    const wing = async pitch => {
      await solo.evaluate(x => { window.__t.camera.rotation.x = x; }, pitch);
      await solo.waitForTimeout(700);
      return solo.evaluate(() => ({ dive: window.__t.glider.dive, brake: window.__t.glider.brake, on: window.__t.glider.active }));
    };
    await solo.keyboard.down('KeyW');
    const nosedDown = await wing(-0.9);
    const flared = await wing(0.3);
    await solo.keyboard.up('KeyW');
    if (nosedDown.on && flared.on) assert.ok(nosedDown.dive > 0.5 && flared.brake > 0.4, `wing follows the view: ${JSON.stringify([nosedDown, flared])}`);
    const touchdown = await until(solo, 'lands the glider', s => !s.gliding && s.grounded, 30000);
    assert.equal(touchdown.hp, launch.hp);
    assert.ok(Math.hypot(touchdown.x - launch.x, touchdown.z - launch.z) > 50, 'carried momentum off the worm');

    // Take the Dragonfly straight up from its pad, fire a burst, then land again.
    const dragonflyPad = await solo.evaluate(() => window.__t.flight.crafts.find(c => c.modelType === 'dragonfly').pad);
    await place(solo, dragonflyPad.x + 9, dragonflyPad.z, Math.PI / 2);
    await tap(solo, 'KeyE');
    await until(solo, 'boards the Dragonfly', s => s.piloting);
    const supplies = () => solo.evaluate(() => {
      const { weapon, ammo, payload, fuel } = __t.flight.pilot;
      return { weapon, ammo, payload, fuel };
    });
    const full = await supplies();
    assert.equal(full.weapon, 'lasgun');
    await tap(solo, 'Digit1');
    assert.deepEqual(await supplies(), full, 'home pads resupply without changing the loadout');
    await tap(solo, 'Space', 700);
    await until(solo, 'Dragonfly takes off', s => s.mode === 'hover' && s.up > 3);
    await solo.mouse.down();
    await solo.waitForFunction(() => __t.raptorWeapons.dartCount > 0 && __t.flight.pilot.heat > 0);
    await solo.mouse.up();
    await tap(solo, 'KeyF', 620);
    const used = await supplies();
    assert.ok(used.fuel < full.fuel && used.ammo < full.ammo && used.payload < full.payload - 1);
    await solo.waitForTimeout(250);
    assert.equal((await supplies()).payload, used.payload, 'releasing the trigger stops the mounted beam');
    await tap(solo, 'Digit1');
    assert.equal((await supplies()).weapon, 'lasgun', 'cannot change weapons in flight');
    assert.equal(await solo.evaluate(() => document.querySelector('#raptorSight').classList.contains('show')), true);
    await solo.keyboard.down('KeyC');
    await until(solo, 'Dragonfly lands', s => s.mode === 'landed');
    await solo.keyboard.up('KeyC');
    assert.deepEqual(await supplies(), full, 'the pad refuels and reloads both weapon systems');
    assert.deepEqual(await solo.evaluate(() => [__t.flight.pilot.modelType, __t.flight.pilot.thumper]), ['dragonfly', false]);
    await tap(solo, 'KeyE');
    await until(solo, 'exits the Dragonfly', s => !s.piloting);

    const lightPad = await solo.evaluate(() => __t.flight.crafts.find(c => c.modelType === 'dragonfly-solo').pad);
    await place(solo, lightPad.x + 8, lightPad.z, Math.PI / 2);
    // Both edges of a short tap can arrive between animation frames.
    await solo.evaluate(() => {
      for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE' }));
    });
    await until(solo, 'boards the Solo', s => s.piloting);
    assert.deepEqual(await supplies(), { weapon: 'scout', ammo: 128, payload: 0, fuel: 100 });
    assert.equal(await solo.evaluate(() => __t.flight.pilot.model.group.scale.x < __t.flight.crafts[1].model.group.scale.x), true);
    await tap(solo, 'Space', 1050);
    await until(solo, 'Solo clears the pad', s => s.up > 10);
    // Let the climb settle before measuring the lift from the hit.
    await solo.waitForFunction(() => Math.abs(__t.player.userData.velocity.y) < .1);
    // Hit the hovering Solo broadside. A full field saves the hull but transmits momentum.
    await solo.keyboard.press('KeyX');
    const shove = await solo.evaluate(async () => {
      const { flight, raptorWeapons } = __t;
      const c = flight.pilot, g = c.model.group.position;
      const start = g.clone(), x = Math.cos(c.yaw), z = -Math.sin(c.yaw);
      raptorWeapons.ordnance.launch({ kind: 'missile', id: 'incoming', source: 'enemy', owner: 'enemy',
        age: 0, x: g.x - 24 * x, y: g.y, z: g.z - 24 * z, d: { x, y: 0, z } });
      let roll = 0;
      const end = performance.now() + 5000;
      do {
        await new Promise(requestAnimationFrame);
        roll = Math.max(roll, Math.abs(c.model.body.rotation.z));
      } while ((!c.shield.hits || c.kick) && performance.now() < end);
      return { roll, hp: c.health, hits: c.shield.hits, bank: c.model.body.rotation.z,
        side: (g.x - start.x) * x + (g.z - start.z) * z, up: g.y - start.y };
    });
    assert.equal(shove.hits, 1);
    assert.equal(shove.hp, 108);
    assert.ok(shove.roll > .03 && shove.roll < .16 && Math.abs(shove.bank) < .04, JSON.stringify(shove));
    assert.ok(shove.side > 1.9 && shove.side < 2.6 && shove.up > .4 && shove.up < 1, JSON.stringify(shove));
    await solo.keyboard.down('ShiftLeft');
    await until(solo, 'Solo outpaces the Raptor', s => s.mode === 'jet' && s.speed > 115);
    await solo.keyboard.up('ShiftLeft');
    await solo.keyboard.down('KeyS');
    await until(solo, 'Solo lands', s => s.mode === 'landed');
    await solo.keyboard.up('KeyS');
    await tap(solo, 'KeyE');
    await until(solo, 'exits the Solo', s => !s.piloting);

    const pad = await solo.evaluate(() => { const g = window.__t.flight.crafts[0].model.group.position; return { x: g.x, z: g.z }; });
    await place(solo, pad.x + 9, pad.z, Math.PI / 2);
    await solo.waitForTimeout(400);
    await flyAndLand(solo);

    // The craft's guns and thumper. Over sand, looking down: darts reach the ground and are heard there.
    await solo.waitForTimeout(500);
    await tap(solo, 'KeyE');
    await until(solo, 'boards for the weapons check', s => s.piloting);
    const armament = page => page.evaluate(() => { const t = window.__t, c = t.flight.pilot; return { heat: c.heat, jammed: c.jammed, thumper: c.thumper, darts: t.raptorWeapons.dartCount,
      noise: t.state.noiseHotspots.find(h => h.kind === 'gunfire')?.baseStrength || 0, planted: t.thumper.active }; });
    await solo.mouse.down(); await solo.waitForTimeout(200); await solo.mouse.up();
    assert.equal((await armament(solo)).heat, 0, 'no firing from the ground');
    await solo.evaluate(() => {
      const t = window.__t; t.player.position.set(-450, t.sampleGroundHeight(-450, -450) + 60, -450);
      t.flight.crafts[0].mode = 'hover'; t.camera.rotation.x = -0.6; t.state.wormCooldown = 60;
    });
    await solo.waitForTimeout(400);
    await solo.mouse.down();
    await solo.waitForTimeout(2000);
    const hot = await armament(solo);
    assert.ok(hot.heat > 0.3 && hot.noise > 0.3 && hot.darts > 0, 'the guns fire, heat up and are heard: ' + JSON.stringify(hot));
    for (const end = Date.now() + 5000; !(await armament(solo)).jammed;) { assert.ok(Date.now() < end, 'held down, the guns jam'); await solo.waitForTimeout(60); }
    await solo.mouse.up();
    // Kept up, that fire alone brings the worm.
    await solo.evaluate(() => { const t = window.__t; t.state.wormCooldown = 0; t.worm.lastSpawnTime = -1000; t.worm.state = 'off_map'; t.worm.noisePressure = 0; });
    await solo.mouse.down();
    for (const end = Date.now() + 25000; await solo.evaluate(() => window.__t.worm.state === 'off_map');) { assert.ok(Date.now() < end, 'gunfire brings the worm'); await solo.waitForTimeout(100); }
    await solo.mouse.up();
    await solo.evaluate(() => { const t = window.__t; t.worm.state = 'off_map'; t.state.wormPhase = 'idle'; t.state.wormCooldown = 60; t.state.noiseHotspots.length = 0; });
    // Solo targets: someone on foot, then the other craft.
    const shootAt = async (setup, done, what) => {
      await solo.waitForTimeout(2500);
      await solo.evaluate(setup);
      await solo.waitForTimeout(500);
      await solo.evaluate(setup);
      await solo.mouse.down();
      for (const end = Date.now() + 6000; !(await solo.evaluate(done));) { assert.ok(Date.now() < end, what); await solo.waitForTimeout(60); }
      await solo.mouse.up();
    };
    await shootAt(() => {
      const t = window.__t, c = t.flight.crafts[0], o = t.flight.crafts[1], p = t.player.position;
      Object.assign(o, { x: p.x, y: p.y + 2, z: p.z - 120 }); o.model.group.position.set(o.x, o.y + 3.95, o.z);
      const d = t.camera.position.distanceTo(o.model.group.position);
      t.camera.rotation.set(Math.asin((o.y + 3 - t.camera.position.y) / d), 0, 0); c.mode = 'hover';
    }, () => {
      const t = window.__t, craft = t.flight.crafts[1];
      const armor = craft.model.hullMeshes[0].material;
      const debris = t.scene.getObjectByName('Craft sparks and shrapnel');
      if (!craft.down && armor.color.r < 1 && debris.visible) t.sawArmorHit = true;
      return craft.down;
    }, 'the guns destroy another craft');
    assert.ok(await solo.evaluate(() => window.__t.sawArmorHit), 'sparks and scorch before destruction');
    assert.ok(await solo.evaluate(() => window.__t.scene.getObjectByName('Craft fire and smoke').visible),
      'the blast survives the hull disappearing');
    assert.equal((await armament(solo)).thumper, false, 'the starting Raptor has no canister');
    await solo.evaluate(() => __t.raptorWeapons.ordnance.toggleWeapons());
    await tap(solo, 'Digit7');
    await solo.evaluate(() => __t.raptorWeapons.ordnance.toggleWeapons());
    assert.ok((await armament(solo)).thumper);
    const sight = () => solo.evaluate(() => [!document.querySelector('#reticle').hidden,
      document.querySelector('#raptorSight').classList.contains('show'), __t.raptorWeapons.aimingDrop]);
    assert.deepEqual(await sight(), [false, true, false]);
    await solo.keyboard.down('KeyQ');
    await solo.waitForFunction(() => !document.querySelector('#raptorSight').classList.contains('show'));
    assert.deepEqual(await sight(), [false, false, true]);
    await solo.keyboard.up('KeyQ');
    assert.equal((await armament(solo)).thumper, false, 'the thumper leaves the craft');
    for (const end = Date.now() + 6000; !(await armament(solo)).planted;) { assert.ok(Date.now() < end, 'the thumper lands and starts'); await solo.waitForTimeout(60); }
    await tap(solo, 'KeyQ');
    assert.equal(await solo.evaluate(() => window.__t.thumper.timer < 24 && window.__t.thumper.active), true, 'there is only one');
    await solo.evaluate(() => { const t = window.__t, c = t.flight.crafts[0]; t.thumper.timer = 0.01; t.player.position.set(c.pad.x, t.samplePlayerGroundHeight(c.pad.x, c.pad.z) + 1, c.pad.z); });
    await solo.keyboard.down('KeyC');
    await until(solo, 'sets down on the pad', s => s.mode === 'landed');
    await solo.keyboard.up('KeyC');
    await solo.waitForTimeout(200);
    assert.equal((await armament(solo)).thumper, false, 'home pads cannot replace a spent thumper');
    await tap(solo, 'KeyE');
    await until(solo, 'gets out after the weapons check', s => !s.piloting);
    await solo.evaluate(() => { window.__t.flight.crafts[1].downFor = 0; window.__t.state.noiseHotspots.length = 0; });

    await solo.waitForFunction(() => {
      const craft = window.__t.flight.crafts[1], armor = craft.model.hullMeshes[0].material;
      return !craft.down && armor.color.r === 1 && armor.emissive.r === 0;
    });

    // The worm and the craft. High over a breach the pilot is safe; landed on the sand, both are swallowed.
    const callWorm = (page, x, z) => page.evaluate(([x, z]) => {
      const t = window.__t;
      t.state.wormCooldown = 0;
      t.worm.state = 'hunting'; t.worm.position.set(x, 0, z); t.worm.velocity.set(0, 0, 0);
      t.state.wormTarget.set(x, t.sampleGroundHeight(x, z), z);
      t.state.wormPhase = 'warning'; t.state.wormTimer = 0.3;
    }, [x, z]);
    const craftAt = (page, i) => page.evaluate(i => { const c = window.__t.flight.crafts[i]; return { down: c.down, shown: c.model.group.visible }; }, i);
    const restore = (page, i) => page.evaluate(i => { window.__t.flight.crafts[i].downFor = 0; }, i); // back on its pad at once
    const SAND = [-450, -450];
    await solo.waitForTimeout(500); // the player stands beside the craft they just left
    await tap(solo, 'KeyE');
    await until(solo, 'boards for the worm check', s => s.piloting);
    await solo.evaluate(([x, z]) => { const t = window.__t; t.player.position.set(x, t.sampleGroundHeight(x, z) + 110, z); t.flight.crafts[0].mode = 'hover'; }, SAND);
    await callWorm(solo, ...SAND);
    await until(solo, 'the worm breaches under the craft', s => s.worm === 'breach');
    const above = await until(solo, 'the breach ends', s => s.worm !== 'breach' && s.worm !== 'warning');
    assert.deepEqual([above.piloting, above.hp, (await craftAt(solo, 0)).down], [true, 100, false], 'a high craft evades the worm');

    await solo.evaluate(([x, z]) => {
      const t = window.__t;
      // Clear the previous worm before landing. Its retreat now kills on contact.
      t.worm.state = 'off_map';
      t.player.position.set(x, t.sampleGroundHeight(x, z), z);
      t.flight.crafts[0].mode = 'landed';
    }, SAND);
    await solo.waitForTimeout(300);
    assert.equal((await read(solo)).hp, 100, 'alive on the sand before the second worm breaches');
    await callWorm(solo, ...SAND);
    await until(solo, 'the worm takes a landed pilot', s => !s.piloting && s.worm === 'devour');
    assert.deepEqual(await craftAt(solo, 0), { down: true, shown: false }, 'and the craft with them');
    await until(solo, 'respawns after the worm', s => s.worm === 'idle' && s.hp === 100, 30000);

    // An empty craft parked on the sand is swallowed too.
    await restore(solo, 0);
    await solo.waitForTimeout(300);
    await place(solo, SAND[0] + 120, SAND[1], 0);
    await solo.evaluate(([x, z]) => { const t = window.__t, y = t.sampleGroundHeight(x, z); Object.assign(t.flight.crafts[0], { x, y, z }); t.flight.crafts[0].model.group.position.set(x, y + 3.95, z); }, SAND);
    await callWorm(solo, ...SAND);
    for (const end = Date.now() + 15000; !(await craftAt(solo, 0)).down;) {
      assert.ok(Date.now() < end, 'the worm swallows a parked craft');
      await solo.waitForTimeout(100);
    }
    assert.ok((await read(solo)).hp > 0);
    await until(solo, 'the worm leaves', s => s.worm === 'idle', 30000);
    await restore(solo, 0);
    await solo.waitForTimeout(300);

    // Sprinting in a straight line beats a worm that rises at a fixed spot, but not one that lunges ahead.
    async function sprintFrom(style, distance, locked) {
      await solo.evaluate(() => { window.__t.worm.state = 'off_map'; });
      await place(solo, SAND[0], SAND[1] - 200, 0.6);
      await solo.keyboard.down('ShiftLeft');
      await solo.keyboard.down('KeyW');
      await solo.waitForTimeout(1500);
      await solo.evaluate(({style, distance, locked}) => {
        const t = window.__t, p = t.player.position, v = t.player.userData.velocity, speed = Math.hypot(v.x, v.z) || 1;
        if (t.state.playerHealth !== 100 || speed < 8) throw Error('Expected a healthy runner before the warning');
        t.state.wormCooldown = 0;
        t.worm.state = 'hunting';
        t.worm.position.set(p.x - (v.x / speed) * distance, 0, p.z - (v.z / speed) * distance);
        t.worm.velocity.set(v.x, 0, v.z);
        t.worm.targetHotspot = p.clone();
        t.worm.targetVelocity.x = v.x; t.worm.targetVelocity.z = v.z;
        t.state.wormTarget.copy(t.worm.position);
        t.state.wormPhase = 'warning';
        t.state.wormTimer = GameTuning.wormWarningDuration;
        if (locked) t.state.wormTimer *= 1 - GameTuning.wormTargetLockProgress - 0.005;
        t.breachStyle.kind = style; t.breachStyle.dirX = v.x / speed; t.breachStyle.dirZ = v.z / speed;
      }, {style, distance, locked});
      const end = await until(solo, `the ${style} plays out`, s => s.worm === 'devour' || s.worm === 'idle' || s.hp <= 0, 20000);
      await solo.keyboard.up('KeyW');
      await solo.keyboard.up('ShiftLeft');
      return end;
    }
    // A runner at the kill radius gets pulled in before the rise locks on.
    const close = await sprintFrom('rise', 36, false);
    assert.ok(close.hp === 0 && close.worm === 'devour', 'caught in the collapsing sand');
    await until(solo, 'respawns after the close rise', s => s.worm === 'idle' && s.hp === 100, 30000);
    // Compare both styles at the same distance and time. A rise has fixed
    // its position here while a lunge still tracks the runner.
    const escaped = await sprintFrom('rise', 51, true);
    assert.ok(escaped.hp === 100 && escaped.worm === 'idle', 'a sprinter outruns the fixed strike');
    await until(solo, 'the worm leaves after the rise', s => s.worm === 'idle', 30000);
    const caught = await sprintFrom('lunge', 51, true);
    assert.ok(caught.hp === 0 && caught.worm === 'devour', 'a sprinter in a straight line is caught by a lunge');
    await until(solo, 'respawns after the lunge', s => s.worm === 'idle' && s.hp === 100, 30000);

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
      // This line clips the right edge of the formation with the wing.
      // Six metres farther left puts the fuselage directly into a rock.
      t.player.position.set(x - 24, t.sampleGroundHeight(x - 24, z - 150) + 12, z - 150);
      c.yaw = 0.3; c.mode = 'hover';
      t.camera.rotation.set(-0.28, c.yaw + Math.PI, 0);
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

    // Straight into the same rock at jet speed: the craft is destroyed and its pilot with it.
    const craftNow = (page, i) => page.evaluate(i => { const c = window.__t.flight.crafts[i]; return { down: c.down, shown: c.model.group.visible, health: c.health }; }, i);
    const scraped = await craftNow(solo, 0);
    const maxHull = await solo.evaluate(() => __t.flight.crafts[0].frame.hp);
    assert.ok((await read(solo)).piloting && !scraped.down && scraped.health > 0 && scraped.health < maxHull,
      'a scrape damages the hull without destroying it');
    await solo.evaluate(([x, z]) => {
      const t = window.__t, c = t.flight.crafts[0];
      t.player.position.set(x, t.sampleGroundHeight(x, z - 150) + 12, z - 150);
      c.yaw = 0; c.mode = 'hover';
      t.camera.rotation.set(0, Math.PI, 0);
    }, [spire.x, spire.z]);
    await solo.keyboard.down('KeyW'); await solo.keyboard.down('ShiftLeft');
    await until(solo, 'a head-on crash kills the pilot', s => !s.piloting && s.hp === 0);
    await solo.keyboard.up('ShiftLeft'); await solo.keyboard.up('KeyW');
    assert.deepEqual(await craftNow(solo, 0), { down: true, shown: false, health: (await craftNow(solo, 0)).health });
    await until(solo, 'respawns after the crash', s => s.hp === 100);

    // A lasgun destroys a parked craft.
    const other = await solo.evaluate(() => { const g = window.__t.flight.crafts[1].model.group.position; return { x: g.x, z: g.z }; });
    await place(solo, other.x + 14, other.z, Math.PI / 2);
    await aimAtCraft(solo, 1);
    await tap(solo, 'Digit3');
    await solo.mouse.down();
    for (const end = Date.now() + 15000; !(await craftNow(solo, 1)).down;) {
      assert.ok(Date.now() < end, 'lasgun destroys a parked craft: ' + JSON.stringify(await craftNow(solo, 1)));
      await solo.waitForTimeout(100);
    }
    await solo.mouse.up();
    assert.ok((await read(solo)).hp > 0, 'shooting a parked craft does not hurt the shooter');
    // Two distant endpoints are visible at once, with one delayed pressure hit.
    const pressure = await solo.evaluate(async () => {
      const { atomicFX, sfx, scene, player, camera } = await import('/client/main.js');
      const reports = [];
      sfx.holtzmanBlast.play = (strength, scale) => reports.push(scale);
      const centre = camera.getWorldDirection(player.position.clone()).multiplyScalar(260).add(player.position);
      const points = [-1, 1].map(side => ({
        x: centre.x + 55 * side, y: centre.y, z: centre.z, scale: side > 0 ? 1.5 : 0.75,
      }));
      atomicFX.burst(points, player.position);
      atomicFX.update(0.1);
      const wave = scene.getObjectByName('Holtzman wave');
      const cloud = scene.getObjectByName('Holtzman cloud');
      const early = { fronts: wave.count, reports: reports.length };
      await new Promise(requestAnimationFrame);
      atomicFX.update(1);
      atomicFX.update(2);
      const smoke = cloud.visible && !wave.visible;
      atomicFX.update(12);
      const clear = !scene.children.some(c => c.name.startsWith('Holtzman ') && c.visible);
      return { early, reports, smoke, clear };
    });
    assert.deepEqual(pressure, { early: { fronts: 2, reports: 0 }, reports: [1.5], smoke: true, clear: true });
    await solo.context().close();

    // Same open dune and sprint timing. A running jump can clear the sliding sand.
    const sand = await open('&solo&sandbox');
    const escapes = await sand.evaluate(async () => {
      const { player, state, camera, worm, samplePlayerGroundHeight } = window.__t;
      const { keyState } = await import('/client/state.js');
      const { updateMovement } = await import('/client/player/movement.js');
      const { updateWormBreach } = await import('/client/worms/worm-breach.js');
      const { endDeath } = await import('/client/player/death.js');
      function run(distance, start, jump, hz) {
        const x = -890, z = -1100;
        endDeath(player);
        player.position.set(x + distance, samplePlayerGroundHeight(x + distance, z), z);
        player.userData.velocity.set(0, 0, 0);
        Object.assign(player.userData, { grounded: true, jumpBuffer: 0 });
        camera.rotation.set(0, -Math.PI / 2, 0);
        worm.targetHotspot = null;
        state.wormTarget.set(x, 0, z);
        Object.assign(state, { playerHealth: 100, spawnProtectionTimer: 0, surfaceType: 'sand',
          spiceCarry: 0, wormPhase: 'warning', wormTimer: GameTuning.wormWarningDuration });
        for (let frame = 0; frame < 8 * hz; frame++) {
          keyState.KeyW = keyState.ShiftLeft = frame / hz >= start;
          if (frame === Math.round(jump * hz)) player.userData.jumpBuffer = 0.14;
          updateMovement(1 / hz);
          updateWormBreach(1 / hz);
          if (state.wormPhase === 'devour' || state.wormPhase === 'idle') return state.wormPhase;
        }
        throw Error('Breach did not finish');
      }
      const results = [30, 60, 120].map(hz => ({
        hz, center: run(0, 0, 0.6, hz), edge: run(78, 1.4, -1, hz),
        late: run(51, 1.4, -1, hz), leap: run(51, 1.4, 2.3, hz),
      }));
      keyState.KeyW = keyState.ShiftLeft = false;
      return results;
    });
    await sand.context().close();
    for (const { hz, ...result } of escapes) {
      assert.deepEqual(result, { center: 'devour', edge: 'idle', late: 'devour', leap: 'idle' }, 'running jump at ' + hz + ' fps');
    }

    // ── Two connected players ──
    const a = await open('');
    await require('./online-rifle.cjs')(a);
    const b = await open('');
    // Socket.IO connects before the welcome packet assigns a team and home aircraft.
    const joined = () => window.__t.mp.connected && Boolean(window.__t.mp.team);
    for (const page of [a, b]) {
      await page.waitForFunction(joined);
      // Online, every Fremen carries the wing and no Harkonnen does.
      await page.waitForFunction(() => window.__t.glider.enabled === (window.__t.mp.team === 'fremen'));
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
    const stance = (page, id) => page.evaluate(id => {
      const t = window.__t, mesh = id ? t.remotePlayers.get(id).mesh : t.player;
      const head = mesh.userData.headAnchor.getWorldPosition(new t.THREE.Vector3());
      return { scale: mesh.scale.y, height: head.y - mesh.position.y,
        feet: mesh.userData.legRig.legs.map(l => l.foot.position.toArray()) };
    }, id);
    const standing = await stance(a);
    await a.keyboard.down('KeyC');
    await b.waitForFunction(id => __t.remotePlayers.get(id).mesh.userData.crouchAmount === 1, idA);
    for (const crouch of [await stance(a), await stance(b, idA)]) {
      assert.equal(crouch.scale, 1);
      assert.ok(standing.height - crouch.height > 1.2 && standing.height - crouch.height < 1.6);
      for (const [i, foot] of crouch.feet.entries()) {
        assert.ok(foot.every((v, j) => Math.abs(v - standing.feet[i][j]) < .02), 'boots stay planted');
      }
    }
    await a.keyboard.up('KeyC');
    await b.waitForFunction(id => !__t.remotePlayers.get(id).mesh.userData.crouchAmount, idA);
    await tap(a, 'KeyH');
    await untilSeen('B sees A holster', s => s.holstered && s.stowed && !s.inHand);
    await tap(a, 'KeyH');
    await untilSeen('B sees A draw', s => s.inHand && !s.stowed);
    await a.evaluate(() => { window.__t.camera.rotation.x = 0.4; });
    await untilSeen('B sees where A aims', s => Math.abs(s.aimPitch - 0.4) < 0.05);
    await a.evaluate(() => { window.__t.camera.rotation.x = -0.1; });
    await a.mouse.down(); await a.mouse.up();
    await untilSeen('B sees A swing', s => s.swing < 1, 2000);
    // Walks a player to their own team's craft in steps the server accepts.
    const walkToCraft = async page => {
      for (;;) {
        const left = await page.evaluate(() => {
          const t = window.__t, c = t.flight.crafts.find(c => c.id === t.mp.team).model.group.position, p = t.player.position;
          const dx = c.x + 9 - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
          if (d > 1) { const s = Math.min(d, 1.6); p.x += dx / d * s; p.z += dz / d * s; p.y = t.samplePlayerGroundHeight(p.x, p.z); }
          return d;
        });
        if (left <= 1) break;
        await page.waitForTimeout(100);
      }
    };
    // With one player on each team, the next joins A at the same base.
    // Drop onto the roof before A boards, then watch the same takeoff from
    // the roof, the cockpit and the other team's base.
    const walker = await open('');
    await walker.waitForFunction(joined);
    await Promise.all([walkToCraft(a), walkToCraft(walker)]);
    await walker.waitForTimeout(500);
    const walkerId = await walker.evaluate(() => {
      const t = window.__t, g = t.flight.crafts.find(c => c.id === t.mp.team).model.group.position;
      t.player.position.set(g.x, g.y + 6, g.z);
      t.player.userData.velocity.set(0, 0, 0);
      window.__corrections = 0;
      t.mp.socket.on('positionCorrection', () => { window.__corrections++; });
      return t.mp.socket.id;
    });
    await walker.waitForFunction(() => window.__t.player.userData.raptorSupport);
    const roof = await read(walker);
    const checkHover = async () => {
      const lifted = await until(walker, 'A lifts the walker', s => s.grounded && !s.piloting && s.y > roof.y + 12);
      assert.ok(Math.hypot(lifted.x - roof.x, lifted.z - roof.z) < 0.1, 'no sideways shift on boarding');
      await a.waitForFunction(id => {
        const t = window.__t, rp = t.remotePlayers.get(id);
        const g = t.flight.crafts.find(c => c.id === t.mp.team).model.group.position;
        return rp?.mesh.visible && rp.data.raptorSupport && Math.abs(rp.mesh.position.y - g.y - 2.5) < 1;
      }, walkerId);
    };
    const [out, inAir] = await Promise.all([
      flyAndLand(a, checkHover),
      untilSeen('B sees A fly', s => s.occupied && !s.visible && s.craft.y > 60, 15000),
      until(walker, 'acceleration slides the walker off', s => !s.grounded && s.y > roof.y + 5),
    ]);
    assert.ok(Math.hypot(inAir.craft.x - inAir.x, inAir.craft.z - inAir.z) < 2, 'the craft follows its pilot');
    await until(walker, 'walker falls back to the ground', s => s.grounded && s.y < roof.y);
    assert.equal(await walker.evaluate(() => window.__corrections), 0, 'no corrections during takeoff or fall');
    await walker.context().close();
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

    // B shoots their own parked craft with the lasgun: both players see it destroyed.
    const teamCraft = (page, team) => page.evaluate(team => { const c = window.__t.flight.crafts.find(c => c.id === team); return { down: c.down, shown: c.model.group.visible }; }, team);
    const [teamA, teamB] = [await a.evaluate(() => window.__t.mp.team), await b.evaluate(() => window.__t.mp.team)];
    await walkToCraft(b);
    await aimAtCraft(b, 'team');
    await tap(b, 'Digit3');
    await b.mouse.down();
    for (const end = Date.now() + 15000; !(await teamCraft(a, teamB)).down || !(await teamCraft(b, teamB)).down;) {
      assert.ok(Date.now() < end, 'both players see the shot craft destroyed');
      await b.waitForTimeout(100);
    }
    await b.mouse.up();
    assert.ok((await read(b)).hp > 0);

    // A hard landing hurts online too.
    await a.evaluate(() => window.__t.mp.socket.emit('fallDamage', { speed: 70 }));
    await until(a, 'fall damage is applied online', s => s.hp < 100 && s.hp > 0);

    // A crashes their craft: it is destroyed, A dies and respawns, and B sees the wreck gone.
    await walkToCraft(a);
    await tap(a, 'KeyE');
    await until(a, 'A boards again', s => s.piloting);
    await a.evaluate(() => window.__t.mp.socket.emit('raptorCrash', { speed: ThopterKit.frames.raptor.boost }));
    await until(a, 'the crash kills A', s => !s.piloting && s.hp === 0);
    assert.deepEqual([await teamCraft(a, teamA), await teamCraft(b, teamA)], [{ down: true, shown: false }, { down: true, shown: false }]);
    await until(a, 'A respawns', s => s.hp === 100 && !s.piloting);
    assert.deepEqual(errors, [], 'no browser errors');
    console.log(JSON.stringify({ solo: 'ok', twoPlayers: 'ok', roofTakeoff: 'ok', fps, errors }, null, 2));
  } catch (e) {
    if (errors.length) console.error('Browser errors:', errors);
    throw e;
  } finally {
    await browser?.close();
    child?.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
