// Browser acceptance for a release. Combat runs only inside an isolated solo tab.
// The multiplayer connection reads a welcome snapshot and disconnects.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');

process.chdir(path.resolve(__dirname, '..'));
const site = new URL(process.env.GAME_URL || 'https://api.bananatriangles.com');
const local = ['localhost','127.0.0.1'].includes(site.hostname);
if (!local && site.origin !== 'https://api.bananatriangles.com') throw Error('Run only against API or a local staging server.');
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const expected = local && process.env.DEV_PREVIEW ? 'development' : git('rev-parse','HEAD');

(async () => {
  const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
  const args = process.platform === 'darwin' ? ['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'] : [];
  const browser = await chromium.launch({ executablePath, args });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    const seed = await page.request.get(new URL('/seed.js',site).href);
    assert.equal(seed.headers()['x-spice-revision'], expected, 'Running API process must be the candidate revision');
    for (const file of ['index.html','client/main.js','client/input.js','client/styles.css','client/operation.js','client/ambush.js',
      'client/admin.js','client/config.js','client/squad.js','client/raider.js','client/npcs.js',
      'client/audio.js','client/footsteps.js','client/worm-sound.js','client/flight-motion.js',
      'client/caladan-convoy.js','client/caladan-convoy-run.js',
      'client/thopter-ordnance.js','client/terrain.js','client/strongholds.js',
      'client/hud.js','client/state.js','client/movement.js','client/spawn.js',
      'tuning.js','client/knife.js','client/targets.js','client/multiplayer.js',
      'client/thopter-kit.js','client/atomic-fx.js','client/craft-fx.js','client/atlas.js',
      'client/caladan.js','assets/sandcomb.js','harvester.js','world.js']) {
      const response = await page.request.get(new URL(file === 'index.html' ? '/' : '/' + file,site).href);
      assert.ok(response.ok() && (await response.body()).equals(readFileSync(file)), file + ' differs from candidate');
    }
    console.log(site.origin, expected, 'server and public files match');
    await page.goto(new URL('/?solo&mission&team=fremen',site).href, {waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('#overlay[data-mode=fremen] #overlayCta').click();
    await page.waitForFunction(() => document.pointerLockElement);
    const result = await page.evaluate(async () => {
      const app = window.app = await import('/client/main.js');
      const {state} = await import('/client/state.js');
      const {tryPrimaryAttack,updateKnifeCombat} = await import('/client/knife.js');
      const {flight, player, camera, sfx, scene, atomicFX, operation} = app;
      const craft = flight.crafts.find(c => c.id === operation.homePad.id);
      player.position.copy(craft.model.group.position);
      player.position.y -= craft.skidOffset;
      player.position.z += 8;
      camera.rotation.set(0,0,0,'YXZ');
      let impacts = 0;
      const original = sfx.armorHit.play;
      sfx.armorHit.play = () => impacts++;
      const initial = craft.health;
      for (let i = 0; i < 10; i++) {
        tryPrimaryAttack();
        updateKnifeCombat(1);
      }
      sfx.armorHit.play = original;
      const remaining = craft.health;
      flight.strike(craft,'missile',500);
      app.craftFX.update(.03,flight.combatants);
      const point = player.position.clone();
      point.x += 250;
      atomicFX.burst([{...point,scale:1}], player.position);
      atomicFX.update(.12);
      return {initial,remaining,impacts,shrapnel:scene.getObjectByName('Craft sparks and shrapnel').count,
        wave:scene.getObjectByName('Holtzman wave').count, size:GameWorld.CONFIG.worldSize,
        phase:operation.phase, weapon:state.equippedWeapon};
    });
    console.log('Isolated combat check',result);
    assert.equal(result.size,12000);
    assert.equal(result.impacts,10);
    assert.equal(result.initial,result.remaining);
    assert.ok(result.shrapnel > 0 && result.wave > 0);
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => !app.controls.isLocked);
    assert.equal(await page.locator('#pauseControls, #resumeHint, #overlay:visible, #raceHud:visible, #objectiveMarker:visible, #reticle:visible, #playerHud:visible').count(),0);
    await page.locator('#adminToggle').click();
    await page.getByRole('button',{name:/Harkonnen · belt/i}).click();
    assert.equal(await page.evaluate(() => app.offlineTeam),'harkonnen');
    assert.equal(new URL(page.url()).searchParams.get('team'),'harkonnen');
    assert.equal(await page.locator('#adminPanel .always button.on').textContent(),'Harkonnen mission');
    await page.locator('#adminToggle').click();
    await page.mouse.click(640,360);
    await page.waitForFunction(() => app.controls.isLocked);
    await page.locator('#raceHud').waitFor({state:'visible'});
    await page.evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => !app.controls.isLocked);
    await page.locator('#adminToggle').click();
    await page.getByRole('button',{name:'Harkonnen mission', exact:true}).click();
    await page.waitForURL(new URL('/?solo&mission&team=harkonnen',site).href);
    await page.locator('#overlay[data-mode=harkonnen] #overlayCta').click();
    await page.waitForFunction(() => document.pointerLockElement);
    const raid = await page.evaluate(async () => {
      const {operation, player, flight} = await import('/client/main.js');
      const {x,y,z} = operation.targets[2];
      player.position.set(x, y, z + 26);
      operation.update(1 / 60);
      for (let i = 0; i < 150; i++) operation.update(1 / 30);
      const fighters = operation.ambush.fighters;
      return {phase:operation.phase, aircraft:flight.patrol.filter(c => !c.down).length,
        sand:fighters.filter(f => f.mode === 'sand' && !f.npc.root.visible).length,
        gliding:fighters.some(f => f.wing.active)};
    });
    assert.deepEqual(raid,{phase:'defend',aircraft:0,sand:2,gliding:true});
    const strikes = await page.evaluate(async () => {
      const {raiderHit} = await import('/client/raider.js');
      const {state} = await import('/client/state.js');
      Object.assign(state, {spawnProtectionTimer:0, wormPhase:'idle', shieldActive:true, shieldCharge:.03, playerHealth:100});
      const random = Math.random;
      try {
        return [.9, .1, .9, .1].map(roll => {
          Math.random = () => roll;
          raiderHit('knife', 25);
          return [state.playerHealth, state.shieldCharge, state.shieldActive];
        });
      } finally { Math.random = random; }
    });
    assert.deepEqual(strikes, [100,85,85,70].map(hp => [hp,.03,true]));
    console.log('Knife blocks and penetrations at 3% shield',strikes);
    const fleet = await page.evaluate(() => new Promise((resolve,reject) => {
      const socket = io({forceNew:true,transports:['websocket'],reconnection:false});
      const timer = setTimeout(() => { socket.disconnect(); reject(Error('No multiplayer snapshot')); },15000);
      socket.once('connect_error',e => { clearTimeout(timer); socket.disconnect(); reject(e); });
      socket.once('welcome',({snapshot}) => {
        clearTimeout(timer);
        socket.disconnect();
        resolve({ aircraft:snapshot.raptors.length, fields:snapshot.spiceNodes.length, harvester:!!snapshot.harvester });
      });
    }));
    assert.deepEqual(fleet,{aircraft:9,fields:44,harvester:true});
    assert.deepEqual(errors,[]);
    console.log('Both factions, team switch, clean pause, resume and multiplayer passed',fleet);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
