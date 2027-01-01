// Kills figures in a real browser, one frame at a time, and checks how each body falls and settles.
// Run with npm run test:death. SHOTS=<folder> also saves a strip of pictures for each case.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const HOOK = `
window.__t = { scene, THREE, state, mp, player, camera, controls, npcs, remotePlayers, samplePlayerGroundHeight, sampleGroundHeight, animate };
animate();
`;
const SHOTS = process.env.SHOTS;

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
    browser = await chromium.launch({ executablePath, headless: true, args });

    async function open(query) {
      const page = await (await browser.newContext({ viewport: { width: 960, height: 640 } })).newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.route(base + '/client/main.js', async route => {
        const response = await route.fetch();
        let body = await response.text();
        for (const [from, to] of [
          ['\nanimate();\n', HOOK],
          ['  const delta = Math.min(frameTimer.getDelta(), 0.05);\n', '  const delta = window.__dt ?? Math.min(frameTimer.getDelta(), 0.05);\n'],
          ['  requestAnimationFrame(animate);\n', '  if (!window.__hold) requestAnimationFrame(animate);\n'],
          ['  updateWormHiss();\n', '  updateWormHiss();\n  window.__shot?.();\n'],
        ]) {
          assert.ok(body.includes(from), `startup hook: ${from}`);
          body = body.replace(from, () => to);
        }
        await route.fulfill({ response, body });
      });
      await page.goto(`${base}/?seed=abcdef${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__t);
      await page.locator('#overlayCta').click();
      await page.waitForFunction(() => window.__t.controls.isLocked);
      await page.evaluate(async () => { __t.death = await import('/client/player/death.js'); __t.collision = await import('/client/world/collision.js'); __t.terrain = await import('/client/world/arrakis/terrain.js'); });
      return page;
    }

    const solo = await open('&solo&sandbox');
    await solo.waitForTimeout(500);
    await solo.evaluate(() => { window.__hold = true; window.__dt = 1 / 60; });
    await solo.waitForTimeout(100);

    // Slopes: the flattest and a steep patch of open sand, and rock, near the start.
    const spots = await solo.evaluate(() => {
      const t = __t, h = (x, z) => t.sampleGroundHeight(x, z), o = { x: -700, z: -800 };
      let flat = null, steep = null;
      for (let i = 0; i < 9000; i += 1) {
        const a = i * 2.39996, r = 90 + i * 0.05, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        let open = true;
        for (let k = 0; k < 24 && open; k += 1) open = t.terrain.getSurfaceType(x + Math.cos(k) * k * 0.8, z + Math.sin(k) * k * 0.8) === 'sand';
        if (!open) continue;
        const g = Math.hypot(h(x + 2, z) - h(x - 2, z), h(x, z + 2) - h(x, z - 2)) / 4;
        if (!flat || g < flat.g) flat = { x, z, g };
        if (g < 0.72 && (!steep || g > steep.g)) steep = { x, z, g };
      }
      // Level ground with a sheer rock face about 3 units away.
      let wall = null;
      const from = new t.THREE.Vector3(), way = new t.THREE.Vector3();
      const clear = (x, y, z) => t.collision.raycastWorldCollision(from.set(x, y, z), way, 5)?.distance ?? 99;
      for (let i = 0; i < 60000 && !wall; i += 1) {
        const a = i * 2.39996, r = i * 0.012, x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
        const y = t.samplePlayerGroundHeight(x, z);
        way.set(0, 1, 0);
        if (clear(x, y + 0.3, z) < 99) continue;
        const round = [];
        for (let k = 0; k < 8; k += 1) {
          way.set(Math.cos(k * Math.PI / 4), 0, Math.sin(k * Math.PI / 4));
          round.push([0.8, 2.5, 4.5].map(up => clear(x, y + up, z)));
        }
        const k = round.findIndex(hits => Math.min(...hits) > 2.3 && Math.max(...hits) < 3.4);
        if (k < 0 || round.some(hits => Math.min(...hits) < 2)) continue;
        wall = { x, z, reach: Math.max(...round[k]), dx: Math.cos(k * Math.PI / 4), dz: Math.sin(k * Math.PI / 4) };
      }
      return { flat, steep, wall };
    });
    console.log('ground', JSON.stringify(spots));

    const settle = [];
    async function kill(name, { spot, wall = false, source, yaw = 0, from = null, velocity = null, lift = 0, weapon = 'knife', who = 'npc', crouch = 0, way = null, burns = false }) {
      await solo.evaluate(([o]) => {
        const t = __t, f = o.who === 'player' ? t.player : t.npcs[0].root;
        t.death.endDeath(f);
        t.npcs[0].patrol = null;
        t.npcs[0].dead = false;
        const y = t.samplePlayerGroundHeight(o.spot.x, o.spot.z) + o.lift;
        f.position.set(o.spot.x, y, o.spot.z);
        f.rotation.set(0, o.yaw, 0);
        f.visible = true;
        for (const [k, w] of Object.entries(f.userData.armState.weapons)) w.visible = k === o.weapon;
        f.userData.armState.weapon = o.weapon;
        t.figure = f;
        t.focus = f.position.clone();
        window.__shot = () => {
          t.focus.lerp(f.position, 0.3);
          t.camera.position.copy(t.focus).add(new t.THREE.Vector3(9, 5, 7));
          t.camera.position.y = Math.max(t.camera.position.y, t.sampleGroundHeight(t.camera.position.x, t.camera.position.z) + 2);
          t.camera.lookAt(t.focus.x, t.focus.y + 1.8, t.focus.z);
          t.camera.updateMatrixWorld();
        };
        for (let i = 0; i < 3; i += 1) t.animate();
        // the npc stays as posed: keep the game from walking it off
        f.position.set(o.spot.x, y, o.spot.z);
        f.rotation.set(0, o.yaw, 0);
        const from = o.from && f.position.clone().add(new t.THREE.Vector3(...o.from));
        if (o.who === 'npc') { t.npcs[0].dead = true; t.npcs[0].respawnTimer = 60; t.npcs[0].deathKind = o.source; }
        t.death.startDeath(f, o.source, { from, velocity: o.velocity, way: o.way });
      }, [{ way, spot, source, yaw, from, velocity, lift, weapon, who, crouch }]);
      const frames = SHOTS ? [0, 6, 12, 18, 24, 33, 45, 70, 150, 300] : [300];
      let at = 0;
      for (const frame of frames) {
        await solo.evaluate(n => { for (let i = 0; i < n; i += 1) { if (__t.state.holtzmanDeathTimer > 0) __t.state.holtzmanDeathTimer = 9; __t.animate(); } }, frame - at);
        at = frame;
        if (SHOTS) await solo.screenshot({ path: path.join(SHOTS, `${name}-${String(frame).padStart(3, '0')}.png`), clip: { x: 240, y: 110, width: 480, height: 420 } });
      }
      if (burns) {
        assert.ok(await solo.evaluate(() => __t.figure.userData.deathBody.gone && !__t.figure.visible), `${name}: leaves no body`);
        return null;
      }
      const result = await solo.evaluate(() => {
        const t = __t, b = t.figure.userData.deathBody, p = b.points;
        const over = p.slice(0, 14).map(v => v.y - t.samplePlayerGroundHeight(v.x, v.z, v.y));
        const d = (a, c) => p[a].distanceTo(p[c]);
        return { asleep: b.asleep, finite: p.every(v => Number.isFinite(v.x + v.y + v.z)), highest: Math.max(...over), lowest: Math.min(...over),
          bones: [d(1, 6), d(6, 8), d(3, 10), d(10, 12), d(1, 2)].map(n => +n.toFixed(2)),
          moved: [t.figure.position.x, t.figure.position.z] };
      });
      settle.push([name, result]);
      if (process.env.TRACE && !result.asleep) console.log(await solo.evaluate(() => {
        const p = __t.figure.userData.deathBody.points, out = [];
        for (let k = 0; k < 6; k += 1) { const m = p.map(v => v.clone()); __t.animate(); out.push(p.map((v, i) => v.distanceTo(m[i]).toFixed(3)).join(' ')); }
        return out.join('\n');
      }));
      console.log(name, JSON.stringify(result));
      assert.ok(result.finite, `${name}: points stay finite`);
      assert.ok(result.asleep, `${name}: comes to rest within 5 seconds`);
      if (!wall) assert.ok(result.highest < 2, `${name}: ends lying down (${result.highest.toFixed(2)} high)`);
      if (!wall) assert.ok(result.lowest > -0.1, `${name}: stays out of the ground (${result.lowest.toFixed(2)})`);
      [0.9, 0.84, 1.15, 1.105, 1.36].forEach((n, i) => assert.ok(Math.abs(result.bones[i] - n) < 0.08, `${name}: bone ${i} keeps its length (${result.bones[i]})`));
      return result;
    }

    const front = await kill('dart-front', { spot: spots.flat, source: 'maula', from: [0, 0, 20], weapon: 'maula' });
    assert.ok(front.moved[1] < spots.flat.z - 0.8, 'a dart from the front knocks the body back');
    const back = await kill('dart-behind', { spot: spots.flat, source: 'maula', from: [0, 0, -20], weapon: 'lasgun' });
    assert.ok(back.moved[1] > spots.flat.z + 0.8, 'a dart from behind knocks it forward');
    const side = await kill('dart-side', { spot: spots.flat, source: 'maula', from: [20, 0, 0], yaw: 0 });
    assert.ok(side.moved[0] < spots.flat.x - 0.5, 'a dart from the side knocks it sideways');
    await kill('dart-slope', { spot: spots.steep, source: 'maula', from: [-6, 0, 12], yaw: 0.6 });
    await kill('dart-midair', { spot: spots.flat, source: 'maula', from: [0, 0, 20], lift: 9, velocity: { x: 6, y: 3, z: 0 } });
    await kill('fall', { spot: spots.flat, source: 'fall', velocity: { x: 0, y: 0, z: 8 } });
    await kill('fall-slope', { spot: spots.steep, source: 'fall', yaw: 1.5 });

    const near = { spot: spots.flat, from: [0, 0, 8] };
    const reach = {};
    for (const source of ['knife', 'rifle', 'raptorGuns', 'cannon', 'explosion', 'hammer', 'something new']) {
      const r = await kill(source.replace(' ', '-'), { ...near, source, weapon: 'maula' });
      reach[source] = spots.flat.z - r.moved[1];
      assert.ok(reach[source] > 0, `${source}: falls away from the attacker`);
    }
    assert.ok(reach.explosion > reach.rifle + 2, `a blast throws a body: ${JSON.stringify(reach)}`);
    await kill('poison', { spot: spots.flat, source: 'poison' });
    const blown = await kill('storm', { spot: spots.flat, source: 'storm', way: { x: 1, z: 0 } });
    assert.ok(blown.moved[0] > spots.flat.x + 3, 'the storm drags it downwind');
    await kill('lasgun', { ...near, source: 'lasgun', burns: true });
    await kill('atomic', { ...near, source: 'atomic_holtzman', burns: true });
    await kill('worm', { spot: spots.flat, source: 'worm', from: [6, 0, 4], burns: true });

    // Beside a rock spire: slumps against it instead of passing through.
    const { wall } = spots;
    const slumped = await kill('dart-wall', { spot: wall, wall: true, source: 'maula', from: [-wall.dx * 20, 0, -wall.dz * 20], yaw: Math.atan2(-wall.dx, -wall.dz), weapon: 'maula' });
    assert.ok((slumped.moved[0] - wall.x) * wall.dx + (slumped.moved[1] - wall.z) * wall.dz < wall.reach, 'the rock stops the body');

    // Standing up again leaves no trace of the fall.
    const upright = await solo.evaluate(() => {
      const f = __t.figure;
      __t.death.endDeath(f);
      const u = f.userData;
      return { tilt: Math.abs(u.pelvis.rotation.x) + Math.abs(u.upperBody.rotation.x) + Math.abs(f.rotation.x) + Math.abs(f.rotation.z), hip: u.pelvis.position.y, body: u.deathBody };
    });
    assert.ok(upright.tilt < 0.01 && Math.abs(upright.hip - 2.49) < 0.05 && !upright.body, JSON.stringify(upright));

    const cost = await solo.evaluate(() => {
      const t = __t, made = t.npcs.slice(0, 6).map(n => n.root);
      for (const f of made) t.death.startDeath(f, 'maula', {});
      const start = performance.now();
      for (let i = 0; i < 60; i += 1) t.death.updateDeaths(1 / 60);
      const ms = (performance.now() - start) / 60;
      made.forEach(t.death.endDeath);
      return { bodies: made.length, msPerFrame: +ms.toFixed(2) };
    });
    console.log('cost', JSON.stringify(cost));

    // The whole path in solo play: a real fall kills, the body drops, and the player respawns whole.
    await solo.evaluate(spot => {
      const t = __t;
      window.__shot = null;
      t.player.position.set(spot.x, t.sampleGroundHeight(spot.x, spot.z) + 30, spot.z);
      t.player.userData.velocity.set(4, -300, 0);
      t.player.userData.grounded = false;
      t.state.spawnProtectionTimer = 0;
      t.state.playerHealth = 100;
      for (let i = 0; i < 400 && !t.player.userData.deathBody; i += 1) t.animate();
    }, spots.flat);
    assert.ok(await solo.evaluate(() => __t.player.userData.deathBody && __t.state.deathByFall), 'a long fall drops the player');
    await solo.evaluate(() => { for (let i = 0; i < 70; i += 1) __t.animate(); });
    if (SHOTS) await solo.screenshot({ path: path.join(SHOTS, 'real-fall.png') });
    const wingOn = () => solo.evaluate(() => { const p = __t.player, w = p.getObjectByName('Stowed glider'); return w && (w.parent === p.userData.upperBody ? 'back' : w.parent === p ? 'figure' : 'lost'); });
    assert.equal(await wingOn(), 'back', 'the folded glider falls with the body');
    const again = await solo.evaluate(() => {
      const t = __t;
      for (let i = 0; i < 90; i += 1) t.animate();
      return { body: t.player.userData.deathBody, tilt: Math.abs(t.player.rotation.x) + Math.abs(t.player.userData.pelvis.rotation.x), hp: t.state.playerHealth };
    });
    assert.ok(!again.body && again.tilt < 0.01 && again.hp === 100, `respawns upright ${JSON.stringify(again)}`);
    assert.equal(await wingOn(), 'figure', 'and goes back where it was');

    // Solo: a rocket's blast kills and throws the player; an exploding craft catches a training enemy; a knife draws blood.
    const area = await solo.evaluate(async spot => {
      const t = __t, blast = await import('/client/blast.js'), knife = await import('/client/weapons/knife.js'), V = t.THREE.Vector3;
      const y = t.samplePlayerGroundHeight(spot.x, spot.z);
      const bot = t.npcs[0];
      t.death.endDeath(bot.root);
      bot.dead = false; bot.health = 40; bot.root.position.set(spot.x + 12, y, spot.z); bot.root.visible = true; bot.root.updateMatrixWorld(true);
      blast.wreckBlast(new V(spot.x, y + 2, spot.z), null, 'missile');
      const botBody = Boolean(bot.root.userData.deathBody);
      t.player.position.set(spot.x, y, spot.z);
      t.state.playerHealth = 20; t.state.spawnProtectionTimer = 0;
      blast.blastPlayer(60, 'lance', new V(spot.x + 3, y, spot.z));
      const playerBody = Boolean(t.player.userData.deathBody);
      knife.triggerKnifeImpact(new V(spot.x, y + 3, spot.z), new V(1, 0, 0), { body: true });
      t.animate();
      const wet = Boolean(t.scene.getObjectByName('Blood'));
      return { botBody, playerBody, wet };
    }, spots.flat);
    assert.deepEqual(area, { botBody: true, playerBody: true, wet: true });
    if (SHOTS) {
      await solo.evaluate(() => {
        const t = __t, p = t.player.position.clone();
        window.__shot = () => { t.camera.position.set(p.x + 5, p.y + 4, p.z + 5); t.camera.lookAt(p.x + 1, p.y + 1.5, p.z); t.camera.updateMatrixWorld(); };
      });
      for (let i = 0; i < 4; i += 1) {
        await solo.evaluate(() => { for (let k = 0; k < 6; k += 1) __t.animate(); });
        await solo.screenshot({ path: path.join(SHOTS, `blood-${i}.png`) });
      }
    }

    // Solo: the worm takes the player, who comes back whole.
    await solo.evaluate(async spot => {
      const t = __t, worm = await import('/client/worms/worm.js');
      window.__shot = null;
      for (let i = 0; i < 400 && t.state.holtzmanDeathTimer > 0; i += 1) t.animate();
      t.player.position.set(spot.x, t.samplePlayerGroundHeight(spot.x, spot.z), spot.z);
      const actor = (await import('/client/state.js')).worm;
      actor.state = 'inbound';
      actor.position.copy(t.player.position).x -= 21.3;
      actor.velocity.set(48, 0, 0);
      WormPursuit.setTarget(actor, t.player.position.clone().add(new t.THREE.Vector3(300, 0, 0)));
      Object.assign(t.state, { surfaceType: 'sand', playerHealth: 100, spawnProtectionTimer: 0, wormPhase: 'idle' });
      worm.updateWormActor(1 / 60);
      if (t.state.wormPhase !== 'devour' || t.state.playerHealth !== 0) throw Error('first pass missed');

    }, spots.flat);
    for (let i = 0; i < 8; i += 1) {
      await solo.evaluate(() => { for (let k = 0; k < 21; k += 1) __t.animate(); });
      if (SHOTS) await solo.screenshot({ path: path.join(SHOTS, `devoured-${i}.png`) });
    }
    assert.ok(await solo.evaluate(() => __t.player.userData.deathBody.gone && !__t.player.visible), 'the worm swallows the player');
    const countdown = await solo.evaluate(() => {
      for (let i = 0; i < 60; i++) __t.animate();
      return { phase: __t.state.wormPhase, hp: __t.state.playerHealth, hint: document.querySelector('#deathHint').innerText };
    });
    assert.equal(countdown.phase, 'recover');
    assert.equal(countdown.hp, 0);
    assert.match(countdown.hint, /Fremen base in 5s/i);
    assert.equal(await solo.isVisible('#playerHud'), false);
    if (SHOTS) await solo.screenshot({ path: path.join(SHOTS, 'worm-countdown.png') });
    const back2 = await solo.evaluate(() => {
      for (let i = 0; i < 235; i++) __t.animate();
      const before = __t.state.playerHealth;
      for (let i = 0; i < 48; i++) __t.animate();
      const p = __t.player.position;
      return { before, hp: __t.state.playerHealth, base: GameWorld.isOnBasePlatform(p.x, p.z),
        distance: p.distanceTo(__t.state.wormDevourStart), body: !!__t.player.userData.deathBody,
        seen: __t.player.visible, phase: __t.state.wormPhase };
    });
    assert.ok(!back2.body && back2.seen && back2.phase === 'idle' && back2.before === 0 &&
      back2.hp === 100 && back2.base && back2.distance > 36, JSON.stringify(back2));
    assert.equal(await solo.isVisible('#playerHud'), true);
    await solo.close();

    // Two connected players: both pages drop the same body, away from the shooter, and stand it up again.
    const a = await open(''), b = await open('');
    await a.waitForFunction(() => __t.remotePlayers.size === 1);
    await b.waitForFunction(() => __t.remotePlayers.size === 1);
    const ids = { a: await a.evaluate(() => __t.mp.socket.id), b: await b.evaluate(() => __t.mp.socket.id) };
    const bodyOn = (page, id) => page.evaluate(id => {
      const f = id === __t.mp.socket.id ? __t.player : __t.remotePlayers.get(id).mesh;
      const points = f.userData.deathBody?.points;
      return { down: Boolean(points), over: points && Math.max(...points.slice(0, 14).map(v => v.y - __t.samplePlayerGroundHeight(v.x, v.z, v.y))),
        lean: points && [points[0].x - points[12].x, points[0].z - points[12].z], tilt: f.rotation.x };
    }, id);
    await b.waitForTimeout(6000); // spawn protection
    await b.evaluate(() => __t.mp.socket.emit('fallDamage', { speed: 400 }));
    await b.waitForFunction(() => __t.player.userData.deathBody);
    await a.waitForTimeout(1500);
    for (const page of [a, b]) {
      const seen = await bodyOn(page, ids.b);
      assert.ok(seen.down && seen.over < 2, `fall seen by everyone ${JSON.stringify(seen)}`);
    }
    if (SHOTS) await b.screenshot({ path: path.join(SHOTS, 'online-fall.png') });
    await b.waitForFunction(() => !__t.player.userData.deathBody, null, { timeout: 8000 });
    await a.waitForTimeout(300);
    assert.equal((await bodyOn(a, ids.b)).down, false, 'the other page stands them up too');

    // Online, rockets and wrecks reach the training enemies, which only this page knows.
    const online = await a.evaluate(async () => {
      const t = __t, blast = await import('/client/blast.js');
      const hit = () => {
        const bot = t.npcs.find(n => !n.dead && !n.shieldActive), before = bot.health, at = bot.root.position.clone();
        at.y += 1; at.x += 4;
        return { bot, before, at };
      };
      const one = hit(); blast.onlineBlast(one.at, 'hammer');
      const two = hit(); blast.wreckBlast(two.at, null, 'missile');
      return [one.bot.health < one.before, two.bot.health < two.before];
    });
    assert.deepEqual(online, [true, true], 'blasts reach training enemies online');

    // A dart kill, as the server announces it.
    for (const page of [a, b]) await page.evaluate(ids => __t.mp.socket.listeners('playerKilled').forEach(f => f({ id: ids.b, killerId: ids.a, attackType: 'maula' })), ids);
    await a.waitForTimeout(700);
    const views = [await bodyOn(a, ids.b), await bodyOn(b, ids.b)];
    console.log('online dart', JSON.stringify(views));
    assert.ok(views.every(v => v.down && v.over < 2), 'both pages show the body down');
    const [u, v] = views.map(o => o.lean);
    assert.ok((u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)) > 0.7, 'the body falls the same way on both pages');

    // A running victim is ahead of the spectator's last frame when the worm strikes.
    const devour = page => page.evaluate(victimId => {
      const t = __t, socket = t.mp.socket, local = socket.id === victimId;
      const f = local ? t.player : t.remotePlayers.get(victimId).mesh;
      const emit = (type, data) => socket.listeners(type).forEach(cb => cb(data));
      const x = -660, z = -1033, y = t.sampleGroundHeight(x, z);
      emit('playerRespawned', { id: victimId, spawn: { x, z } });
      f.position.set(x + (local ? 1 : -3), y, z);
      f.rotation.set(0, local ? 0.2 : -0.6, 0);
      emit('playerDamaged', { id: victimId, health: 0, attackerId: 'worm' });
      emit('playerKilled', { id: victimId, killerId: 'worm', attackType: 'worm', aboard: false });
      const premature = Boolean(f.userData.deathBody);
      emit('wormDevourStart', { victimId, wormId: 0, start: { x, y, z, rotY: 0 }, target: { x: x + 10, z } });
      const start = [f.position.x - x, f.position.y - y, f.position.z - z, f.rotation.y];
      for (let i = 0; i < 15; i++) t.death.updateDeaths(1 / 60);
      const travel = f.position.x - x, visible = f.visible, height = f.position.y - y;
      for (let i = 0; i < 75; i++) t.death.updateDeaths(1 / 60);
      return { premature, start, travel, visible, height, swallowed: f.userData.deathBody.gone && !f.visible,
        devourCamera: t.state.wormPhase === 'devour' };
    }, ids.b);
    const [observer, victim] = await Promise.all([devour(a), devour(b)]);
    console.log('online worm', JSON.stringify({ observer, victim }));
    for (const view of [observer, victim]) {
      assert.equal(view.premature, false, 'wait for the mouth coordinates');
      assert.deepEqual(view.start, [0, 0, 0, 0], 'start at the server position and facing');
      assert.ok(view.height < 0, 'the ground gives way under the victim');
      assert.ok(view.travel > 3 && view.visible && view.swallowed, 'move toward the mouth, then disappear');
    }
    assert.ok(Math.abs(observer.travel - victim.travel) < 0.5, 'both pages show the same slide');
    assert.equal(observer.devourCamera, false);
    assert.equal(victim.devourCamera, true);
    assert.deepEqual(errors, []);
    console.log('death physics ok');
  } finally {
    await browser?.close();
    child?.kill();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
