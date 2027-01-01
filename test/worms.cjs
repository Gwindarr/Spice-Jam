// Several worms in a real browser. Run with npm run test:worms. Starts a server with four worms,
// checks the page keeps one worm per server worm, brings up the worm of the player's own range with
// a thumper, rides it, and then measures frame time with none, one and four worms on screen.
// Set WORM_SHOTS to a folder to keep screenshots.
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Tuning = require('../shared/tuning');

const WORMS = 4;
const SHOTS = process.env.WORM_SHOTS || '';
const HOOK = `
import * as __fleet from "./worms/worm-fleet.js";
window.__w = { fleet: __fleet, state, mp, player, remotePlayers, controls, camera, worm, wormRide, thumper, spiceObjective, renderer, THREE, sampleGroundHeight, ui, terrain, ROCK_PATCHES };
animate();
`;

(async () => {
  let child, browser, first;
  const errors = [], badResponses = [];
  try {
    child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(__dirname, '..'), env: { ...process.env, PORT: '0', MAP_SEED: '11259375', WORMS: String(WORMS) } });
    const base = await new Promise((resolve, reject) => {
      child.stdout.on('data', d => { const m = String(d).match(/listening on :(\d+)/); if (m) resolve(`http://localhost:${m[1]}`); });
      child.stderr.on('data', d => process.stderr.write(d));
      child.on('error', reject);
    });
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    // Uncapped frames, so the cost of extra worms shows up as frame time and not as a missed vsync.
    const args = ['--disable-features=LocalNetworkAccessChecks', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows', '--disable-gpu-vsync', '--disable-frame-rate-limit'];
    if (process.platform === 'darwin') args.push('--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist');
    browser = await chromium.launch({ executablePath, headless: true, args });

    async function open(options, tap) {
      const page = await (await browser.newContext(options)).newPage();
      page.on('pageerror', e => { errors.push(e.message); console.error(e); });
      page.on('console', m => { if (m.type() === 'error' || (m.type() === 'warning' && /THREE[.:]/.test(m.text()))) { errors.push(m.text()); console.error(m.text()); } });
      page.on('response', r => { if (r.status() >= 400) badResponses.push({ url: r.url(), status: r.status() }); });
      await page.route(base + '/client/main.js', async route => {
        const response = await route.fetch();
        const body = await response.text();
        assert.ok(body.includes('\nanimate();\n'), 'startup hook');
        await route.fulfill({ response, body: body.replace('\nanimate();\n', () => HOOK) });
      });
      await page.goto(base + '/?seed=abcdef', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__w?.mp.connected);
      await page.evaluate(() => { window.__sync = null; window.__w.mp.socket.on('wormsSync', list => { window.__sync = list; }); });
      await page.waitForFunction(() => window.__sync);
      if (tap) {
        await page.locator('#overlayCta').tap();
        await page.waitForFunction(() => document.querySelector('#overlay').classList.contains('hidden'));
      } else {
        await page.locator('#overlayCta').click();
        await page.waitForFunction(() => window.__w.controls.isLocked);
      }
      return page;
    }
    const read = page => page.evaluate(() => {
      const w = window.__w, p = w.player.position, seat = new w.THREE.Vector3();
      const worms = [...w.fleet.wormRecords()].map(r => ({
        id: r.id, size: r.size, x: r.position.x, z: r.position.z, state: r.state, phase: r.phase, tx: r.target.x, tz: r.target.z,
        hazard: r.hazard.group.visible, mouth: r.hazard.mouthRoot.visible, body: r.body.group.visible, radius: r.body.radius, rider: r.riderId,
      }));
      const ridden = w.fleet.focusWorm();
      ridden.body.riderPoint(seat, w.wormRide.seat);
      return {
        x: p.x, y: p.y, z: p.z, team: w.mp.team, id: w.mp.socket.id, health: w.state.playerHealth, death: w.state.wormPhase,
        riding: w.wormRide.active, rideWorm: w.wormRide.wormId, canMount: w.wormRide.canMount, left: w.wormRide.left, seated: w.wormRide.seated,
        offSeat: Math.hypot(p.x - seat.x, p.y - seat.y, p.z - seat.z), hud: w.ui.hudStatus.textContent, focus: ridden.id,
        mirror: { x: w.worm.position.x, z: w.worm.position.z }, thumper: w.thumper.active ? { x: w.thumper.group.position.x, z: w.thumper.group.position.z } : null,
        worms, sync: window.__sync,
      };
    });
    const aim = (page, target, pitch = -0.18) => page.evaluate(([t, pitch]) => {
      const w = window.__w, p = w.player.position;
      w.camera.rotation.set(pitch, Math.atan2(p.x - t.x, p.z - t.z), 0, 'YXZ');
      return Math.hypot(p.x - t.x, p.z - t.z);
    }, [target, pitch]);
    async function walk(page, target, done, { run = false, timeout = 60000 } = {}) {
      await page.keyboard.down('KeyW');
      if (run) await page.keyboard.down('ShiftLeft');
      try {
        for (const end = Date.now() + timeout; ;) {
          const destination = typeof target === 'function' ? await target() : target;
          const distance = await aim(page, destination);
          if (await done(distance)) return;
          assert.ok(Date.now() < end, `walk timed out ${distance.toFixed(0)} units short`);
          await page.waitForTimeout(100);
        }
      } finally {
        await page.keyboard.up('KeyW');
        if (run) await page.keyboard.up('ShiftLeft');
      }
    }
    const shot = async (page, name) => {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, name) });
    };
    const until = async (page, what, test, timeout = 40000) => {
      for (const end = Date.now() + timeout; ;) {
        const s = await read(page);
        if (test(s)) return s;
        assert.ok(Date.now() < end, `${what}: ${JSON.stringify({ ...s, sync: undefined })}`);
        await page.waitForTimeout(100);
      }
    };

    // Someone else takes the first base, so the page's player starts in another worm's range.
    first = io(base, { transports: ['websocket'], reconnection: false });
    await new Promise(resolve => first.once('welcome', resolve));
    const page = await open({ viewport: { width: 1440, height: 900 } });

    // One worm on the page for each one on the server, with the same ids and sizes.
    let s = await read(page);
    assert.equal(s.sync.length, WORMS);
    assert.deepEqual(s.worms.map(w => w.id), s.sync.map(w => w.id), 'one page worm per server worm');
    assert.deepEqual(s.worms.map(w => w.size), s.sync.map(w => w.size), 'sizes match the server');
    assert.ok(new Set(s.worms.map(w => w.size)).size > 1, 'worms differ in size');
    for (const w of s.worms) assert.ok(Math.abs(w.radius - Tuning.wormBodyRadius * w.size) < 0.001, 'each body is as thick as its size');
    assert.ok(s.worms.every(w => !w.body && !w.hazard), 'nothing is drawn while every worm is down');

    // A reload in the middle of a warning must not play a spurious one-shot.
    // Live changes after the snapshot still get their normal sounds.
    const cues = await page.evaluate(async () => {
      const { sfx, player } = await import('/client/main.js');
      const { applyNetworkWorms, restoreWorms } = window.__w.fleet;
      const [first, ...others] = window.__sync;
      const heard = [];
      const warning = sfx.wormWarning.play, breach = sfx.wormBreach.play;
      sfx.wormWarning.play = () => heard.push('warning');
      sfx.wormBreach.play = () => heard.push('breach');
      try {
        const list = phase => [{ ...first, phase, target: player.position }, ...others];
        restoreWorms({ worms: list('warning') });
        applyNetworkWorms(list('warning'));
        applyNetworkWorms(list('breach'));
        applyNetworkWorms(list('warning'));
        restoreWorms({ worms: list('breach') });
        return heard;
      } finally {
        restoreWorms({ worms: window.__sync });
        sfx.wormWarning.play = warning;
        sfx.wormBreach.play = breach;
      }
    });
    assert.deepEqual(cues, ['breach','warning']);

    // Walk out to the nearest spice, which lies in this base's range, and plant a thumper.
    const node = await page.evaluate(() => { const w = window.__w, n = w.spiceObjective.nodes[w.mp.team === 'harkonnen' ? 1 : 0]; return { x: n.x, z: n.z }; });
    const rangeOf = (list, p) => list.find(w => p.x >= w.range.minX && p.x < w.range.maxX && p.z >= w.range.minZ && p.z < w.range.maxZ)?.id;
    const owner = rangeOf(s.sync, node);
    assert.ok(owner > 0, `the player's range belongs to a worm other than the first (team ${s.team}, range ${owner})`);
    await walk(page, node, d => d < 5);
    await page.waitForTimeout(400);
    await page.evaluate(async id => {
      const { sfx } = await import('/client/main.js');
      const { wormHissMix } = await import('/client/audio/worm-sound.js');
      const hiss = sfx.wormHiss.update;
      const result = window.approach = { frames: 0, surfaced: 0, audible: 0 };
      sfx.wormHiss.update = mix => {
        const w = [...window.__w.fleet.wormRecords()].find(w => w.id === id);
        if (w?.phase === 'idle' && ['inbound', 'hunting'].includes(w.state)) {
          result.frames++;
          if (w.body.group.visible) result.surfaced++;
          if (mix.strength > 0 && wormHissMix(mix.dx, mix.dz, mix.rightX, mix.rightZ).closeness > 0) result.audible++;
        }
        hiss(mix);
      };
    }, owner);
    const plantedAt = Date.now();
    await page.keyboard.press('KeyQ');
    s = await until(page, 'thumper planted', s => s.thumper, 5000);
    const thumper = s.thumper;
    await page.waitForFunction(id => {
      const r = [...window.__w.fleet.wormRecords()].find(w => w.id === id);
      return r.state === 'inbound' && r.wake?.strength > .3 && !r.body.group.visible;
    }, owner, { timeout: 10000 });
    // Step back out of the strike circle, toward the base.
    const spawnSide = await page.evaluate(([t]) => {
      const w = window.__w, b = GameWorld.CONFIG.bases[w.mp.team], d = Math.hypot(b.x - t.x, b.z - t.z);
      return { x: t.x + (b.x - t.x) * 60 / d, z: t.z + (b.z - t.z) * 60 / d };
    }, [thumper]);
    await walk(page, spawnSide, d => d < 3);

    // Only that range's worm answers: its warning ring and then its mouth, at the thumper.
    s = await until(page, 'the range worm warns', s => s.sync[owner].phase === 'warning');
    const elapsed = (Date.now() - plantedAt) / 1000;
    await page.waitForTimeout(400);
    s = await read(page);
    const approach = await page.evaluate(() => window.approach);
    console.log('Seconds from planting to warning', elapsed, approach);
    assert.ok(elapsed >= 7, 'give the player time to react to a new thumper');
    assert.equal(approach.surfaced, 0);
    assert.ok(approach.frames > 10 && approach.audible > 10);
    const mineW = s.worms[owner];
    assert.ok(mineW.hazard, 'warning ring on the worm that came');
    assert.ok(Math.hypot(mineW.tx - thumper.x, mineW.tz - thumper.z) < 45, 'it comes up at the thumper');
    assert.equal(s.focus, owner, 'the HUD and camera follow the worm that threatens this player');
    for (const w of s.worms) if (w.id !== owner) assert.ok(!w.hazard && !w.body && w.state === 'off_map', `worm ${w.id} stays down`);
    s = await until(page, 'the range worm breaches', s => s.sync[owner].phase === 'breach' && s.worms[owner].mouth);
    await page.waitForTimeout(1300);
    await aim(page, thumper, -0.05);
    await page.waitForTimeout(250);
    await shot(page, 'breach-worm-' + owner + '.png');
    s = await read(page);
    for (const w of s.worms) if (w.id !== owner) assert.ok(!w.hazard && !w.mouth, `no breach drawn on worm ${w.id}`);
    assert.ok(s.health > 0 && s.death === 'idle', 'the player is clear of the strike');

    // It leaves slowly. Run it down and climb on.
    await until(page, 'the worm leaves', s => s.sync[owner].state === 'retreat' && s.sync[owner].phase === 'idle');
    await walk(page, async () => { const w = (await read(page)).worms[owner]; return { x: w.x, z: w.z }; }, async () => {
      const now = await read(page);
      if (now.riding) return true;
      if (now.canMount) await page.keyboard.press('KeyE');
      return false;
    }, { run: true, timeout: 25000 });
    s = await until(page, 'seated on the worm', s => s.riding && s.seated > 1.5 && s.worms[owner].body);
    // A worm will not cross rock and throws its rider there, so look along a heading with open sand ahead.
    await page.evaluate(() => {
      const w = window.__w, from = w.worm.position;
      const open = yaw => { for (let d = 20; d <= 500; d += 20) {
        const x = from.x - Math.sin(yaw) * d, z = from.z - Math.cos(yaw) * d;
        if (GameWorld.isBedrock(w.terrain, x, z) || w.ROCK_PATCHES.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + 60)) return false;
      } return true; };
      const now = Math.atan2(-w.worm.velocity.x, -w.worm.velocity.z);
      const turns = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.2, -2.2, Math.PI];
      const yaw = now + (turns.find(t => open(now + t)) ?? 0);
      w.camera.rotation.set(-0.1, yaw, 0);
    });
    assert.equal(s.rideWorm, owner, 'riding the worm of this range, not the first worm');
    assert.equal(s.worms[owner].rider, s.id);
    assert.equal(s.sync[owner].riderId, s.id, 'the server agrees who rides it');
    assert.ok(s.offSeat < 3, `the player stands on that worm's back (${s.offSeat.toFixed(1)} units off)`);
    assert.ok(s.left > 1 && s.left <= Tuning.wormEnergyMax && Math.abs(s.left - s.sync[owner].rideLeft) < 3, 'the ride shows that worm\'s energy');
    assert.match(s.hud, /\d+s/, 'the ride readout shows seconds of energy: ' + s.hud);
    // The page's worm follows the server's, and the single-worm values follow the one being ridden.
    const from = { x: s.worms[owner].x, z: s.worms[owner].z };
    await page.waitForTimeout(1500);
    s = await read(page);
    const w = s.worms[owner], sv = s.sync[owner];
    assert.ok(Math.hypot(w.x - sv.position.x, w.z - sv.position.z) < 0.01, 'position tracks wormsSync');
    assert.ok(Math.hypot(w.x - from.x, w.z - from.z) > 30, 'and it is moving');
    assert.ok(Math.hypot(s.mirror.x - w.x, s.mirror.z - w.z) < 0.01, 'steering, HUD and camera read the ridden worm');
    assert.ok(s.riding && s.offSeat < 3, `still carried on it (riding ${s.riding}, ${Number(s.offSeat).toFixed(1)} units off the seat, note "${await page.evaluate(() => window.__w.wormRide.note)}")`);
    await shot(page, 'riding-worm-' + owner + '.png');

    // Someone else's page puts this rider on the same worm, with reins, and no one on the others.
    const watcher = await open({ viewport: { width: 1280, height: 720 } });
    const riderId = s.id;
    await watcher.waitForFunction(([id, owner]) => {
      const r = [...window.__w.fleet.wormRecords()].find(r => r.id === owner);
      return r && r.riderId === id && r.body.group.visible && r.reins?.ropes[0].visible;
    }, [riderId, owner], { timeout: 15000 });
    await watcher.waitForTimeout(1200);
    const remote = await watcher.evaluate(([id, owner]) => {
      const w = window.__w, records = [...w.fleet.wormRecords()], r = records.find(r => r.id === owner), seat = new w.THREE.Vector3();
      r.body.riderPoint(seat, r.rideSeat);
      const mesh = w.remotePlayers.get(id).mesh;
      return { off: mesh.position.distanceTo(seat), reins: r.reins.ropes.every(rope => rope.visible), pose: mesh.userData.ridePose,
        others: records.filter(o => o.id !== owner && (o.riderId || o.reins?.ropes[0].visible)).length, selfRiding: w.wormRide.active };
    }, [riderId, owner]);
    assert.ok(remote.off < 4, `another page stands the rider on that worm (${remote.off.toFixed(1)} units off)`);
    assert.ok(remote.reins && remote.pose > 0.9, 'with the riding pose and reins');
    assert.equal(remote.others, 0, 'and nobody on the other worms');
    assert.equal(remote.selfRiding, false);
    await watcher.context().close();

    // Two worms colliding is felt by whoever rides one of them, and by nobody else.
    const jolt = await page.evaluate(owner => {
      const w = window.__w;
      w.state.wormShake = 0;
      w.fleet.applyNetworkWormJolt({ wormIds: [owner === 1 ? 2 : 1, 0], kind: 'headon' });
      const missed = [w.state.wormShake, w.wormRide.note];
      w.fleet.applyNetworkWormJolt({ wormIds: [0, owner], kind: 'glance' });
      return { missed, shake: w.state.wormShake, note: w.wormRide.note };
    }, owner);
    assert.equal(jolt.missed[0], 0, 'a collision between other worms is not felt');
    assert.ok(jolt.shake > 0 && /knocked off its line/.test(jolt.note), 'a glancing hit shakes the rider and says so');
    await page.waitForTimeout(150);
    assert.match((await read(page)).hud, /knocked off its line/, 'the ride readout reports it');
    await page.keyboard.press('KeyE');
    await until(page, 'E gets off', s => !s.riding, 8000);
    await page.context().close();

    // Frame time with none, one and four worms on screen. The page stops listening to the server's
    // list and is fed positions by hand, so all four can be put in front of the camera at once.
    async function frames(options, tap, label) {
      const view = await open(options, tap);
      const setShown = shown => view.evaluate(shown => {
        const w = window.__w, p = w.player.position;
        // Face whichever way gives the clearest view of four lanes of sand in front of the player.
        const lanes = [0, 1, 2, 3].map(i => 200 + (i * 120)), eye = p.y + 12;
        const seen = (dx, dz) => lanes.filter(depth => {
          const ground = w.sampleGroundHeight(p.x + (dx * depth), p.z + (dz * depth)) + 20; // a worm's back
          for (let d = 20; d < depth; d += 20) {
            if (w.sampleGroundHeight(p.x + (dx * d), p.z + (dz * d)) > eye + ((ground - eye) * d / depth)) return false;
          }
          return true;
        }).length;
        let ahead = { x: 1, z: 0 }, most = -1;
        for (let k = 0; k < 24; k += 1) {
          const dx = Math.cos(k * Math.PI / 12), dz = Math.sin(k * Math.PI / 12), count = seen(dx, dz);
          if (count > most) { most = count; ahead = { x: dx, z: dz }; }
        }
        const across = { x: -ahead.z, z: ahead.x };
        w.mp.socket.off('wormsSync');
        w.mp.socket.off('wormSync');
        clearInterval(window.__drive);
        // Four lanes crossing the view side by side, one behind the other.
        const template = window.__sync, speed = 55, span = 700, began = performance.now();
        const tick = () => {
          const t = (performance.now() - began) / 1000;
          w.fleet.applyNetworkWorms(template.map((d, i) => {
            const depth = lanes[i], side = (((t * speed) + (i * 170)) % span) - (span / 2), up = i < shown;
            return { ...d, state: up ? 'retreat' : 'off_map', phase: 'idle', timer: 0, riderId: null, rideSeat: 0, rideLeft: 0, targetHotspot: null,
              position: { x: p.x + (ahead.x * depth) + (across.x * side), z: p.z + (ahead.z * depth) + (across.z * side) },
              velocity: { x: across.x * speed, z: across.z * speed } };
          }));
          w.camera.rotation.set(-0.12, Math.atan2(-ahead.x, -ahead.z), 0, 'YXZ');
        };
        tick();
        window.__drive = setInterval(tick, 100);
      }, shown);
      const measure = () => view.evaluate(() => new Promise(resolve => {
        const times = []; let last = performance.now();
        const step = now => { times.push(now - last); last = now; if (times.length < 400) requestAnimationFrame(step); else {
          const kept = times.slice(20).sort((a, b) => a - b);
          resolve({ ms: kept.reduce((a, b) => a + b, 0) / kept.length, p95: kept[Math.floor(kept.length * 0.95)],
            drawn: [...window.__w.fleet.wormRecords()].filter(r => r.body.group.visible).length });
        } };
        requestAnimationFrame(step);
      }));
      const result = {};
      for (const shown of [0, 1, WORMS, 0, 1, WORMS]) { // twice over, to see how much the numbers wander
        await setShown(shown);
        await view.waitForTimeout(2500);
        const m = await measure();
        assert.equal(m.drawn, shown, `${shown} worms drawn`);
        (result[shown] ||= []).push(Number(m.ms.toFixed(2)));
        if (shown === WORMS && result[shown].length === 1) await shot(view, `several-worms-${label}.png`);
      }
      await view.context().close();
      return result;
    }
    const frameMs = {
      desktop: await frames({ viewport: { width: 1440, height: 900 } }, false, 'desktop'),
      mobile: await frames({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, true, 'mobile'),
    };

    assert.deepEqual(errors, [], 'no browser errors');
    assert.deepEqual(badResponses, [], 'all requested assets load');
    console.log(JSON.stringify({ worms: WORMS, rode: owner, frameMs, note: 'frameMs: average ms per frame with that many worms on screen, two passes each', errors, badResponses }, null, 2));
  } finally { first?.disconnect(); await browser?.close(); child?.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
