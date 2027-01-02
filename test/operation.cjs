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
      if (fremen) {
        await page.evaluate(require('./patrol-infantry.cjs'));
        await page.reload();
        await page.evaluate(require('./thumper-return.cjs'));
        await page.reload();
      }
      await page.evaluate(async () => {
        window.game = await import('/client/main.js');
        window.st = (await import('/client/state.js')).state;
        window.respawn = (await import('/client/player/spawn.js')).respawnAtBase;
        window.ground = await import('/client/world/arrakis/terrain.js');
        window.actors = await import('/client/missions/npcs.js');
        window.weaponController = (await import('/client/main.js')).weaponController;
        window.knife = await import('/client/weapons/knife.js');
        window.shield = await import('/client/weapons/shield.js');
        window.trainingCount = actors.npcs.length;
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
        for (const hull of operation.targets) {
          const { x, y, z } = hull.model.group.position;
          const target = { id: hull.id, x, y, z, hull };
          const lock = ThopterKit.lock({x, y, z:z + 100}, {x:0, y:0, z:-1}, [target], 'pilot');
          const hostile = game.offlineTeam === 'fremen' ? hull === harvester : hull !== harvester;
          if (!!lock !== hostile) throw Error('Incorrect missile lock on ' + hull.label);
        }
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
            st.elapsed += 1 / 30;
            patrol.update(1 / 30);
            operation.update(1 / 30);
            game.raptorWeapons.ordnance.update(1 / 30, null);
            actors.updateNpcs(1 / 30);
          }
        };
        approach();
        const { phase, ambush } = operation;
        const aircraft = flight.patrol.filter(c => !c.down);
        if (game.offlineTeam === 'fremen') {
          advance(17);
          return { phase, aircraft: aircraft.length, shields: aircraft.every(c => c.shield.active),
            before: guard.frame.hp, after: guard.health, infantry: ambush.fighters.length };
        }
        const sands = ambush.fighters.filter(f => f.mode === 'sand');
        const wings = ambush.fighters.filter(f => f.mode === 'ridge');
        const cliffs = wings.every(f => ground.getSurfaceType(f.from.x, f.from.z) === 'rock' && f.from.y > f.post.y + 40);
        advance(6);
        const concealed = sands.every(f => !f.npc.root.visible && f.wake.visible && !actors.npcs.includes(f.npc)
          && f.npc.root.position.distanceTo(f.from) > 0 && ground.getSurfaceType(f.npc.root.position.x, f.npc.root.position.z) === 'sand');
        const gliding = wings.some(f => f.wing.active && f.wing.spread === 1 && actors.npcs.includes(f.npc)
          && f.npc.root.position.y < f.from.y && f.npc.root.position.y > f.post.y);
        advance(6);
        const launcher = sands.find(f => f.glint.visible);
        const firingPosition = launcher?.npc.root.position.clone();
        const aiming = launcher?.npc.root.userData.launcherRoot.visible && !launcher.npc.root.userData.knifeRoot.visible;
        advance(8);
        const moved = launcher?.npc.root.position.distanceTo(firingPosition) > 6;
        const landed = wings.every(f => !f.wing.active && f.npc.root.position.distanceTo(f.post) < .01);
        return {phase, aircraft: aircraft.length, sand: sands.length, wings: wings.length,
          cliffs, concealed, gliding, aiming, landed, moved, before: guard.frame.hp, after: guard.health};
      });
      console.log(faction, raid);
      assert.equal(raid.phase, 'defend');
      if (fremen) {
        assert.equal(raid.aircraft, 2);
        assert.equal(raid.infantry, 0);
        assert.ok(raid.shields && raid.after < raid.before && raid.after > 0);
      } else {
        assert.equal(raid.aircraft, 0);
        assert.equal(raid.sand, 2);
        assert.equal(raid.wings, 2);
        assert.ok(raid.cliffs && raid.concealed && raid.gliding && raid.aiming && raid.landed && raid.moved);
        assert.equal(raid.before - raid.after, 72);
        const ambush = await page.evaluate(() => {
          const { operation, player, raptorWeapons: { ordnance } } = game;
          advance(60);
          const failed = operation.phase;
          operation.reset();
          approach();
          advance(4);
          const { fighters } = operation.ambush;
          const scout = fighters.find(f => f.mode === 'sand');
          player.position.copy(scout.npc.root.position);
          advance(1);
          const exposed = actors.npcs.includes(scout.npc) && !scout.wake.visible && scout.npc.root.visible;
          operation.reset();
          const reset = actors.npcs.length === trainingCount && !scout.npc.root.visible;
          approach();
          advance(5);
          window.shoot = f => {
            const at = f.npc.targetPivot.getWorldPosition(player.position.clone());
            const above = at.clone();
            above.y += 12;
            const d = at.sub(above).normalize();
            for (let i = 0; i < 3; i++) {
              ordnance.fireOnFoot(above, d, 'rifle');
              ordnance.update(1 / 20, null);
            }
          };
          const wing = fighters.find(f => f.wing.active);
          shoot(wing);
          const downed = wing.npc.dead && !wing.wing.active;
          advance(7);
          shoot(fighters.find(f => f.glint.visible));
          advance(2.5);
          const interrupted = operation.targets[2].health === operation.targets[2].frame.hp;
          return {failed, exposed, reset, downed, interrupted};
        });
        assert.deepEqual(ambush, {failed:'lost', exposed:true, reset:true, downed:true, interrupted:true});
        const combat = await page.evaluate(() => {
          const {operation, player, camera} = game;
          const faceRaider = distance => {
            operation.reset();
            st.playerHealth = 100;
            st.shieldActive = false;
            st.shieldCharge = 1;
            st.spawnProtectionTimer = st.noiseImpulse = st.noiseLevel = 0;
            approach();
            advance(12);
            const f = operation.ambush.fighters.find(f => f.glint.visible);
            const root = f.npc.root;
            player.position.copy(root.position).addScaledVector(root.getWorldDirection(player.position.clone()), distance);
            const p = player.position;
            p.y = ground.samplePlayerGroundHeight(p.x, p.z);
            camera.position.copy(p).y += 2.5;
            camera.lookAt(root.position.x, root.position.y + 2, root.position.z);
            advance(.1);
            return f;
          };
          // Catch the first launcher from behind and swing again on cooldown
          // without turning the camera to follow the defender.
          const f = faceRaider(-3.8);
          const start = f.npc.root.position.clone();
          st.holstered = false;
          weaponController.equipWeapon('knife');
          const hint = knife.npcKnifeHint();
          const stab = () => {
            if (!weaponController.tryPrimaryAttack()) throw Error('Knife not ready');
            knife.updateKnifeCombat(.07);
          };
          stab();
          const first = f.npc.health;
          advance(.44);
          knife.updateKnifeCombat(.44);
          const dodge = f.npc.root.position.distanceTo(start);
          const turned = actors.npcFacingPlayer(f.npc);
          const drewKnife = f.npc.root.userData.knifeRoot.visible && !f.glint.visible;
          stab();
          const second = f.npc.health;
          knife.updateKnifeCombat(.5);
          advance(1.6);
          const counter = st.playerHealth;
          const cancelled = f.ammo === 4;
          const heard = faceRaider(-5);
          st.noiseLevel = .55;
          st.shieldActive = true;
          const random = Math.random;
          Math.random = () => .1; // Force a piercing strike for this encounter.
          try { advance(.85); } finally { Math.random = random; }
          const shieldCut = [heard.mode, st.playerHealth, st.shieldCharge];
          const shooter = faceRaider(30);
          advance(1.4);
          const rifle = [shooter.npc.root.userData.rifleRoot.visible, st.playerHealth];
          st.shieldActive = true;
          st.shieldFlash = 0;
          advance(1.5);
          const blocked = [st.playerHealth, st.shieldFlash];
          // Put the crawler between the two and stop making noise.
          const crawler = operation.targets[2];
          const p = player.position, enemy = shooter.npc.root.position;
          const seen = p.clone();
          const away = p.clone().set(crawler.x - enemy.x, 0, crawler.z - enemy.z).normalize();
          p.set(crawler.x, crawler.y, crawler.z).addScaledVector(away, 24);
          p.y = ground.samplePlayerGroundHeight(p.x, p.z);
          st.shieldActive = false;
          // The second ambusher is still underground when the first spots
          // us. It should surface on schedule and search the old position.
          advance(2);
          const runner = operation.ambush.fighters.find(f => f.flank);
          const searched = runner?.flank.running && runner.flank.point.equals(seen);
          advance(10);
          const lost = searched && !runner.flank && !runner.shot;
          const resumed = [shooter.mode, shooter.npc.root.userData.launcherRoot.visible, st.playerHealth];
          faceRaider(3.7);
          st.playerHealth = 10;
          advance(1.2);
          const death = [st.killedByRaider, st.playerHealth];
          shield.updateHoltzmanDeath(2.1);
          const recovered = st.playerHealth === 100 && !st.killedByRaider;
          operation.reset();
          approach();
          return {hint, first, second, dodge, turned, drewKnife, counter, cancelled, shieldCut, rifle, blocked, lost, resumed, death, recovered};
        });
        console.log('Raider combat', combat);
        assert.match(combat.hint, /Backstab/);
        assert.equal(combat.first, 25);
        assert.equal(combat.second, 25);
        assert.ok(combat.dodge > 4 && combat.turned > .8 && combat.drewKnife && combat.cancelled);
        assert.ok(combat.counter <= 75);
        assert.deepEqual(combat.shieldCut, ['engaged', 85, 1]);
        assert.deepEqual(combat.rifle, [true, 55]);
        assert.deepEqual(combat.blocked, [55, 1]);
        assert.ok(combat.lost);
        assert.deepEqual(combat.resumed, ['ready', true, 55]);
        assert.deepEqual(combat.death, ['knife', 0]);
        assert.ok(combat.recovered);
        const squad = await page.evaluate(async () => {
          const { hitTarget } = await import('/client/weapons/targets.js');
          const { operation, player } = game;
          const { fighters } = operation.ambush;
          const crawler = operation.targets[2];
          operation.reset();
          st.spawnProtectionTimer = st.noiseLevel = st.noiseImpulse = 0;
          st.shieldActive = false;
          st.playerHealth = 1000; // stay alive to observe both rifles
          approach();
          advance(21.2);
          const aiming = fighters.find(f => f.glint.visible);
          const spotter = fighters[0], root = spotter.npc.root;
          const previousShot = spotter.shot;
          const forward = root.getWorldDirection(player.position.clone());
          const p = player.position.copy(root.position).addScaledVector(forward, -24);
          p.y = ground.samplePlayerGroundHeight(p.x, p.z);
          advance(.7);
          const quiet = fighters.every(f => !f.flank && f.mode !== 'engaged');
          hitTarget(spotter.npc, 1, 25);
          advance(.25);
          const delay = fighters.every(f => !f.flank);
          advance(.6);
          const helper = fighters.find(f => f.flank);
          if (!helper || helper === spotter) throw Error('No support after a visible hit');
          const reserve = fighters.filter(f => f !== helper && f !== spotter);
          const hp = crawler.health;
          const helperShot = helper.shot;
          advance(4);
          const moving = helper.flank?.running && helper.npc.root.position.distanceTo(helper.post) > 40
            && helper.shot === helperShot && !helper.glint.visible && helper.npc.root.userData.rifleRoot.visible;
          advance(6);
          const delta = helper.npc.root.position.clone().sub(p);
          const lateral = Math.abs(delta.x * forward.z - delta.z * forward.x);
          const crossfire = helper.shot !== helperShot && spotter.shot !== previousShot
            && helper.flank?.running === false && lateral > 15;
          const pressure = reserve.every(f => !f.flank && f.mode !== 'engaged')
            && reserve.includes(aiming) && aiming.ammo === 3 && hp - crawler.health === 72;
          // Losing the runner and one launcher must leave the survivor on task.
          shoot(helper);
          shoot(reserve[0]);
          advance(1);
          const lastLauncher = helper.npc.dead && reserve[0].npc.dead && fighters.every(f => !f.flank);
          operation.reset();
          st.playerHealth = 100;
          approach();
          advance(20);
          const lone = fighters[1].npc.root;
          p.copy(lone.position).addScaledVector(lone.getWorldDirection(p.clone()), -4);
          p.y = ground.samplePlayerGroundHeight(p.x, p.z);
          hitTarget(fighters[1].npc, 1, 100, { silent:true });
          advance(1);
          const interrupted = fighters[1].npc.dead && fighters.every(f => !f.flank);
          operation.reset();
          approach();
          return {quiet, delay, moving, crossfire, pressure, lastLauncher, interrupted};
        });
        console.log('Squad response', squad);
        assert.deepEqual(squad, {quiet:true, delay:true, moving:true, crossfire:true, pressure:true, lastLauncher:true, interrupted:true});
      }
      const result = await page.evaluate(() => {
        const { flight, patrol, operation } = game;
        const [west, east, crawler] = operation.targets;
        advance(70);
        const undefended = operation.phase;
        // The accelerated raid skips the normal frame-loop death countdown.
        if (st.holtzmanDeathTimer > 0) shield.updateHoltzmanDeath(st.holtzmanDeathTimer + .1);
        if (!st.playerHealth) throw Error('Defender did not respawn before retry');
        operation.reset();
        approach();
        if (game.offlineTeam === 'fremen') {
          // The scouts arrive protected. Wait for the real staggered openings,
          // then fire a Lance broadside through each exposed engine bay.
          for (const scout of flight.patrol) {
            flight.strike(scout, 'missile', 500);
            if (!scout.shield.active || scout.health !== scout.frame.hp) throw Error('Scout shield failed');
          }
          for (const scout of flight.patrol) {
            for (let i = 0; i < 360 && scout.shield.active; i++) advance(1 / 30);
            if (scout.shield.active) throw Error('Scout never lowered its field');
            const g = scout.model.group;
            const d = g.position.clone().set(-Math.cos(scout.yaw), 0, Math.sin(scout.yaw));
            const origin = g.localToWorld(g.position.clone().set(...scout.frame.engines[1])).addScaledVector(d, -8);
            const { ordnance } = game.raptorWeapons;
            ordnance.launch(ThopterKit.footShot('local', origin, d, scout.id, 'lance'), true);
            ordnance.update(1 / 30, null);
            if (!scout.down) throw Error('Exposed scout engine survived a direct Lance hit');
          }
        } else {
          advance(20);
          for (const f of operation.ambush.fighters) shoot(f);
        }
        advance(5);
        if (actors.npcs.length !== trainingCount) throw Error('Ambushers survived mission cleanup');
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
      if (fremen) {
        // Switch sides with a missile already headed for the crawler.
        await page.evaluate(() => document.exitPointerLock());
        await page.waitForFunction(() => st.paused);
        await page.evaluate(() => {
          const { operation, raptorWeapons: { ordnance } } = game;
          const hull = operation.targets[2];
          operation.reset();
          const { x, y, z } = hull.model.group.position;
          const shot = { id: 'switch-test', kind:'missile', lock:hull.id, age:0, x, y, z:z+30,
            d:{x:0,y:0,z:-1}, source:'fremen', owner:'local' };
          ordnance.launch(shot, true);
        });
        await page.locator('#adminToggle').click();
        await page.getByRole('button', {name:/Harkonnen · belt/i}).click();
        await page.locator('#adminToggle').click();
        await page.mouse.click(640,360);
        await page.waitForFunction(() => !st.paused);
        assert.equal(await page.evaluate(() => {
          const crawler = game.operation.targets[2];
          advance(.5);
          const intact = crawler.health === crawler.frame.hp;
          game.flight.strike(crawler, 'missile', 500);
          return intact;
        }), true);
        await page.locator('#raceHud.replay').waitFor({state:'visible'});
        await page.keyboard.press('r');
        await page.locator('#overlay[data-mode=harkonnen]').waitFor({state:'visible'});
        assert.equal(new URL(page.url()).searchParams.get('seed'), 'abcdef');
      }
      await page.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
