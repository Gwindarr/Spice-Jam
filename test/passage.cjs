// Real multiplayer controls and a second socket watching the trip. No test
// teleport or dev routes. Keep this separate from the direct Caladan starts.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const World = require('../shared/world');
const ship = World.HEIGHLINER;

async function openServer() {
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: '0', MAP_SEED: '11259375' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    child.once('exit', code => reject(Error('Server exited ' + code)));
    child.stdout.on('data', d => {
      const port = String(d).match(/listening on :(\d+)/);
      if (port) resolve({ child, url: 'http://127.0.0.1:' + port[1] });
    });
  });
}

async function checkPassage(page, url) {
  const errors = [];
  page.on('pageerror', e => { if (!errors.includes(e.message)) { errors.push(e.message); console.error(e.stack); } });
  const until = (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout });
  async function enter() {
    await page.locator('#overlayCta').click();
    await until(async () => !!(await import('/client/state.js')).mp.socket);
    await page.evaluate(async () => {
      const { mp, state } = await import('/client/state.js');
      const { flight, player, camera, controls } = await import('/client/main.js');
      window.trip = { flight, player, camera, controls, mp, state, corrections: [] };
      mp.socket.on('positionCorrection', pos => trip.corrections.push({ from: player.position.toArray(), to: pos, mode: flight.mode }));
    });
    await until(() => trip.controls.isLocked && trip.mp.team && trip.mp.connected && !trip.mp.loadingPlanet);
    return page.evaluate(() => {
      const { mp, flight } = trip;
      const pad = flight.crafts.find(c => c.id === mp.team + '-lighter').pad;
      return { id: mp.socket.id, team: mp.team, pad };
    });
  }
  await page.goto(url, { timeout: 90000 });
  const first = await enter();
  const { team, pad } = first;
  let id = first.id;
  const peer = io(url, { transports: ['websocket'], reconnection: false });
  let seen;
  peer.on('playerMoved', p => { if (p.id === id) seen = p; });
  const tap = key => page.keyboard.press(key, { delay: 115 });
  const look = (pitch, yaw) => page.evaluate(([x,y]) => trip.camera.rotation.set(x, y, 0, 'YXZ'), [pitch,yaw]);
  const walk = async (x, z, within = 4) => {
    await page.keyboard.down('KeyW');
    try {
      await until(([x,z,d]) => {
        const p = trip.player.position;
        trip.camera.rotation.set(-.13, Math.atan2(p.x - x, p.z - z), 0, 'YXZ');
        return Math.hypot(p.x - x, p.z - z) < d;
      }, [x,z,within]);
    } finally { await page.keyboard.up('KeyW'); }
    await page.waitForTimeout(420);
  };
  const choose = async planet => {
    await until(() => /CHOOSE A DESTINATION/.test(document.querySelector('#foldMenu').textContent));
    await tap('KeyE');
    const button = page.locator('#foldMenu [data-route]').filter({ hasText: planet });
    await button.waitFor({ timeout: 5000 });
    const key = await button.locator('b').textContent();
    if (planet === 'CALADAN') assert.equal(key, '5');
    await tap('Digit' + key);
    await until(planet => document.querySelector('#foldspaceBanner').textContent.includes('FOLDSPACE COMPLETE · ' + planet), planet, 30000);
    await page.waitForTimeout(680);
    assert.equal(await page.evaluate(() => trip.mp.socket.id), id);
    assert.equal(await page.evaluate(() => trip.mp.team), team);
    assert.ok(seen && World.onCaladan(seen.x, seen.z) === (planet === 'CALADAN'), JSON.stringify(seen));
  };
  try {
    assert.equal(team, 'fremen', 'start with a free Fremen Lighter');
    const rejected = await page.evaluate(() => trip.mp.socket.timeout(3000).emitWithAck('guildPassage', { to:'caladan' }));
    assert.equal(rejected, null);
    await walk(pad.x, pad.z, 12);
    await tap('KeyE');
    await until(() => trip.flight.isLighter, null, 5000);
    console.log('Distant request refused. Walked to the Lighter and boarded online.');
    await look(0, Math.PI);
    await page.keyboard.down('Space');
    await until(y => trip.player.position.y >= y, ship.deckY, 120000);
    await page.keyboard.up('Space');
    await page.keyboard.down('KeyW');
    await until(z => trip.player.position.z >= z, ship.z + ship.bay.z - 29);
    await page.keyboard.up('KeyW');
    await until(() => trip.flight.speed < 1);
    await look(0, -Math.PI / 2);
    await until(() => Math.sin(trip.flight.pilot.yaw) > .99995);
    await page.keyboard.down('KeyW');
    await until(() => /CHOOSE A DESTINATION/.test(document.querySelector('#foldMenu').textContent));
    await page.keyboard.up('KeyW');
    await until(() => trip.flight.speed < 1);
    console.log('Reached the Heighliner hold online.');
    await choose('CALADAN');
    assert.equal(seen.vehicle, 'lighter');
    assert.ok(seen.y > 1400);
    await choose('ARRAKIS');
    assert.ok(World.isOnHeighlinerDeck(seen.x, seen.y, seen.z));
    assert.equal(seen.vehicleMode, 'landed');
    console.log('The same Lighter folded to Caladan and returned to the deck.');
    await tap('KeyE');
    await until(() => !trip.flight.piloting, null, 5000);
    const nav = ship.navigatorPos;
    await page.waitForTimeout(550);
    assert.deepEqual(await page.evaluate(() => trip.corrections), []);
    await page.keyboard.down('ShiftLeft');
    await walk(nav.x, nav.z, 18);
    await page.keyboard.up('ShiftLeft');
    console.log('Walked up to the Navigator.');
    const inventory = () => page.evaluate(() => {
      const { playerHealth, spiceCarry, rifleAmmo, rockets, equippedWeapon } = trip.state;
      return { playerHealth, spiceCarry, rifleAmmo, rockets, equippedWeapon };
    });
    const before = await inventory();
    await choose('CALADAN');
    assert.deepEqual(await inventory(), before);
    assert.equal(seen.vehicle, null);
    assert.equal(seen.y, 56);
    const harbour = await page.evaluate(async () => {
      const { caladan } = await import('/client/world/planets.js');
      const { x, z } = trip.player.position;
      const pads = trip.flight.crafts.filter(c => c.id.startsWith('caladan-'));
      return { x,z, models:pads.filter(c => c.model.group.visible).map(c => c.modelType).sort(), boats:caladan.world.transport.boats.length };
    });
    assert.deepEqual(harbour.models, ['dragonfly-solo','lighter','raptor']);
    assert.equal(harbour.boats, 2);
    console.log('Navigator choice 5 reached Caladan on foot with the same socket, team, health and equipment.');
    await tap('Space');
    await until(() => {
      const [a, b] = trip.player.userData.legRig.legs;
      return !trip.player.userData.grounded && trip.player.position.y > 57 && Math.abs(a.knee.z - b.knee.z) > 1;
    }, null, 2500);
    await until(() => trip.player.userData.grounded && trip.player.userData.landFlex > .04, null, 2500);
    const boot = await page.evaluate(() => trip.player.userData.legRig.legs[0].ankle.z);
    await page.keyboard.down('KeyW');
    await until(z => Math.abs(trip.player.userData.legRig.legs[0].ankle.z - z) > .35, boot, 2500);
    await page.keyboard.up('KeyW');
    console.log('The shared character jumped, bent the knees on landing and stepped forward.');
    await walk(harbour.x-21, harbour.z-22, 12);
    await tap('KeyE');
    await until(() => trip.flight.pilot?.id === 'caladan-harbour', null, 5000);
    await page.waitForTimeout(650);
    assert.equal(seen.vehicle, 'raptor');
    await page.keyboard.down('Space');
    await until(() => trip.player.position.y >= 64, null, 5000);
    await page.keyboard.up('Space');
    await page.waitForTimeout(400);
    assert.ok(seen.y > 60 && seen.vehicleMode !== 'landed');
    await page.keyboard.down('KeyC');
    await until(() => trip.flight.mode === 'landed', null, 10000);
    await page.keyboard.up('KeyC');
    console.log('Flew the harbour Raptor and landed back on the quay.');
    await tap('KeyE');
    await until(() => !trip.flight.piloting, null, 5000);
    await walk(harbour.x, harbour.z, 6);
    await walk(harbour.x+36, harbour.z+9, 3);
    await walk(harbour.x+56, harbour.z+2, 1.8);
    await tap('KeyE');
    await until(() => trip.player.userData.sailing, null, 5000);
    await page.keyboard.down('KeyW');
    await until(x => trip.player.position.x > x, harbour.x+92, 5000);
    await page.keyboard.up('KeyW');
    assert.equal(seen.boatId, 'quay');
    await tap('KeyE');
    await until(() => !!trip.player.userData.swimming, null, 5000);
    await page.waitForTimeout(400);
    assert.equal(seen.boatId, null);
    assert.equal(seen.swimming, true);
    await look(1.1, Math.PI/2);
    await page.waitForTimeout(440);
    assert.ok(await page.evaluate(() => trip.camera.position.y > 0 && !trip.player.userData.grounded));
    assert.deepEqual(await inventory(), before);
    console.log('Shared boat launched and disembarked into open water.');
    async function swimBack(yaw) {
      const stroke = await page.evaluate(() => trip.player.userData.stroke);
      await look(-.13, yaw);
      await page.keyboard.down('KeyW');
      await page.keyboard.down('Space');
      await until(() => !!trip.player.userData.shore, null, 25000);
      await page.keyboard.up('KeyW');
      await page.keyboard.up('Space');
      assert.ok(await page.evaluate(start => trip.player.userData.stroke > start + 1, stroke));
      await until(() => trip.player.userData.grounded && trip.player.position.y >= 55, null, 12000);
      assert.deepEqual(await inventory(), before);
    }
    await swimBack(Math.PI/2);
    console.log('Swam back and climbed onto the quay at full health.');
    await walk(harbour.x+36, harbour.z+9, 3);
    await walk(harbour.x, harbour.z, 6);

    // Jump from the quay with no spawn protection, then climb back up its south face.
    // Aim east of the narrow channel so the jump clears the quay without
    // reaching the dry rock on the opposite shore.
    await walk(harbour.x+32, harbour.z+25, 2);
    assert.ok(await page.evaluate(() => trip.state.spawnProtectionTimer <= 0));
    await look(-.13, Math.PI);
    await page.keyboard.down('KeyW');
    await tap('Space');
    await until(() => trip.player.position.y > 58, null, 1500);
    await until(z => trip.player.position.z > z, harbour.z + 43, 3000);
    await page.keyboard.up('KeyW');
    await until(() => trip.player.userData.swimming, null, 5000);
    await page.waitForTimeout(500);
    assert.equal(seen.swimming, true);
    assert.equal((await inventory()).playerHealth, before.playerHealth);
    await swimBack(0);
    console.log('Jumped off the quay without fall damage and climbed back up the south side.');
    await walk(harbour.x, harbour.z, 6);
    await choose('ARRAKIS');
    assert.ok(World.isOnHeighlinerDeck(seen.x, seen.y, seen.z));
    assert.equal(seen.vehicle, null);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => trip.corrections), [], 'No corrections during the full round trip');
    console.log('Observer saw the player return to the Navigator. Zero position corrections.');
    // A real reload has to rebuild the correct world before accepting input.
    // A resumed traveller must never fall all the way down from the ship.
    for (const next of ['CALADAN', 'ARRAKIS']) {
      const at = await page.evaluate(() => trip.player.position.toArray());
      await page.reload({ timeout: 90000 });
      const resumed = await enter();
      assert.equal(resumed.team, team);
      id = resumed.id;
      seen = null;
      await page.waitForTimeout(800);
      const here = await page.evaluate(() => trip.player.position.toArray());
      assert.ok(Math.hypot(...here.map((x,i) => x - at[i])) < 1, JSON.stringify({ at, here }));
      assert.deepEqual(await inventory(), before);
      await choose(next);
      assert.deepEqual(await page.evaluate(() => trip.corrections), []);
    }
    assert.deepEqual(errors, []);
    console.log('Reloaded on the deck and at the harbour. Both Guild routes remained usable.');
  } catch (error) {
    console.error('Last pose', await page.evaluate(() => window.trip && ({
      p:trip.player.position.toArray(), mode:trip.flight.mode, heading:trip.flight.pilot?.yaw, yaw:trip.camera.rotation.y,
      menu:document.querySelector('#foldMenu').textContent, banner:document.querySelector('#foldspaceBanner').textContent,
      corrections:trip.corrections.length, last:trip.corrections.at(-1),
      connected:trip.mp.connected, hp:trip.state.playerHealth,
    })), 'Peer', seen && [seen.x,seen.y,seen.z,seen.vehicle]);
    throw error;
  } finally { peer.disconnect(); }
}

(async () => {
  const { child, url } = process.env.GAME_URL ? { url:process.env.GAME_URL } : await openServer();
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined),
      args: process.platform === 'darwin' ? ['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'] : [],
    });
    const page = await browser.newPage({ viewport:{ width:1024, height:610 } });
    await checkPassage(page,url);
  } finally { await browser?.close(); child?.kill(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
