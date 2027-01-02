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
    for (const file of ['index.html','client/main.js','client/styles.css',
      'client/player/player-model.js','client/player/local-pose.js','client/player/swimming.js',
      'client/world/space/guild-passage.js','client/world/space/fold-menu.js',
      'shared/caladan/boats.js','shared/caladan/passage.js','shared/caladan/islands.js','shared/caladan/shore.js','shared/caladan/cove.js',
      'shared/caladan/harbour.js','shared/caladan/routes.js','shared/caladan/coast.js','shared/caladan/skiff.js',
      'client/world/caladan/boat-motion.js','client/world/caladan/harbour-transport.js','client/player/head.js','client/player/arms.js','client/player/legs.js',
      'client/player/limb-skin.js','client/player/figure-shape.js','client/player/movement.js','client/player/roll.js','client/player/sand-cloak.js','shared/sand-cloak.js','client/player/climbing.js',
      'client/player/cliff-motion.js','client/player/glider.js','client/player/glider-model.js','client/player/spawn.js',
      'client/player/death.js','client/player/camera.js','client/player/input.js','client/player/mobile-controls.js',
      'client/player/look-guard.js','client/core/viewport.js',
      'client/missions/operation.js','client/missions/ambush.js','client/missions/squad.js',
      'client/missions/raider.js','client/missions/npcs.js','shared/patrol.js',
      'client/missions/patrol-view.js','client/missions/race-hud.js','client/missions/spice.js',
      'client/missions/caladan-convoy.js','client/missions/caladan-convoy-run.js','client/missions/caladan-patrol.js',
      'client/vehicles/aircraft-sight.js','client/vehicles/aircraft.js','client/vehicles/flight-camera.js',
      'client/vehicles/flight-damage.js','client/vehicles/flight-impact.js','client/vehicles/flight-motion.js','client/vehicles/pilot-update.js',
      'client/vehicles/flight.js','client/vehicles/harvester.js','client/vehicles/raptor-weapons.js',
      'client/vehicles/thopter-guns.js','shared/thopter-hitboxes.js','shared/thopter-kit.js',
      'client/vehicles/thopter-ordnance.js','client/vehicles/thopter-outfitter.js','client/vehicles/vehicle-shield.js',
      'client/multiplayer/connection.js','client/multiplayer/remote-players.js',
      'client/multiplayer/identity.js','client/multiplayer/clock.js',
      'client/admin.js','client/config.js',
      'client/effects/fx.js','client/effects/sky.js','client/effects/desert-fx.js','client/effects/ridge-sand.js',
      'client/effects/atomic-fx.js','client/effects/craft-fx.js','client/effects/glow.js','client/effects/blood.js',
      'client/audio/bank.js','client/audio/launcher-cue.js','client/audio/footsteps.js','client/audio/worm-sound.js',
      'client/world/arrakis/terrain.js','client/world/arrakis/strongholds.js',
      'client/hud.js','client/state.js',
      'client/effects/lasgun.js','client/audio/lasgun-hum.js',
      'client/weapons/launcher.js','client/weapons/rocket-sight.js','client/weapons/rifle.js','client/weapons/projectiles.js',
      'client/weapons/controller.js','client/weapons/damage.js','client/weapons/targeting.js','client/weapons/training-dummies.js',
      'client/weapons/launcher-model.js','client/weapons/weapon-parts.js','client/weapons/rifle-targets.js','client/weapons/muzzle.js','client/player/animation.js','client/player/weapon-pose.js','client/weapons/knife-motion.js',
      'client/weapons/weapon-models.js','client/weapons/maula.js','client/weapons/trigger.js','client/weapons/lasgun.js',
      'assets/audio/custom/lance-fire.wav','assets/audio/custom/hammer-fire.wav','assets/audio/custom/rocket-impact.wav',
      'assets/audio/custom/knife-swing.wav','assets/audio/custom/rifle-fire.wav','assets/audio/custom/rocket-launch.wav',
      'assets/audio/custom/maula-rack.wav','assets/audio/custom/maula-ready.wav',
      'client/weapons/lasgun-death.js',
      'client/worms/worm.js','client/worms/worm-ride.js','client/worms/noise.js','client/worms/thumper.js',
      'client/worms/sand-wake.js','client/worms/sand-funnel.js','client/worms/worm-breach.js','client/worms/worm-fleet.js',
      'shared/player-name.js','shared/tuning.js','shared/worm-attraction.js','shared/worm-pursuit.js','shared/storm.js','shared/arrakeen.js','shared/city-kit.js','client/weapons/knife.js','client/weapons/targets.js',
      'client/base.css','client/world/arrakis/atlas.css','client/world/caladan/caladan.css',
      'shared/atlas.js','client/world/arrakis/atlas-view.js','client/world/arrakis/arrakeen-view.js',
      'client/world/planets.js','client/world/planet-view.js','client/world/collision.js','client/world/space/space.js','client/world/caladan/caladan-world.js',
      'client/world/caladan/caladan.js','assets/sandcomb.js','shared/harvester.js','shared/world.js']) {
      const response = await page.request.get(new URL(file === 'index.html' ? '/' : '/' + file,site).href);
      assert.ok(response.ok() && (await response.body()).equals(readFileSync(file)), file + ' differs from candidate');
    }
    console.log(site.origin, expected, 'server and public files match');
    await page.goto(new URL('/?solo&mission&team=fremen',site).href, {waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('#overlay[data-mode=fremen] #overlayCta').click();
    await page.waitForFunction(() => document.pointerLockElement);
    const climbStyle = () => page.evaluate(async () => (await import('/client/player/movement.js')).getClimbStyle());
    assert.equal(await climbStyle(), 'hands');
    for (const [width,height] of [[960,720],[1280,720]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(async () => {
        const { camera, renderer } = await import('/client/main.js');
        window.dispatchEvent(new Event('resize'));
        if (Math.abs(camera.aspect - innerWidth / innerHeight) > .001 ||
            renderer.domElement.width !== Math.floor(innerWidth * renderer.getPixelRatio()) ||
            renderer.domElement.height !== Math.floor(innerHeight * renderer.getPixelRatio())) {
          throw Error('Camera or drawing buffer missed viewport resize');
        }
      });
    }
    const result = await page.evaluate(async () => {
      const app = window.app = await import('/client/main.js');
      const {state} = await import('/client/state.js');
      const {tryPrimaryAttack} = (await import('/client/main.js')).weaponController;
      const {updateKnifeCombat} = await import('/client/weapons/knife.js');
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
    assert.equal(await climbStyle(), 'belt');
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
      const {raiderHit} = await import('/client/missions/raider.js');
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
    // Replay the same swing numbers that arrive in movement packets, including wraparound.
    const styles = await page.evaluate(async () => {
      const {createPlayer} = await import('/client/main.js');
      const {updateRemotePose} = await import('/client/player/animation.js');
      const {CONFIG} = await import('/client/config.js');
      const mesh = createPlayer();
      mesh.removeFromParent();
      const rp = {mesh, lastSwing:252, data:{equipped:'knife', rotY:0}};
      const arms = mesh.userData.armState, knife = arms.weapons.knife;
      const motion = {vx:0, vy:0, vz:0, windX:0, windZ:0, gust:0};
      const poses = [];
      for (const serial of [253,254,255,0,1]) {
        rp.data.swing = serial;
        for (let frame = 1; frame <= 24; frame++) {
          updateRemotePose(rp, CONFIG.knifeCooldown / 24, motion);
          if (knife.position.distanceTo(arms.arms.right.hand.position) > .001) throw Error('Knife lost its grip');
          if (frame === 8) {
            if (!arms.trail?.mesh.visible) throw Error('No blade trail');
            const tip = knife.position.clone().set(.17,1.18,0).applyQuaternion(knife.quaternion).add(knife.position);
            poses.push(tip.toArray().map(n => Math.round(n * 10)).join(','));
          }
        }
        if (arms.trail.mesh.visible) throw Error('Blade trail persisted in idle pose');
      }
      // A changing stride counter alone does not prove that either leg moves.
      motion.vz = 10;
      const [left, right] = mesh.userData.legRig.legs;
      const steps = [];
      for (let frame = 0; frame < 60; frame++) {
        updateRemotePose(rp, 1 / 60, motion);
        steps.push(left.ankle.z - right.ankle.z);
      }
      if (Math.min(...steps) > -.35 || Math.max(...steps) < .35) throw Error('Remote boots did not alternate');
      return poses;
    });
    assert.equal(new Set(styles.slice(0,4)).size, 4);
    assert.equal(styles[4], styles[0]);
    console.log('Remote stride, four knife strokes, grip, trails and counter wrap passed');
    const fleet = await page.evaluate(() => new Promise((resolve,reject) => {
      const socket = io({forceNew:true,transports:['websocket'],reconnection:false});
      const timer = setTimeout(() => { socket.disconnect(); reject(Error('No multiplayer snapshot')); },15000);
      socket.once('connect_error',e => { clearTimeout(timer); socket.disconnect(); reject(e); });
      socket.once('welcome',({snapshot}) => {
        clearTimeout(timer);
        socket.disconnect();
        resolve({ aircraft:snapshot.raptors.length, boats:snapshot.boats.length,
          harbour:snapshot.raptors.filter(c=>c.id.startsWith('caladan-')).map(c=>c.model).sort(), fields:snapshot.spiceNodes.length, harvester:!!snapshot.harvester });
      });
    }));
    assert.deepEqual(fleet,{aircraft:12,boats:2,harbour:['dragonfly-solo','lighter','raptor'],fields:44,harvester:true});
    await page.goto(new URL('/?solo&sandbox&seed=abcdef',site).href, {waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('#overlayCta').click();
    await page.waitForFunction(() => document.pointerLockElement);
    await page.evaluate(require('./weapon-aim.cjs'));
    await page.evaluate(require('./rocket-sight.cjs'));
    await page.evaluate(require('./weapon-feedback.cjs'));
    console.log('Trigger, recoil, reload, hit timing, batched rifle damage and simulated multiplayer feedback passed');
    assert.deepEqual(errors,[]);
    console.log('Both factions, team switch, clean pause, resume and multiplayer passed',fleet);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
