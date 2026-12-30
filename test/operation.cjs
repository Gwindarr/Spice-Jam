// Exercise the solo deployment routes and advance the real raid simulation
// without waiting for 75 seconds of wall-clock time between assertions.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '0', MAP_SEED: '11259375' },
  });
  let browser;
  const errors = [];
  try {
    const base = await new Promise((resolve, reject) => {
      server.stdout.on('data', data => {
        const match = String(data).match(/listening on :(\d+)/);
        if (match) resolve('http://localhost:' + match[1]);
      });
      server.stderr.pipe(process.stderr);
      server.on('error', reject);
      server.on('exit', code => reject(new Error('Server stopped with code ' + code)));
    });
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    const args = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
    browser = await chromium.launch({ executablePath, args });
    for (const faction of ['fremen', 'harkonnen']) {
      const fremen = faction === 'fremen';
      const page = await browser.newPage({ viewport: { width: 1180, height: 705 } });
      page.on('pageerror', error => { errors.push(error.message); console.error(error); });
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(base + '/?solo&mission&seed=abcdef' + (fremen ? '' : '&team=harkonnen'));
      await page.evaluate(async () => {
        window.game = await import('/client/main.js');
        window.st = (await import('/client/state.js')).state;
        window.respawn = (await import('/client/spawn.js')).respawnAtBase;
        window.ground = await import('/client/terrain.js');
        st.wormCooldown = 300;
        st.adminDayTime = .06;
      });
      assert.equal(await page.locator('#overlay').getAttribute('data-mode'), faction);
      await page.locator('#overlayCta').click();
      await page.waitForFunction(() => game.controls.isLocked);
      const spawn = await page.evaluate(() => game.player.position.toArray());
      assert.equal(await page.evaluate(() => game.offlineTeam), faction);
      assert.equal(await page.evaluate(() => game.operation.phase), 'deploy');
      assert.ok(await page.evaluate(() => game.homeDepot().worldPos.distanceTo(game.player.position) < 100));
      await page.waitForFunction(() => !st.paused);
      await page.keyboard.down('w');
      try {
        await page.waitForFunction(() => {
          const p = game.operation.homePad;
          return Math.hypot(game.player.position.x - p.x, game.player.position.z - p.z) < 12;
        }, null, { timeout: 16000 });
      } catch (err) {
        console.log('approach', await page.evaluate(async () => {
          const { player, controls, flight } = game;
          return { pos: player.position.toArray(), ship: game.operation.homePad,
            move: player.userData.velocity.toArray(), locked: controls.isLocked, paused: st.paused,
            w: (await import('/client/state.js')).keyState.KeyW, hull: player.userData.raptorContact,
            nearest: flight.crafts.find(c => Math.hypot(player.position.x - c.x, player.position.z - c.z) < 28)?.id };
        }));
        throw err;
      } finally { await page.keyboard.up('w'); }
      await page.keyboard.press('e');
      await page.waitForFunction(() => game.flight.piloting);
      assert.equal(await page.evaluate(() => game.flight.pilot.id), fremen ? 'fremen-safra' : 'arrakeen');
      await page.keyboard.down('Space');
      await page.waitForFunction(() => game.flight.mode !== 'landed');
      await page.keyboard.up('Space');
      assert.deepEqual(await page.evaluate(() => {
        game.flight.forceExit();
        respawn();
        return game.player.position.toArray();
      }), spawn);
      const raid = await page.evaluate(() => {
        const { player, camera, operation, patrol, flight } = game;
        const [west, east, harvester] = operation.targets;
        const guard = game.offlineTeam === 'fremen' ? west : harvester;
        window.approach = () => {
          const x = guard.x, z = guard.z + 26;
          ground.updateTerrainTiles(x, z, Infinity);
          player.position.set(x, ground.samplePlayerGroundHeight(x, z), z);
          player.userData.velocity.set(0, 0, 0);
          camera.rotation.set(-.12, 0, 0, 'YXZ');
          operation.update(1 / 60);
        };
        window.advance = seconds => {
          for (let i = 0; i < seconds * 30; i++) {
            patrol.update(1 / 30);
            operation.update(1 / 30);
          }
        };
        approach();
        const phase = operation.phase, shields = flight.patrol.every(c => c.shield.active);
        advance(17);
        return { phase, shields, before: guard.frame.hp, after: guard.health };
      });
      console.log(faction, raid);
      assert.equal(raid.phase, 'defend');
      assert.ok(raid.shields && raid.after < raid.before && raid.after > 0);
      const result = await page.evaluate(() => {
        const { flight, patrol, operation } = game;
        const [west, east, crawler] = operation.targets;
        advance(60);
        const undefended = operation.phase;
        operation.reset();
        approach();
        for (const scout of flight.patrol) flight.strike(scout, 'missile', 500);
        advance(.3);
        const counter = operation.phase;
        operation.draw();
        const route = document.querySelector('#raceRoute').textContent;
        const points = st.spiceScore;
        flight.wormStrike(west, 14);
        const rockSafe = !west.down;
        // Simulate a firing pass with the normal projectile, collision and damage code.
        const { ordnance } = game.raptorWeapons;
        let serial = 0;
        const strike = target => {
          const center = target.model.group.position;
          const origin = center.clone();
          origin.z += 60;
          origin.y += 30;
          const dir = center.clone().sub(origin).normalize();
          const plane = { pad: { model: 'raptor' }, id: 'arrakeen', occupant: 'local',
            x: origin.x, y: origin.y, z: origin.z, yaw: Math.PI, weapon: 'missile' };
          const aim = { id: target.id, hull: target, x: center.x, y: center.y, z: center.z };
          ordnance.launch(ThopterKit.launch(plane, dir, [aim], ++serial), true);
          for (let i = 0; i < 18; i++) ordnance.update(1 / 30, null);
        };
        let damage;
        if (game.offlineTeam === 'fremen') {
          strike(crawler);
          damage = crawler.frame.hp - crawler.health;
          flight.wormStrike(crawler, GameTuning.wormKillRadius);
        } else {
          strike(east);
          damage = east.frame.hp - east.health;
          strike(east);
          strike(west);
          strike(west);
        }
        advance(1);
        const disabled = game.offlineTeam === 'fremen' ? crawler.consumed && !crawler.wreck.visible
          : [west, east].every(t => t.down && !t.lights.visible);
        return { undefended, counter, route, rockSafe, damage, disabled, final: operation.phase, reward: st.spiceScore - points };
      });
      console.log(faction, result);
      assert.equal(result.undefended, 'lost');
      assert.equal(result.counter, 'raid');
      assert.match(result.route, fremen ? /harvester/i : /eastern ridge/i);
      assert.ok(result.rockSafe);
      assert.equal(result.damage, 84);
      assert.ok(result.disabled);
      assert.equal(result.final, 'won');
      assert.equal(result.reward, fremen ? 10 : 12);
      await page.locator('#raceHud.replay').waitFor({ state: 'visible' });
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
