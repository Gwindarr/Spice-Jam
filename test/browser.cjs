// Run with npm run test:browser. Uses a disposable server unless GAME_URL is set.
const { chromium } = require('playwright');
const { io } = require('socket.io-client');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async()=>{
 let child,browser,observer;
 try {
  let base=process.env.GAME_URL;
  if(!base){child=spawn(process.execPath,['server.js'],{cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'0',MAP_SEED:'11259375',SPICE_RACE:'1'}});base=await new Promise((resolve,reject)=>{child.stdout.on('data',d=>{const m=String(d).match(/listening on :(\d+)/);if(m)resolve(`http://localhost:${m[1]}`)});child.stderr.on('data',d=>process.stderr.write(d));child.on('error',reject)});}
  const executablePath=process.env.CHROME_PATH || (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined);
  browser=await chromium.launch({executablePath,headless:true,args:['--disable-features=LocalNetworkAccessChecks']});
  const page=await browser.newPage({viewport:{width:1440,height:900}});const errors=[],badResponses=[];
  function monitor(tab) {
   tab.on('pageerror',e=>{errors.push(e.message); console.error(e);});
   tab.on('console',m=>{
    if(m.type()==='error'||(m.type()==='warning' && /THREE[.:]/.test(m.text()))) {
     errors.push(m.text());console.error(m.location().url,m.text());
    }
   });
   tab.on('response',r=>{if(r.status()>=400)badResponses.push({url:r.url(),status:r.status()})});
  }
  async function checkStartScreen(tab) {
    const overlay = tab.locator('#overlay');
    const play = overlay.getByRole('button', {name: /^play$/i});
    await play.waitFor({state: 'visible'});
    assert.equal((await overlay.innerText()).trim().replace(/\s+/g, ' ').toLowerCase(), 'spice jam play');
    assert.equal(await tab.locator('#playerHud:visible, #devHud:visible, #reticle:visible').count(), 0);
    const box = await play.boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= tab.viewportSize().height, 'Play fits on screen');
  }
  monitor(page);
  await page.route(base+'/client/main.js',async route=>{
   const response=await route.fetch();let body=await response.text();
   assert.ok(body.includes('\nanimate();\n'),'startup hook');body=body.replace('\nanimate();\n','\nwindow.__review={state,mp,player,controls,spiceObjective,camera,homeDepot,renderer,THREE};\nanimate();\n');
   await route.fulfill({response,body});
  });
  await page.goto(base+'/?seed=abcdef&name=Sand++Scout!',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.__review?.mp.team);
  async function checkIdentity() {
    const identity = await page.evaluate(async () => {
      const { getPreferredPlayerName, getOrCreatePlayerToken } = await import('/client/multiplayer/identity.js');
      const { auth } = window.__review.mp.socket;
      return {
        name: auth.name,
        saved: getPreferredPlayerName(new URLSearchParams()),
        sameToken: Boolean(auth.playerToken) && auth.playerToken === getOrCreatePlayerToken(),
      };
    });
    assert.deepEqual(identity, { name: 'Sand Scout', saved: 'Sand Scout', sameToken: true });
  }
  await checkIdentity();
  assert.equal(await page.evaluate(()=>window.__review.THREE.REVISION),'188');
  await checkStartScreen(page);
  await page.locator('#overlayCta').click();await page.waitForFunction(()=>window.__review.controls.isLocked);
  await page.evaluate(()=>{window.__corrections=[];window.__review.mp.socket.on('positionCorrection',d=>window.__corrections.push(d));});
  await page.locator('#raceHud').waitFor({state:'visible'});
  async function walkTo(bank) {
   const dest=await page.evaluate(bank=>{
    const r=window.__review,p=r.player.position;
    const n=bank?r.homeDepot().worldPos:r.spiceObjective.nodes[r.mp.team==='harkonnen'?1:0];
    if(bank)r.camera.rotation.set(-0.18,Math.atan2(p.x-n.x,p.z-n.z),0,"YXZ");
    return {x:n.x,z:n.z};
   },bank);
   await page.keyboard.down('KeyW');
   try {
    await page.waitForFunction(d=>{
     const p=window.__review.player.position;
     return Math.hypot(p.x-d.x,p.z-d.z)<4.4;
    },dest,{timeout:45000});
   } finally {await page.keyboard.up('KeyW');}
   await page.waitForTimeout(600);
  }
  await walkTo(false);await page.keyboard.down('KeyE');
  try {await page.waitForFunction(()=>window.__review.state.spiceCarry>0,{},{timeout:40000});}
  catch(e){console.log('Harvest debug',await page.evaluate(()=>({state:window.__review.state,pos:window.__review.player.position,corrections:window.__corrections})));throw e;}
  await page.keyboard.up('KeyE');const harvested=await page.evaluate(()=>window.__review.state.spiceCarry);
  await walkTo(true);await page.keyboard.down('KeyE');await page.waitForTimeout(250);await page.keyboard.up('KeyE');
  await page.waitForFunction(()=>window.__review.state.spiceCarry===0 && window.__review.state.spiceScore>0);
  const banked=await page.evaluate(()=>window.__review.state.spiceScore);assert.equal(banked,harvested);
  assert.deepEqual(await page.evaluate(()=>window.__corrections),[],'valid travel should not be corrected');
  const oldId=await page.evaluate(()=>{const s=window.__review.mp.socket,id=s.id;s.io.engine.close();return id});
  await page.waitForFunction(oldId=>{const m=window.__review.mp;return m.connected && m.team && m.socket?.id && m.socket.id!==oldId},oldId,{timeout:20000});
  await checkIdentity();
  observer=io(base,{transports:['websocket'],reconnection:false});let moves=0;observer.on('playerMoved',()=>moves++);
  await new Promise(resolve=>observer.once('welcome',resolve));await page.waitForTimeout(300);const before=moves;
  await page.keyboard.down('KeyW');await page.waitForTimeout(800);await page.keyboard.up('KeyW');assert.ok(moves>before+3,'movement must reach other clients after reconnect');
  const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const mobilePage=await mobile.newPage();monitor(mobilePage);await mobilePage.goto(base+'/?seed=abcdef',{waitUntil:'networkidle'});
  await checkStartScreen(mobilePage);
  await mobilePage.locator('#overlayCta').tap();await mobilePage.waitForFunction(()=>document.querySelector('#overlay').classList.contains('hidden'));
  console.log('Mobile controls',await mobilePage.locator('button').allTextContents());await mobilePage.getByRole('button',{name:/attack/i}).waitFor({state:'visible',timeout:10000});
  await mobilePage.locator('#raceHud').waitFor({state:'visible'});
  assert.ok(await page.evaluate(()=>window.__review.renderer.info.programs.every(p=>p.diagnostics?.runnable!==false)));
  assert.deepEqual(errors,[],"no uncaught browser errors");
  assert.deepEqual(badResponses,[],"all requested assets load");
  const result={harvested,banked,reconnected:true,movementRelayed:true,mobile:true,errors,badResponses};
  if(process.env.REVIEW_OUTPUT){fs.mkdirSync(process.env.REVIEW_OUTPUT,{recursive:true});fs.writeFileSync(path.join(process.env.REVIEW_OUTPUT,'browser-verification.json'),JSON.stringify(result,null,2));await page.screenshot({path:path.join(process.env.REVIEW_OUTPUT,'desktop-fixed.png')});await mobilePage.screenshot({path:path.join(process.env.REVIEW_OUTPUT,'mobile-fixed.png')});}
  console.log(JSON.stringify(result,null,2));
 } finally {observer?.disconnect();await browser?.close();child?.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
