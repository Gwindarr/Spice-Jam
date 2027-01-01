const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs/promises');
const os = require('node:os');
const { io } = require('socket.io-client');
const World = require('../shared/world');
const Tuning = require('../shared/tuning');
const terrain = World.createTerrain(0xabcdef);
const delay = ms => new Promise(r => setTimeout(r, ms));
const event = (s, name, timeout = 5000) => new Promise((resolve, reject) => {
  const timer=setTimeout(()=>reject(new Error(`Timed out waiting for ${name}`)),timeout);
  s.once(name, data=>{clearTimeout(timer);resolve(data);});
});
// Rounds are off, as on the live sites, except in tests that jump the clock through them.
async function fixture(t, clock = false, env = {}) {
  const args = clock ? ['--require', './test/advance-clock.cjs', 'server.js'] : ['server.js'];
  const child=spawn(process.execPath,args, {
    cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'0',MAP_SEED:'11259375',SPICE_RACE:clock?'1':'',...env},
    stdio: clock ? ['ignore','pipe','pipe','ipc'] : 'pipe',
  });
  const sockets=[];let logs=''; child.stderr.on('data',d=>{logs+=d;});
  t.after(()=>{sockets.forEach(s=>s.disconnect());child.kill();});
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Server startup timeout '+logs)),5000);
    child.stdout.on('data',d=>{const m=String(d).match(/listening on :(\d+)/);if(m){clearTimeout(timer);resolve(Number(m[1]));}});
    child.once('exit',()=>{clearTimeout(timer);reject(new Error(logs));});
  });
  const base=`http://127.0.0.1:${port}`;
  const connect=async(auth={})=>{
    const s=io(base,{autoConnect:false,transports:['websocket'],reconnection:false,auth});sockets.push(s);
    const welcome=event(s,'welcome');s.connect();const w=await welcome;return {s,w};
  };
  return {child,port,base,connect};
}
function request(port,url) {
  return new Promise((resolve,reject)=>http.get({host:'127.0.0.1',port,path:url},r=>{
    let body='';r.on('data',d=>body+=d);r.on('end',()=>resolve({status:r.statusCode,body}));
  }).on('error',reject));
}

test('public routes work; dotfiles, source, raw/encoded traversal and symlink escape do not', async t=>{
  const f=await fixture(t);
  async function routes(folder) {
    const root = path.resolve(__dirname, '..', folder);
    const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
    return entries.filter(entry => entry.isFile()).map(entry => {
      const relative = path.relative(root, path.join(entry.parentPath, entry.name));
      return '/' + folder + '/' + relative.split(path.sep).join('/');
    });
  }
  const client = await routes('client');
  const shared = (await routes('shared')).filter(file => file !== '/shared/caladan/package.json');
  const server = await routes('server');
  assert.ok(client.includes('/client/audio/bank.js'));
  assert.ok(client.includes('/client/main.js'));
  assert.ok(shared.includes('/shared/world.js'));
  assert.ok(server.includes('/server/game-rules.js'));
  for(const url of ['/',...shared,...client,'/assets/raptor-scout.js','/assets/dragonfly-thopter.js','/vendor/socket.io.min.js','/vendor/three/three.core.js','/vendor/three/three.module.js','/vendor/three-mesh-bvh/index.module.js']) assert.equal((await request(f.port,url)).status,200,url);
  for(const url of [...server,'/shared/caladan/package.json','/.git/HEAD','/.env','/server.js','/race.js','/vehicles.js','/game-rules.js','/package.json','/review/server-checks.json','/missing.js','/../server.js','/%2e%2e/server.js','/assets/%2e%2e/server.js','/client/%2e%2e/server.js','/assets/..%5cserver.js']) {
    assert.equal((await request(f.port,url)).status,404,url);
  }
  assert.equal((await request(f.port,'/%ZZ')).status,400);
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'spice-static-'));
  const link=path.resolve(__dirname,'../assets/review-test-link.png');
  t.after(async()=>{await fs.rm(link,{force:true});await fs.rm(temp,{recursive:true,force:true});});
  await fs.writeFile(path.join(temp,'marker.png'),'outside');await fs.symlink(path.join(temp,'marker.png'),link);
  assert.equal((await request(f.port,'/assets/review-test-link.png')).status,404);
});

test('malformed handshakes, event payloads and floods cannot terminate the process', async t=>{
  const f=await fixture(t);const {s}=await f.connect({name:{toString:1},seed:{toString:1},playerToken:{toString:1}});
  for(const name of ['move','noiseHotspot','holtzmanDetonation','harvestNode','beginHarvest','hitPlayer','maulaHitPlayer','weaponFired','rifleFire','rocketFire','equipWeapon']) {
    for(const data of [null,[],42,'bad',{}, {x:{valueOf:1,toString:1},kind:{toString:1}}]) s.emit(name,data);
  }
  for(let i=0;i<300;i++)s.emit('hitPlayer',{damage:100});
  await delay(250);assert.equal(f.child.exitCode,null);assert.equal((await request(f.port,'/')).status,200);
  assert.ok((await f.connect()).w.id);
});

test('remote harvest, teleport banking, invented kills, poison, NPC drops and arbitrary atomics are rejected', async t=>{
  const f=await fixture(t);const a=await f.connect(),b=await f.connect();
  const damage=[],drops=[],explosions=[];
  b.s.on('playerDamaged',d=>damage.push(d));b.s.on('spiceDrop',d=>drops.push(d));b.s.on('holtzmanDetonation',d=>explosions.push(d));
  await delay(1100);
  const carry=event(a.s,'playerCarryUpdated');a.s.emit('harvestNode',{id:7,takenAmount:100});assert.equal((await carry).spiceCarry,0);
  const corrected=event(a.s,'positionCorrection');a.s.emit('move',{x:600,y:30,z:600,rotY:0,equipped:'knife'});assert.ok((await corrected).x<0);
  a.s.emit('hitPlayer',{targetId:b.w.id,damage:100,attackType:'generic'});
  a.s.emit('poisonPlayer',{targetId:b.w.id});a.s.emit('npcSpiceDrop',{x:a.w.spawn.x,z:a.w.spawn.z});
  a.s.emit('holtzmanDetonation',{x:b.w.spawn.x,z:b.w.spawn.z});
  await delay(300);assert.deepEqual(damage,[]);assert.deepEqual(drops,[]);assert.deepEqual(explosions,[]);
});

test('a real timed harvest and bank trip updates authoritative carry and team score', {timeout:30000}, async t=>{
  const f=await fixture(t),a=await f.connect();let pos={...a.w.spawn};const corrections=[];a.s.on('positionCorrection',p=>corrections.push(p));
  async function travel(destination) {
    while(Math.hypot(pos.x-destination.x,pos.z-destination.z)>.1){
      await delay(100);
      const d=Math.hypot(pos.x-destination.x,pos.z-destination.z), step=Math.min(2.3,d);
      pos={x:pos.x+(destination.x-pos.x)*step/d,z:pos.z+(destination.z-pos.z)*step/d};
      a.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',harvestActive:false});
    }
    await delay(150);
  }
  const node=a.w.snapshot.spiceNodes[0];await travel(node);
  a.s.emit('beginHarvest',{id:0});let carry=event(a.s,'playerCarryUpdated');a.s.emit('harvestNode',{id:0});assert.equal((await carry).spiceCarry,0,'instant harvest rejected');
  a.s.emit('beginHarvest',{id:0});await delay(4500);
  carry=event(a.s,'playerCarryUpdated');a.s.emit('harvestNode',{id:0});const amount=(await carry).spiceCarry;assert.ok(amount>0 && amount<=3);
  const rejected=event(a.s,'spiceDepositRejected');a.s.emit('spiceDeposited');assert.equal((await rejected).reason,'not_at_depot');
  await travel({x:World.CONFIG.playerStart.x,z:World.CONFIG.playerStart.z-10});const deposited=event(a.s,'spiceDepositAccepted');a.s.emit('spiceDeposited');const result=await deposited;
  assert.equal(result.amount,amount);assert.equal(result.spiceCarry,0);assert.equal(result.scores[a.w.team],amount);assert.deepEqual(corrections,[]);
});

test('a worm victim stays dead for the animation and countdown, then returns to their own rock base', { timeout: 45000 }, async t => {
  const f = await fixture(t);
  const { s, w } = await f.connect();
  const field = w.snapshot.spiceNodes[0], pos = { ...w.spawn };
  while (Math.hypot(pos.x - field.x, pos.z - field.z) > 0.1) {
    await delay(100);
    const fraction = Math.min(1, 2.3 / Math.hypot(field.x - pos.x, field.z - pos.z));
    pos.x += (field.x - pos.x) * fraction;
    pos.z += (field.z - pos.z) * fraction;
    s.emit('move', { ...pos, y: World.groundHeight(terrain, pos.x, pos.z), rotY: 0, equipped: 'knife' });
  }
  const spawns = [];
  s.on('playerRespawned', data => spawns.push(data));
  const swallowed = event(s, 'wormDevourStart', 24000);
  s.emit('noiseHotspot', { kind: 'thumper', ...pos, strength: 1 });
  const death = await swallowed;
  assert.equal(death.victimId, w.id);
  assert.equal(death.recoverDuration, 5);
  assert.equal(spawns.length, 0);
  const returned = await event(s, 'playerRespawned', 12000);
  assert.ok(returned.worldTime - death.worldTime >= Tuning.wormDevourDuration + 4.95);
  assert.equal(spawns.length, 1);
  const home = World.CONFIG.bases[w.team], p = returned.spawn;
  assert.ok(World.isOnBasePlatform(p.x, p.z));
  assert.ok(Math.hypot(p.x - home.x, p.z - home.z) <= 18);
  assert.ok(Math.hypot(p.x - death.start.x, p.z - death.start.z) > Tuning.wormKillRadius);
});

test('a nearby thumper attracts a warning and breach at its location; remote placement is rejected', {timeout:35000}, async t=>{
  const f=await fixture(t),a=await f.connect();let pos={...a.w.spawn};
  const node=a.w.snapshot.spiceNodes[0];const phases=[];
  a.s.on('wormSync',w=>phases.push(w));
  a.s.emit('noiseHotspot',{kind:'thumper',x:node.x,z:node.z,strength:1});
  await delay(250);assert.ok(phases.every(w=>w.state==='off_map'));
  async function travel(destination, thumperActive) {
    while(Math.hypot(pos.x-destination.x,pos.z-destination.z)>.1){
      await delay(100);const d=Math.hypot(pos.x-destination.x,pos.z-destination.z),step=Math.min(2.3,d);
      pos={x:pos.x+(destination.x-pos.x)*step/d,z:pos.z+(destination.z-pos.z)*step/d};
      a.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',thumperActive});
    }
  }
  await travel(node,false);await delay(150);
  let consumed=false;a.s.once('wormConsumedThumper',()=>{consumed=true;});
  a.s.emit('noiseHotspot',{kind:'thumper',x:node.x,z:node.z,strength:1});
  await travel({x:World.CONFIG.playerStart.x,z:World.CONFIG.playerStart.z-10},true);
  const deadline=Date.now()+22000;
  while(!consumed && Date.now()<deadline)await delay(100);
  assert.equal(consumed,true);
  const breach=phases.find(w=>w.phase==='breach');assert.ok(breach);
  assert.ok(Math.hypot(breach.target.x-node.x,breach.target.z-node.z)<2);
  const observer=await f.connect();assert.equal(observer.w.snapshot.players.find(p=>p.id===a.w.id).health,100);
});

test('a quick reconnect with the same session keeps position and carried spice', {timeout:30000}, async t=>{
  const f=await fixture(t),token='reconnect-test-token';const a=await f.connect({playerToken:token});let pos={...a.w.spawn};
  const node=a.w.snapshot.spiceNodes[0];
  while(Math.hypot(pos.x-node.x,pos.z-node.z)>.1){
    await delay(100);const d=Math.hypot(pos.x-node.x,pos.z-node.z),step=Math.min(2.3,d);
    pos={x:pos.x+(node.x-pos.x)*step/d,z:pos.z+(node.z-pos.z)*step/d};
    a.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',harvestActive:true});
  }
  await delay(150);a.s.emit('beginHarvest',{id:0});await delay(4500);
  const carry=event(a.s,'playerCarryUpdated');a.s.emit('harvestNode',{id:0});const amount=(await carry).spiceCarry;assert.ok(amount>0);
  a.s.disconnect();await delay(200);
  const back=await f.connect({playerToken:token});const self=back.w.snapshot.players.find(p=>p.id===back.w.id);
  assert.equal(self.spiceCarry,amount);assert.equal(self.team,a.w.team);
  assert.ok(Math.hypot(back.w.spawn.x-node.x,back.w.spawn.z-node.z)<1);
  const stranger=await f.connect({playerToken:'another-player-token'});
  assert.equal(stranger.w.snapshot.players.find(p=>p.id===stranger.w.id).spiceCarry,0);
});

test('a player cannot detonate their own shield, and leaving while in danger forfeits the restore', {timeout:20000}, async t=>{
  const f=await fixture(t);const a=await f.connect();await f.connect(); // the second joins the other team, at the far base
  const b=await f.connect({playerToken:'danger-test-token'});assert.equal(b.w.team,a.w.team);
  const kills=[];b.s.on('playerKilled',k=>kills.push(k));await delay(1100);
  const apos={...a.w.spawn,y:World.groundHeight(terrain,a.w.spawn.x,a.w.spawn.z),rotY:0};
  a.s.emit('move',{...apos,equipped:'lasgun',shieldActive:true});await delay(100);
  a.s.emit('hitPlayer',{attackType:'lasgun',targetId:a.w.id});await delay(300);
  assert.deepEqual(kills,[],'self-targeted atomic rejected');
  // Stand b just in front of a, knife b, then b drops: the 75-health state must not be restored.
  let bpos={...b.w.spawn};const dest={x:apos.x,z:apos.z+3};
  while(Math.hypot(bpos.x-dest.x,bpos.z-dest.z)>.1){
    await delay(100);const d=Math.hypot(bpos.x-dest.x,bpos.z-dest.z),step=Math.min(2.3,d);
    bpos={x:bpos.x+(dest.x-bpos.x)*step/d,z:bpos.z+(dest.z-bpos.z)*step/d};
    b.s.emit('move',{...bpos,y:World.groundHeight(terrain,bpos.x,bpos.z),rotY:0,equipped:'knife'});
  }
  a.s.emit('move',{...apos,equipped:'knife',shieldActive:false});await delay(150);
  // Both face +Z. A rear hit stays at the PvP value even if the client claims a backstab.
  const hit=event(b.s,'playerDamaged');
  a.s.emit('hitPlayer',{targetId:b.w.id,attackType:'knife',backstab:true,damage:75});
  const confirmed = await hit;
  assert.equal(confirmed.health,75);
  assert.equal(confirmed.damage,25);
  assert.equal(confirmed.attackType,'knife');
  b.s.disconnect();await delay(200);const back=await f.connect({playerToken:'danger-test-token'});
  assert.equal(back.w.snapshot.players.find(p=>p.id===back.w.id).health,100,'fresh spawn, not a restore');
});

test('server resolves a shield once for both players and rejects invented rifle origins and duplicate shots', async t => {
  const f = await fixture(t);
  const a = await f.connect();
  await f.connect();
  const b = await f.connect();
  assert.equal(b.w.team, a.w.team);
  const feedback = [];
  a.s.on('holtzmanDetonation', e => feedback.push(e));
  const pos = ({ w }) => ({ ...w.spawn, y: World.groundHeight(terrain, w.spawn.x, w.spawn.z) });
  const start = pos(a), end = pos(b);
  const yaw = Math.atan2(end.x - start.x, end.z - start.z);
  const up = event(a.s, 'playerMoved');
  b.s.emit('move', { ...end, rotY: 0, equipped: 'knife', shieldActive: true });
  assert.equal((await up).shieldActive, true);
  a.s.emit('equipWeapon', { weapon: 'rifle' });
  const shots = [];
  b.s.on('thopterLaunch', p => shots.push(p));
  const shot = event(b.s, 'thopterLaunch');
  const ammo = event(a.s, 'rifleAmmo');
  for (let i = 0; i < 2; ++i) a.s.emit('rifleFire', { x: 10000, direction: { x: 0, y: 1, z: 0 } });
  const slug = await shot;
  assert.equal(slug.kind, 'rifle');
  assert.equal(slug.x, start.x);
  assert.equal(await ammo, Tuning.rifleCapacity - 1);
  a.s.emit('move', { ...start, rotY: yaw, equipped: 'lasgun' });
  await delay(150);
  const seen = event(b.s, 'holtzmanDetonation');
  for (let i = 0; i < 3; i++) a.s.emit('hitPlayer', { attackType: 'lasgun', targetId: b.w.id });
  const reaction = await seen;
  await delay(120);
  assert.equal(shots.length, 1);
  assert.deepEqual(feedback, [reaction]);
  assert.equal(reaction.from, a.w.id);
  const expected = { none: [], shield: [end], gunner: [start], both: [end, start] };
  assert.deepEqual(reaction.points.map(p => p.x), expected[reaction.outcome].map(p => p.x));
});

test('launchers use the assigned faction and preserve rounds and reload across reconnects', async t => {
  const f = await fixture(t);
  const auth = { playerToken: 'launch-reconnect' };
  const a = await f.connect(auth), b = await f.connect();
  for (const [shooter, observer] of [[a, b], [b, a]]) {
    const heavy = shooter.w.team === 'harkonnen';
    assert.equal(shooter.w.rockets, heavy ? 3 : 4);
    const seen = event(observer.s, 'thopterLaunch');
    const ammo = event(shooter.s, 'rocketAmmo');
    shooter.s.emit('equipWeapon', { weapon: 'launcher' });
    for (let i = 0; i < 2; ++i) shooter.s.emit('rocketFire', {
      direction: { x: 0, y: 1, z: 0 }, kind: heavy ? 'lance' : 'hammer', x: 999, lock: 'bogus',
    });
    const shot = await seen;
    assert.equal(shot.kind, heavy ? 'hammer' : 'lance');
    assert.equal(shot.x, shooter.w.spawn.x);
    assert.equal(shot.lock, undefined);
    assert.equal((await ammo).rounds, shooter.w.rockets - 1);
  }
  a.s.disconnect();
  await delay(80);
  const restored = await f.connect(auth);
  assert.equal(restored.w.rockets, a.w.rockets - 1);
  assert.ok(restored.w.rocketCooldownMs > 0);
  assert.equal(restored.w.snapshot.ordnance.filter(p => p.owner === a.w.id).length, 1);
});

test('other players see darts and beams but not internal anti-cheat state', {timeout:15000}, async t=>{
  const f=await fixture(t);const a=await f.connect(),b=await f.connect();
  assert.equal(b.w.snapshot.players.find(p=>p.id===a.w.id).moveBudget,undefined);
  await delay(1100);const y=World.groundHeight(terrain,a.w.spawn.x,a.w.spawn.z);
  a.s.emit('move',{...a.w.spawn,y,rotY:0,equipped:'maula'});await delay(100);
  const dart=event(b.s,'dartFired');a.s.emit('weaponFired',{direction:{x:0,y:0,z:1}});
  assert.equal((await dart).id,a.w.id);
  const beam=new Promise(r=>b.s.on('playerMoved',m=>{if(m.beamEnd)r(m);}));
  a.s.emit('move',{...a.w.spawn,y,rotY:0,equipped:'lasgun',beamEnd:{x:a.w.spawn.x,y,z:a.w.spawn.z+40}});
  assert.equal((await beam).beamEnd.z,a.w.spawn.z+40);
});

test('no race starts by itself: no rounds or resets, while the plume and bank still work', {timeout:60000}, async t=>{
  const f=await fixture(t,true,{SPICE_RACE:''}),a=await f.connect(),b=await f.connect();
  assert.equal(a.w.snapshot.race,null);
  await delay(300); // let the plume clock start before jumping
  let races=0,resets=0;
  a.s.on('raceSync',()=>races++);a.s.on('playerRespawned',()=>resets++);
  const jump=async seconds=>{const m=event(f.child,'message');f.child.send(seconds);await m;};
  let pos=a.w.spawn;
  const walk=async target=>{
    while(Math.hypot(pos.x-target.x,pos.z-target.z)>0.1){
      await jump(0.6);
      const k=Math.min(1,9/Math.hypot(pos.x-target.x,pos.z-target.z));
      const x=pos.x+k*(target.x-pos.x),z=pos.z+k*(target.z-pos.z),move=event(b.s,'playerMoved');
      a.s.emit('move',{x,z,y:World.groundHeight(terrain,x,z),rotY:0,equipped:'knife',harvestActive:false});
      pos=await move;
    }
  };
  let opening=event(a.s,'spiceNodeSync');await jump(76);
  const plume=await opening;assert.ok(plume.reserved&&plume.active);
  opening=event(a.s,'spiceNodeSync');await jump(166);
  assert.equal((await opening).respawnCount,2,'erupts again');
  await jump(400);await delay(400); // well past the old round, last call and results
  assert.equal(races,0);assert.equal(resets,0);
  const field=a.w.snapshot.spiceNodes[a.w.team==='harkonnen'?1:0];
  await walk(field);a.s.emit('beginHarvest',{id:field.id});await delay(100);await jump(5);
  const pack=event(a.s,'playerCarryUpdated');a.s.emit('harvestNode',{id:field.id});
  const carried=(await pack).spiceCarry;assert.ok(carried>0);
  const base=World.CONFIG.bases[a.w.team];await walk({x:base.x,z:base.z-10});
  const bank=event(a.s,'spiceDepositAccepted');a.s.emit('spiceDeposited');
  const receipt=await bank;
  assert.equal(receipt.bonus,0);assert.equal(receipt.scores[a.w.team],carried);
});

test('the server reserves, opens and refills the same plume for both teams, then resets for a rematch', async t=>{
  const f = await fixture(t, true);
  const a = await f.connect(), b = await f.connect();
  const site = a.w.snapshot.spiceNodes.at(-1);
  assert.ok(site.reserved && !site.active);
  assert.deepEqual(a.w.snapshot.race, b.w.snapshot.race);
  const advance = async seconds => {
    const updates = [event(a.s,'raceSync'),event(b.s,'raceSync')];
    f.child.send(seconds);
    const [first, second] = await Promise.all(updates);
    assert.deepEqual(first, second);
    return first;
  };
  const eruption = event(b.s, 'spiceNodeSync');
  assert.equal((await advance(76)).wave, 1);
  const open = await eruption;
  assert.equal(open.id, site.id);
  assert.ok(open.active && open.remaining >= 16);
  const late = await f.connect();
  assert.deepEqual(late.w.snapshot.spiceNodes.at(-1), open);
  assert.equal(late.w.snapshot.race.wave, 1);
  const refill = event(a.s, 'spiceNodeSync');
  assert.equal((await advance(105)).wave, 2);
  assert.equal((await refill).id, site.id);
  assert.equal((await advance(120)).phase, 'lastCall');
  assert.equal((await advance(20)).phase, 'results');
  const reset = event(a.s, 'spiceSync'), respawn = event(a.s, 'playerRespawned');
  const next = await advance(10);
  assert.equal(next.number, 2);
  assert.equal(next.wave, 0);
  assert.equal((await reset).at(-1).active, false);
  assert.equal((await respawn).spiceCarry, 0);
});

test('a plume runner can deliver during last call, and the bonus decides the result', async t => {
  const f = await fixture(t, true);
  const runner = await f.connect(), observer = await f.connect();
  const errors = [];
  runner.s.on('positionCorrection', correction => errors.push(correction));
  const advance = async seconds => {
    const tick = event(f.child, 'message');
    f.child.send(seconds);
    await tick;
  };
  let pos = runner.w.spawn;
  async function walk(target, harvestActive = false) {
    // Await the relayed movement so clock jumps never overtake a move request.
    while (Math.hypot(pos.x - target.x, pos.z - target.z) > 0.1) {
      await advance(0.6);
      const fraction = Math.min(1, 9 / Math.hypot(pos.x - target.x, pos.z - target.z));
      const x = pos.x + fraction * (target.x - pos.x);
      const z = pos.z + fraction * (target.z - pos.z);
      const move = event(observer.s, 'playerMoved');
      runner.s.emit('move', {x,z,y:World.groundHeight(terrain,x,z),rotY:0,equipped:'knife',harvestActive});
      pos = await move;
    }
  }
  const eruption = event(runner.s, 'spiceNodeSync');
  await advance(76);
  const plume = await eruption;
  await walk(plume);
  runner.s.emit('beginHarvest', { id:plume.id });
  await walk({x:plume.x+0.2,z:plume.z}, true);
  await advance(5);
  const pack = event(runner.s, 'playerCarryUpdated'), relay = event(observer.s, 'playerMoved');
  runner.s.emit('harvestNode', { id:plume.id });
  assert.equal((await pack).spiceCarry,10);
  await relay;
  const base = World.CONFIG.bases[runner.w.team];
  await walk({x:base.x, z:base.z-10});
  const lastCall = event(runner.s,'raceSync');
  await advance(95);
  assert.equal((await lastCall).phase, 'lastCall');
  const bank = event(runner.s, 'spiceDepositAccepted');
  runner.s.emit('spiceDeposited');
  const receipt = await bank;
  assert.equal(receipt.bonus, 5);
  assert.equal(receipt.scores[runner.w.team], 15);
  const result = event(runner.s, 'raceSync');
  await advance(20);
  assert.equal((await result).winner, runner.w.team);
  assert.deepEqual(errors, []);
});

test('each team spawns at its own base and can only bank there', {timeout:15000}, async t=>{
  const f=await fixture(t);const a=await f.connect(),b=await f.connect();
  assert.notEqual(a.w.team,b.w.team);
  for(const p of [a,b]){const base=World.CONFIG.bases[p.w.team];assert.ok(Math.hypot(p.w.spawn.x-base.x,p.w.spawn.z-base.z)<=19,p.w.team+' spawns at its base');}
  const A=World.CONFIG.bases[a.w.team],B=World.CONFIG.bases[b.w.team];
  assert.ok(Math.hypot(A.x-B.x,A.z-B.z)>1500,'bases are far apart');
});

test('a player can mount the worm as it leaves a breach, steer it, feed it spice, and leap off', {timeout:90000}, async t=>{
  const f=await fixture(t),a=await f.connect();let pos={...a.w.spawn};
  const node=a.w.snapshot.spiceNodes[0];let worm=null;const rides=[];
  a.s.on('wormSync',w=>{worm=w;});a.s.on('wormRide',r=>rides.push(r));
  const ate=[],gone=[];a.s.on('wormAte',e=>ate.push(e));a.s.on('nodeHarvested',id=>gone.push(id));
  const step=async(destination,extra={})=>{
    await delay(100);const d=Math.hypot(pos.x-destination.x,pos.z-destination.z);if(d<.05)return;const s=Math.min(2.3,d);
    pos={x:pos.x+(destination.x-pos.x)*s/d,z:pos.z+(destination.z-pos.z)*s/d};
    a.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',...extra});
  };
  const travel=async(destination,extra)=>{while(Math.hypot(pos.x-destination.x,pos.z-destination.z)>.1)await step(destination,extra);};
  await delay(1100);
  a.s.emit('wormMount');a.s.emit('wormSteer',{yaw:1});a.s.emit('wormDismount');await delay(300);
  assert.deepEqual(rides,[],'no ride while the worm is away');
  await travel(node);await delay(150);
  let consumed=false;a.s.once('wormConsumedThumper',()=>{consumed=true;});
  a.s.emit('noiseHotspot',{kind:'thumper',x:node.x,z:node.z,strength:1});
  // Wait on the edge of the base rock. On sand the inbound worm can run
  // the player over before reaching the thumper, depending on its approach.
  const base=World.CONFIG.bases[a.w.team],bd=Math.hypot(base.x-node.x,base.z-node.z);
  const edge=terrain.rockPatches.find(p=>p.x===base.x&&p.z===base.z).radius-3;
  await travel({x:base.x+(node.x-base.x)*edge/bd,z:base.z+(node.z-base.z)*edge/bd},{thumperActive:true});
  let deadline=Date.now()+25000;
  while(!(consumed&&worm&&worm.state==='retreat'&&worm.phase==='idle')&&Date.now()<deadline)await delay(50);
  assert.equal(consumed,true);assert.equal(worm.state,'retreat');
  // Run it down and climb on.
  deadline=Date.now()+7000;
  while(!rides.length&&Date.now()<deadline){
    await step(worm.position);
    if(Math.hypot(pos.x-worm.position.x,pos.z-worm.position.z)<33)a.s.emit('wormMount');
  }
  assert.equal(rides[0]?.riderId,a.w.id,'mounted');
  // Steer along +x (yaw -PI/2 in camera terms) and check the worm goes that way with its rider.
  const moved=[];a.s.on('playerMoved',m=>{if(m.id===a.w.id)moved.push(m);});
  a.s.emit('wormSteer',{yaw:-Math.PI/2});await delay(600);const from={...worm.position};
  await delay(2500);
  assert.equal(worm.state,'ridden');assert.equal(worm.riderId,a.w.id);
  assert.ok(worm.position.x-from.x>60,'worm travelled the way it was steered');
  // The ride runs on energy, not a fixed clock. Steer over a spice patch: the worm eats it and gains more.
  // (It may already have eaten the patch it surfaced beside.)
  assert.ok(worm.rideLeft>Tuning.wormEnergyFull-15&&worm.rideLeft<=Tuning.wormEnergyMax,'a mounted worm starts near full energy: '+worm.rideLeft);
  const fed=ate.length;
  const clear=n=>{for(let i=6;i<=40;i++){const x=worm.position.x+(n.x-worm.position.x)*i/40,z=worm.position.z+(n.z-worm.position.z)*i/40;
    if(World.isBedrock(terrain,x,z)||terrain.rockPatches.some(p=>Math.hypot(x-p.x,z-p.z)<p.radius+40))return false;}return true;};
  const away=n=>Math.hypot(n.x-worm.position.x,n.z-worm.position.z);
  const meal=a.w.snapshot.spiceNodes.filter(n=>n.active&&!gone.includes(n.id)&&away(n)>120&&clear(n)).sort((p,q)=>away(p)-away(q))[0];
  assert.ok(meal,'a patch the worm can reach over open sand');
  const before=worm.rideLeft;deadline=Date.now()+30000;
  while(ate.length===fed&&worm.state==='ridden'&&Date.now()<deadline){
    a.s.emit('wormSteer',{yaw:Math.atan2(-(meal.x-worm.position.x),-(meal.z-worm.position.z))});await delay(100);
  }
  assert.equal(worm.state,'ridden','still riding');assert.ok(ate.length>fed,'the worm ate a patch');const bite=ate[fed];
  assert.equal(bite.riderId,a.w.id);assert.ok([Tuning.wormEnergySmall,Tuning.wormEnergyPlume].includes(Math.round(bite.gain)),'energy gained: '+bite.gain);
  assert.ok(gone.includes(bite.nodeId),'the eaten patch is gone');await delay(250);
  assert.ok(worm.rideLeft>before-away(meal)/40,'eating gave the ride more time than it cost to get there');
  a.s.emit('wormSteer',{yaw:-Math.PI/2});
  a.s.emit('move',{x:base.x,y:0,z:base.z,rotY:0,equipped:'knife'});await delay(150);
  const observer=await f.connect();const seen=observer.w.snapshot.players.find(p=>p.id===a.w.id);
  assert.ok(Math.hypot(seen.x-worm.position.x,seen.z-worm.position.z)<require('../shared/tuning').wormSeatMax+30,'rider is carried on the body, own moves ignored');
  a.s.emit('wormDismount');await delay(400);
  const end=rides.at(-1);assert.equal(end.riderId,null);assert.equal(end.lastRiderId,a.w.id);assert.equal(end.reason,'jump');
  // The worm swims on after a leap, and the rider is left on its back, not set down beside it.
  assert.equal(worm.state,'retreat');
  assert.ok(Math.hypot(end.x-worm.position.x,end.z-worm.position.z)<Tuning.wormSeatMax+40,'left where they were riding');
  assert.ok(Math.abs(end.y-(World.groundHeight(terrain,end.x,end.z)+Tuning.wormRiderHeight))<0.01,'at the height of its back');
  assert.ok(Math.hypot(end.vx,end.vz)>20,'and told how fast the worm was going');
  // Leaping clear at the worm's speed, landing and walking on are all accepted.
  const corrections=[];a.s.on('positionCorrection',c=>corrections.push(c));
  // Leap sideways relative to the moving worm, then keep walking clear.
  // A fixed eastward step can put the player back under its tail.
  const speed=Math.hypot(end.vx,end.vz),sideX=end.vz/speed,sideZ=-end.vx/speed;
  let x=end.x,y=end.y,z=end.z,vy=14;
  for(let i=0;i<30;i++){
    await delay(50);vy-=73*0.05;
    x+=(end.vx*0.5+sideX*18)*0.05;z+=(end.vz*0.5+sideZ*18)*0.05;
    y=Math.max(World.groundHeight(terrain,x,z),y+vy*0.05);
    a.s.emit('move',{x,y,z,rotY:0,equipped:'knife'});
  }
  pos={x,z};
  const clearOfTail={x:x+sideX*10,z:z+sideZ*10};
  await step(clearOfTail);await step(clearOfTail);await delay(200);
  assert.deepEqual(corrections,[]);
  const landed = (await f.connect()).w.snapshot.players.find(p=>p.id===a.w.id);
  assert.equal(landed.health,100,'leaping off the worm is not a runover');
});

test('a Raptor Scout is boarded and left through the server, and a pilot cannot fight', {timeout:20000}, async t=>{
  const f=await fixture(t);const a=await f.connect(),b=await f.connect();
  assert.deepEqual(a.w.snapshot.raptors.map(c => c.id), [...World.RAPTOR_PADS.map(p => p.id), 'arrakeen',
    'caladan-lighter', 'caladan-harbour', 'caladan-cove']);
  assert.deepEqual(a.w.snapshot.boats.map(b => b.id), ['quay', 'cove']);
  assert.equal(await a.s.timeout(2000).emitWithAck('guildPassage', {to:'caladan'}), null);
  assert.equal(await a.s.timeout(2000).emitWithAck('boatSeat', {id:'quay'}), null);
  const pad=World.RAPTOR_PADS.find(p=>p.id===a.w.team);
  const y=(x,z)=>World.groundHeight(terrain,x,z);
  let pos={x:a.w.spawn.x,z:a.w.spawn.z};
  const go=async(x,z,up=0,extra={})=>{
    // Walk or fly there in steps the server's speed limit accepts.
    for(;;){const d=Math.hypot(x-pos.x,z-pos.z),step=Math.min(d,3);
      if(d>0.01)pos={x:pos.x+(x-pos.x)/d*step,z:pos.z+(z-pos.z)/d*step};
      a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z)+up,rotY:0,equipped:'knife',...extra});await delay(140);if(d<=3)break;}
  };
  // Claiming a vehicle without boarding gives no height.
  let corrected=event(a.s,'positionCorrection');
  a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z)+260,rotY:0,equipped:'knife',vehicleMode:'jet'});await corrected;
  await go(pad.x+3,pad.z);
  const boarded=event(a.s,'raptorBoarded'),seen=event(b.s,'raptorState');
  a.s.emit('boardRaptor',{id:pad.id});
  assert.equal((await boarded).id,pad.id);
  assert.equal((await seen).find(c=>c.id===pad.id).occupant,a.s.id);
  const taken=event(b.s,'raptorRejected');b.s.emit('boardRaptor',{id:pad.id});assert.ok(['taken','far'].includes((await taken).reason));
  // A walking update still in flight while the server accepts boarding
  // must not move the aircraft sideways or dislodge anyone standing on it.
  const stale=[];
  b.s.on('playerMoved',d=>{if(d.id===a.s.id&&d.vehicleMode==='landed')stale.push(d);});
  a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z),rotY:0,equipped:'knife'});
  // In the air: others see the craft, the pilot cannot step out or shoot.
  const moved=new Promise(r=>b.s.on('playerMoved',d=>{if(d.id===a.s.id&&d.vehicleMode==='hover')r(d);}));
  await go(pad.x+3,pad.z,25,{vehicleMode:'hover'});await go(pad.x+3,pad.z,50,{vehicleMode:'hover'});await go(pad.x+3,pad.z,75,{vehicleMode:'hover'});
  assert.equal((await moved).vehicle,'raptor');
  assert.equal(stale.length,0,'only seated positions move the Raptor');
  const raised = event(b.s, 'raptorState');
  a.s.emit('vehicleShield', { charge: 9000 });
  assert.deepEqual((await raised).find(c => c.id === pad.id).shield,
    { active: true, charge: 1, delay: 0, hits: 0 });
  const rejected = event(b.s, 'raptorState');
  b.s.emit('vehicleShield', { id: pad.id, active: false });
  assert.ok((await rejected).find(c => c.id === pad.id).shield.active);
  const refused=event(a.s,'raptorExitRejected');a.s.emit('exitRaptor');await refused;
  let darts=0;b.s.on('dartFired',()=>{darts++;});
  a.s.emit('equipWeapon',{weapon:'maula'});a.s.emit('weaponFired',{direction:{x:0,y:0,z:1}});await delay(300);
  assert.equal(darts,0,'no shooting from the cockpit');
  // Leaving the game mid-flight sends the craft home.
  const home=new Promise(r=>b.s.on('raptorState',list=>{const c=list.find(c=>c.id===pad.id);if(!c.occupant)r(c);}));
  a.s.disconnect();
  const craft=await home;assert.deepEqual([craft.x,craft.z,craft.y],[pad.x,pad.z,null]);
  assert.equal(craft.shield.active, false);
});

test('a new race round takes pilots out of their craft and returns every craft to its pad', {timeout:20000}, async t=>{
  const f=await fixture(t,true);const a=await f.connect();
  const jump=async seconds=>{const done=new Promise(r=>f.child.once('message',r));f.child.send(seconds);await done;};
  const pad=World.RAPTOR_PADS.find(p=>p.id===a.w.team);
  const ground=(x,z)=>World.groundHeight(terrain,x,z);
  let {x,z}=a.w.spawn;
  for(let d=Math.hypot(pad.x-x,pad.z-z);d>4;d=Math.hypot(pad.x-x,pad.z-z)){
    x+=(pad.x-x)/d*3;z+=(pad.z-z)/d*3;
    a.s.emit('move',{x,z,y:ground(x,z),rotY:0,equipped:'knife'});await delay(140);
  }
  const boarded=event(a.s,'raptorBoarded');a.s.emit('boardRaptor',{id:pad.id});await boarded;
  // Run, last call and results each need their own clock step.
  const respawned=new Promise(r=>a.s.on('playerRespawned',d=>{if(d.id===a.s.id&&d.newRound)r(d);}));
  let crafts=null;a.s.on('raptorState',list=>{crafts=list;});
  for(const seconds of [301,21,11]){const sync=event(a.s,'raceSync');await jump(seconds);await sync;}
  const {spawn}=await respawned;
  assert.ok(crafts.every(c=>c.occupant===null&&c.y===null),'all craft are empty and on their pads');
  // Back on foot: flying height is refused again.
  const corrected=event(a.s,'positionCorrection');
  a.s.emit('move',{x:spawn.x,z:spawn.z,y:ground(spawn.x,spawn.z)+260,rotY:0,equipped:'knife',vehicleMode:'jet'});await corrected;
});

test('a pilot shoots someone on foot through the server, shields stop the darts, and a fitted thumper works where it lands', {timeout:140000}, async t=>{
  const f=await fixture(t);const a=await f.connect(),b=await f.connect(),c=await f.connect();
  const mate=[b,c].find(p=>p.w.team===a.w.team);assert.ok(mate,'three players: two share a team');
  const pad=World.RAPTOR_PADS.find(p=>p.id===a.w.team);
  const y=(x,z)=>World.groundHeight(terrain,x,z);
  let pos={x:a.w.spawn.x,z:a.w.spawn.z};
  const go=async(x,z,{up=0,step=3,rotY=0,...extra}={})=>{
    for(;;){const d=Math.hypot(x-pos.x,z-pos.z),s=Math.min(d,step);
      if(d>0.01)pos={x:pos.x+(x-pos.x)/d*s,z:pos.z+(z-pos.z)/d*s};
      a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z)+up,rotY,equipped:'knife',...extra});await delay(140);if(d<=step)break;}
  };
  await go(pad.x+3,pad.z);
  const boarded=event(a.s,'raptorBoarded');a.s.emit('boardRaptor',{id:pad.id});await boarded;
  // The other player stands where they appeared until their spawn protection is over.
  const foot={x:mate.w.spawn.x,z:mate.w.spawn.z};foot.y=y(foot.x,foot.z);
  const stand=shieldActive=>mate.s.emit('move',{...foot,rotY:0,equipped:'knife',shieldActive});
  stand(false);
  for(let up=20;up<=60;up+=20)await go(pad.x+3,pad.z,{up,vehicleMode:'hover'});
  await delay(1200);
  const face=Math.atan2(foot.x-pos.x,foot.z-pos.z);
  await go(pos.x,pos.z,{up:60,rotY:face,vehicleMode:'hover'});
  const muzzle={x:pos.x+Math.sin(face)*Tuning.raptorGunForward,y:y(pos.x,pos.z)+60+Tuning.raptorGunHeight,z:pos.z+Math.cos(face)*Tuning.raptorGunForward};
  const d={x:foot.x-muzzle.x,y:foot.y+2.6-muzzle.y,z:foot.z-muzzle.z},l=Math.hypot(d.x,d.y,d.z);
  assert.ok(l<Tuning.raptorGunRange,`in range (${l.toFixed(0)})`);
  const direction={x:d.x/l,y:d.y/l,z:d.z/l};
  const fire=async shot=>{a.s.emit('raptorFire',{shot,direction});await delay(l/Tuning.raptorGunSpeed*1000+60);a.s.emit('raptorHit',{shot,targetId:mate.s.id});};
  let health=100;mate.s.on('playerDamaged',e=>{if(e.id===mate.s.id)health=e.health;});
  a.s.emit('raptorHit',{shot:1,targetId:mate.s.id});await delay(150);assert.equal(health,100,'a hit without a dart does nothing');
  const seen=event(mate.s,'raptorFired');await fire(1);
  assert.equal((await seen).id,a.s.id);await delay(150);
  assert.equal(health,100-Tuning.raptorGunFootDamage);
  stand(true);await delay(150);
  const blocked=event(a.s,'shieldBlocked');await fire(2);await blocked;
  assert.equal(health,100-Tuning.raptorGunFootDamage,'the shield holds');

  // Out over the sand, and drop.
  const onRock=(x,z)=>World.isBedrock(terrain,x,z)||terrain.rockPatches.some(p=>Math.hypot(x-p.x,z-p.z)<=p.radius+30);
  let out=null;
  for(let r=60;r<900&&!out;r+=20)for(let k=0;k<16&&!out;k++){const x=pad.x+Math.cos(k*Math.PI/8)*r,z=pad.z+Math.sin(k*Math.PI/8)*r;if(!onRock(x,z)&&!onRock(x,z+90))out={x,z};}
  for(let up=80;up<=110;up+=15)await go(pos.x,pos.z,{up,vehicleMode:'glide'});
  await go(out.x,out.z,{up:110,step:12,vehicleMode:'glide'});
  // Strafing the sand beside someone standing still brings the worm to them.
  stand(false);
  const near={x:out.x+8,z:out.z+90};
  for(let x=foot.x,z=foot.z;Math.hypot(near.x-x,near.z-z)>0.1;){const d=Math.hypot(near.x-x,near.z-z),s=Math.min(d,3);x+=(near.x-x)/d*s;z+=(near.z-z)/d*s;
    mate.s.emit('move',{x,z,y:y(x,z),rotY:0,equipped:'knife'});await delay(125);}
  const nose={x:pos.x,y:y(pos.x,pos.z)+110+Tuning.raptorGunHeight,z:pos.z+Tuning.raptorGunForward};
  const g={x:near.x-nose.x,y:y(near.x,near.z+15)-nose.y,z:near.z+15-nose.z},gl=Math.hypot(g.x,g.y,g.z);
  let hunted=null;mate.s.on('wormSync',w=>{if(w.state!=='off_map'&&w.targetHotspot&&Math.hypot(w.targetHotspot.x-near.x,w.targetHotspot.z-near.z)<60)hunted=w.state;});
  await delay(1500);assert.equal(hunted,null,'quiet so far');
  const began=Date.now();
  for(let shot=100;!hunted&&Date.now()-began<25000;shot++){
    a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z)+110,rotY:0,equipped:'knife',vehicleMode:'glide'});
    a.s.emit('raptorFire',{shot,direction:{x:g.x/gl,y:g.y/gl,z:g.z/gl}});await delay(130);}
  assert.ok(hunted,'gunfire brings the worm');t.diagnostic(`the worm came after ${((Date.now()-began)/1000).toFixed(1)} s of fire`);
  const empty=event(a.s,'raptorThumperRefused');
  a.s.emit('raptorThumper',{x:out.x,z:out.z});
  assert.equal((await empty).reason,'empty');
  const {field}=require('../shared/thopter-kit');
  terrain.city=World.CONFIG.arrakeen;
  await go(field.x,field.z,{up:170,step:12,vehicleMode:'jet'});
  await go(field.x,field.z,{up:4,vehicleMode:'landed'});
  const rack=event(a.s,'thopterStores');
  a.s.emit('thopterFit',{thumper:true});
  assert.equal((await rack).thumper,true);
  await go(field.x,field.z,{up:150,vehicleMode:'hover'});
  for (let r=200;r<=900;r+=30) {
    if (!onRock(field.x+r,field.z)) {out={x:field.x+r,z:field.z};break;}
  }
  await go(out.x,out.z,{up:110,step:12,vehicleMode:'jet'});
  const dropped=event(mate.s,'raptorThumperDropped'),landed=event(mate.s,'raptorThumperLanded');
  const lured=new Promise(r=>mate.s.on('playerMoved',p=>{if(p.id===a.s.id&&p.thumper)r(p.thumper);}));
  a.s.emit('raptorThumper',{x:out.x,z:out.z});
  const fall=await dropped;assert.ok(fall.seconds>1);
  const refused=event(a.s,'raptorThumperRefused');a.s.emit('raptorThumper',{x:out.x,z:out.z});assert.equal((await refused).reason,'empty');
  const at=await landed;assert.equal(at.broken,false);
  await go(pos.x,pos.z,{up:110,vehicleMode:'glide'}); // the page has not yet reported it as its own
  const thumper=await lured;assert.deepEqual([thumper.x,thumper.z],[at.x,at.z]);
  const worm=new Promise(r=>mate.s.on('wormSync',w=>{if(w.targetHotspot&&Math.hypot(w.targetHotspot.x-at.x,w.targetHotspot.z-at.z)<5)r(w);}));
  const pulse=setInterval(()=>{a.s.emit('move',{x:pos.x,z:pos.z,y:y(pos.x,pos.z)+110,rotY:0,equipped:'knife',vehicleMode:'glide',thumperActive:true});a.s.emit('noiseHotspot',{kind:'thumper',x:at.x,z:at.z,strength:1});},500);
  await worm;clearInterval(pulse);
});

test('four worms each keep a range of their own, and a thumper brings only the worm whose range it is in', {timeout:70000}, async t=>{
  const WormRules=require('../server/worm-rules');
  const f=await fixture(t,false,{WORMS:'4'}),a=await f.connect(),b=await f.connect();
  assert.equal(a.w.snapshot.worms.length,4,'the welcome lists every worm');assert.equal(a.w.snapshot.worm.wormId,0);
  let all=null;const up=new Set(),first=[];
  a.s.on('wormsSync',w=>{all=w;for(const x of w)if(x.state!=='off_map')up.add(x.id);});a.s.on('wormSync',w=>first.push(w));
  await delay(500);
  const ranges=WormRules.ranges(4,World.CONFIG.raceSize,World.CONFIG.worldSize);
  assert.deepEqual(all.map(w=>w.id),[0,1,2,3]);assert.deepEqual(all.map(w=>w.range),ranges);
  assert.equal(new Set(all.map(w=>JSON.stringify(w.range))).size,4,'four different ranges');
  assert.equal(all[0].size,1);for(const w of all)assert.ok(w.size>=Tuning.wormSizeMin&&w.size<=Tuning.wormSizeMax);
  assert.ok(new Set(all.map(w=>w.size)).size>1,'worms differ in size');assert.deepEqual([...up],[],'all resting');
  // The second player is on the far base. They walk out onto the sand of that range and plant a thumper.
  const far=b.w.team==='harkonnen'?b:a,base=World.CONFIG.bases.harkonnen;assert.equal(far.w.team,'harkonnen');
  const owner=WormRules.rangeAt(ranges,base.x,base.z);assert.equal(owner,3);
  const sand=(x,z)=>!World.isBedrock(terrain,x,z)&&!terrain.rockPatches.some(p=>Math.hypot(x-p.x,z-p.z)<=p.radius);
  let reach=0;while(!sand(base.x+reach*Math.SQRT1_2,base.z+reach*Math.SQRT1_2))reach+=5;reach+=35;
  const spot={x:base.x+reach*Math.SQRT1_2,z:base.z+reach*Math.SQRT1_2};assert.equal(WormRules.rangeAt(ranges,spot.x,spot.z),owner);
  let pos={...far.w.spawn};
  const travel=async(destination,thumperActive)=>{
    while(Math.hypot(pos.x-destination.x,pos.z-destination.z)>.1){
      await delay(100);const d=Math.hypot(pos.x-destination.x,pos.z-destination.z),step=Math.min(2.3,d);
      pos={x:pos.x+(destination.x-pos.x)*step/d,z:pos.z+(destination.z-pos.z)*step/d};
      far.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',thumperActive});
    }
  };
  await travel(spot,false);await delay(150);
  far.s.emit('noiseHotspot',{kind:'thumper',x:spot.x,z:spot.z,strength:1});
  await travel({x:spot.x-20*Math.SQRT1_2,z:spot.z-20*Math.SQRT1_2},true);
  const deadline=Date.now()+25000;
  while(!up.has(owner)&&Date.now()<deadline){await delay(100);far.s.emit('move',{...pos,y:World.groundHeight(terrain,pos.x,pos.z),rotY:0,equipped:'knife',thumperActive:true});}
  assert.ok(up.has(owner),'the worm of that range came');
  const came=all[owner];assert.ok(WormRules.rangeAt(ranges,came.position.x,came.position.z)===owner,'and came up inside its own range');
  await delay(5000);
  assert.deepEqual([...up],[owner],'no other worm stirred');
  assert.ok(first.length>20&&first.every(w=>w.wormId===0&&w.state==='off_map'),'the single-worm message still describes the first worm, which stayed down');
});

