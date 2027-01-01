// Run with npm run test:traversal. Step the real player and camera against
// a seeded spire without networking, render timing or input latency.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');
const staticFiles = require('../server/static-files');

async function checkTraversal() {
  const server = http.createServer(staticFiles(path.resolve(__dirname, '..')));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    const executablePath = process.env.CHROME_PATH || (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : undefined);
    browser = await chromium.launch({ executablePath });
    const page = await browser.newPage();
    const base = 'http://127.0.0.1:' + server.address().port;
    await page.route(base + '/client/main.js', async route => {
      const response = await route.fetch();
      const source = await response.text();
      const hook = '\nanimate();\ninitMultiplayer(guild);';
      assert.ok(source.includes(hook));
      const body = source.replace(hook, `
        window.game = { THREE, state, controls, keyState, player, camera, climbing, glider, worldCollisionMesh,
          ROCK_PATCHES, updateMovement, updateCameraRig, raycastWorldCollision,
          updateDesertFX(dt) {
            const wind = desertWind(state.elapsed);
            updateDesertFX(dt, updateLocalPose(player, climbing, dt, wind, windGust));
          }, footprints, sampleGroundHeight, updateTerrainTiles, updateDayNight, renderer, renderFrame };
      `);
      await route.fulfill({ response, body });
    });
    await page.goto(base + '/?seed=abcdef&post=0&solo');
    await page.waitForFunction(() => window.game);
    await page.evaluate(require('./foot-controls.cjs'));
    await page.reload();
    await page.waitForFunction(() => window.game);
    await page.evaluate(() => {
      const { THREE, state, controls, keyState, player, camera, climbing, glider, worldCollisionMesh,
        ROCK_PATCHES, updateMovement, updateCameraRig, raycastWorldCollision } = window.game;
      const data = player.userData;
      const spire = ROCK_PATCHES.slice(2).find(p => p.major && p.radius >= 26);
      const points = worldCollisionMesh.geometry.attributes.position;
      const peak = new THREE.Vector3(0, -Infinity, 0);
      for (let i = 0; i < points.count; i++) {
        if (points.getY(i) > peak.y && Math.hypot(points.getX(i) - spire.x, points.getZ(i) - spire.z) < spire.radius) {
          peak.fromBufferAttribute(points, i);
        }
      }
      controls.isLocked = true;
      state.paused = false;
      function jump() {
        // A tap jumps. Holding for 220 ms also deploys the solo glider over a drop.
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
        document.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
      }
      function place(point, grounded, yaw = 0) {
        keyState.KeyW = keyState.Space = false;
        player.position.copy(point);
        data.velocity.set(0, 0, 0);
        data.collisionNormal.set(0, 0, 0);
        data.grounded = grounded;
        data.jumpBuffer = data.coyoteTimer = 0;
        state.surfaceType = 'rock';
        camera.rotation.set(-0.22, yaw, 0, 'YXZ');
        climbing.reset();
        updateCameraRig(1);
      }
      for (const fps of [30, 60, 120]) {
        function check(ok, why) { if (!ok) throw new Error(fps + ' FPS: ' + why); }
        function frame() {
          updateMovement(1 / fps);
          updateCameraRig(1 / fps);
          camera.updateMatrixWorld();
        }
        function checkView() {
          const chest = player.position.clone();
          chest.y += 2.4;
          const ray = camera.position.clone().sub(chest);
          const distance = ray.length();
          check(!raycastWorldCollision(chest, ray.normalize(), distance), 'rock between camera and player');
          check(player.visible && Math.abs(chest.project(camera).y) < 0.85, 'lost player framing');
        }
        place(peak, false);
        for (let i = 0; i < fps / 2; i++) {
          frame();
          check(data.grounded && state.surfaceType === 'rock', 'tip must support standing');
        }
        keyState.KeyW = true;
        // A glancing wall contact left over on the takeoff frame must not latch.
        data.collisionNormal.set(0, 0, 1);
        jump();
        frame();
        check(data.velocity.y > 18 && data.velocity.z < -8, 'takeoff without a run-up');
        for (let i = 0; i < fps / 4; i++) frame();
        check(player.position.y > peak.y + 3, 'jump was cancelled');

        // A tap just after losing the last foothold should still launch
        // the player even though the drop has room to open the wing.
        place(peak.clone().add(new THREE.Vector3(0, 0, -3)), false);
        data.coyoteTimer = 0.09;
        keyState.KeyW = true;
        jump();
        frame();
        check(!glider.active && data.velocity.y > 18, 'late jump off a tip');

        for (const yaw of [0, Math.PI / 6, Math.PI / 2, Math.PI]) {
          place(peak, true, yaw);
          keyState.KeyW = true;
          for (let i = 0; i < fps; i++) {
            frame();
            if (!data.grounded && yaw === Math.PI / 6) keyState.KeyW = false;
            checkView();
          }
          check(player.position.y < peak.y - 5 && camera.rotation.x < -0.45, 'view down the drop');
        }

        const origin = peak.clone().add(new THREE.Vector3(0, -25, 10));
        const wall = raycastWorldCollision(origin, new THREE.Vector3(0, 0, -1), 15);
        place(wall.point.clone().add(new THREE.Vector3(0, 0, 1)), false);
        keyState.KeyW = true;
        jump();
        for (let i = 0; i < fps / 2; i++) frame();
        check(climbing.state.mode === 'hands', 'grabbed the wall once');
        checkView();
        // Turn to inspect the landing without changing the handhold.
        for (const yaw of [Math.PI, 0]) {
          camera.rotation.y = yaw;
          for (let i = 0; i < fps; i++) updateCameraRig(1 / fps);
          camera.updateMatrixWorld();
          checkView();
          check(camera.rotation.y === yaw, 'camera changed the leap heading');
        }
        for (let i = 0; i < fps / 12; i++) frame();
        jump();
        frame();
        check(data.velocity.y > 17 && data.velocity.z > 5, 'second press pushes off the wall');
        const start = player.position.clone();
        for (let i = 0; i < fps / 5; i++) frame();
        check(climbing.state.mode === 'none' && player.position.z > start.z + 1, 'no immediate re-grab');

        // During a vault the player can already jump toward the next ledge.
        place(peak, false);
        Object.assign(climbing.state, { mode: 'mantle', mantle: 0.2, wallX: 0, wallZ: 1 });
        jump();
        frame();
        check(data.velocity.z < -10 && data.velocity.y > 17, 'jump forwards out of vault');
      }
    });
    console.log('Spire footing, jump, crest visibility and climbing passed at 30, 60 and 120 FPS');
    await page.evaluate(() => {
      const { player, state, climbing, footprints, sampleGroundHeight, updateDesertFX, THREE } = window.game;
      const d = player.userData, p = player.position;
      climbing.reset();
      player.visible = true;
      player.rotation.y = 0;
      p.set(-450, sampleGroundHeight(-450, -450), -450);
      d.velocity.set(0, 0, 12);
      d.grounded = true;
      d.stride = 0;
      state.surfaceType = 'sand';
      const mesh = footprints.mesh;
      const print = new THREE.Matrix4();
      const marks = mesh.geometry.getAttribute('aPrintData');
      const count = () => Array.from({ length: marks.count }, (_, i) => marks.getY(i)).filter(Boolean).length;
      const frame = () => {
        p.z += d.velocity.z / 60;
        p.y = sampleGroundHeight(p.x, p.z);
        updateDesertFX(1 / 60);
      };
      for (let i = 0; i < 100; i++) {
        frame();
        const step = Math.floor(d.stride / Math.PI);
        if (count() !== step) throw Error('Footprint out of sync with gait');
      }
      if (count() < 5) throw Error('Too few prints over 20 units of sand');
      for (let i = 0; i < count(); i++) {
        mesh.getMatrixAt(i, print);
        const { x, y, z } = new THREE.Vector3().setFromMatrixPosition(print);
        if (Math.abs(y - sampleGroundHeight(x, z)) > 0.025) throw Error('Floating print');
        if (Math.abs(x - p.x - (i % 2 ? -0.3 : 0.3)) > 0.01) throw Error('Wrong boot');
      }
      const visibleCount = count();
      player.visible = false;
      for (let i = 0; i < 20; i++) frame();
      if (count() <= visibleCount) throw Error('A hidden player should still leave tracks');
      player.visible = true;
      const before = count();
      state.surfaceType = 'rock';
      for (let i = 0; i < 40; i++) frame();
      state.surfaceType = 'sand';
      d.grounded = false;
      d.velocity.y = -12;
      for (let i = 0; i < 40; i++) frame();
      if (count() !== before) throw Error('Prints on rock or in the air');
      d.grounded = true;
      d.velocity.y = 0;
      d.stride = Math.PI - 0.01;
      frame();
      if (count() !== before + 2) throw Error('Landing should make just two prints');
    });
    console.log('Boot placement, stride timing, rock, air and landing checks passed');

    // Counts alone miss faint or buried prints. Walk a seeded stretch of
    // rippled sand, then compare the same chase view with and without tracks.
    await page.evaluate(() => {
      const { player, camera, keyState, state, sampleGroundHeight, updateMovement, updateDesertFX,
        updateCameraRig, updateTerrainTiles, updateDayNight, footprints, renderer, renderFrame } = window.game;
      function walk(x, z, yaw, time) {
        player.position.set(x, sampleGroundHeight(x, z), z);
        player.userData.velocity.set(0, 0, 0);
        player.userData.stride = 0;
        player.rotation.y = yaw;
        camera.rotation.set(-0.22, yaw + Math.PI, 0, 'YXZ');
        updateCameraRig(1);
        state.adminDayTime = time;
        updateDayNight(1);
        keyState.KeyW = true;
        for (let i = 0; i < 96; i++) {
          updateMovement(1 / 60);
          updateDesertFX(1 / 60);
          updateCameraRig(1 / 60);
        }
        keyState.KeyW = false;
        updateTerrainTiles(camera.position.x, camera.position.z, Infinity);
      }
      const gl = renderer.getContext();
      const w = gl.drawingBufferWidth, h = Math.floor(gl.drawingBufferHeight / 2);
      function lowerHalf(visible) {
        footprints.mesh.visible = visible;
        renderFrame();
        const pixels = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      }
      function contrast(threshold) {
        const sand = lowerHalf(false), trail = lowerHalf(true);
        let changed = 0;
        for (let i = 0; i < trail.length; i += 4) {
          if (Math.abs(sand[i] - trail[i]) > threshold) changed++;
        }
        return changed / (w * h);
      }
      // At least 0.1% of the lower half of the frame must visibly change.
      walk(-450, -508, 0, 0.03);
      if (contrast(40) < 0.001) throw Error('Faint footprints in direct sun');
      walk(-681, -618, -2.914, 0.16);
      if (contrast(15) < 0.001) throw Error('Faint footprints on shaded sand');
    });
    console.log('Visible sand trail passed');

    // Exercise the same joints through a stride and sharp aim changes.
    await page.evaluate(async () => {
      const { player, THREE } = window.game;
      const { animateStride } = await import('/client/player/player-model.js');
      const { advanceArms, solveFigure } = await import('/client/player/arms.js');
      const d = player.userData, { arms, weapons } = d.armState;
      const aim = new THREE.Vector3(), local = new THREE.Vector3();
      player.position.set(0, 0, 0);
      player.rotation.set(0, 0, 0);
      d.clothTime = 0;
      const pose = (weapon, speed, raised) => {
        animateStride(player, speed, true, 1 / 60);
        advanceArms(player, { weapon, raised, aim, swing: 1, reload: 0, recoil: 0, holstered: false }, 1 / 60);
        solveFigure(player);
      };
      for (const [weapon, speed, yaw, pitch] of [['lasgun', 0, -1.04, -0.96], ['maula', 27, 1.04, 0.35]]) {
        aim.set(Math.sin(yaw), Math.tan(pitch), Math.cos(yaw)).multiplyScalar(50);
        for (let i = 0; i < 100; i++) {
          pose(weapon, speed, i >= 60);
          if (i < 30) continue; // let the chest turn to the aim point
          const side = weapon === 'lasgun' ? 'left' : 'right';
          arms[side].hand.getWorldPosition(local);
          weapons[weapon].worldToLocal(local);
          const grip = weapon === 'lasgun'
            ? new THREE.Vector3(-0.1, THREE.MathUtils.clamp(local.y, 1.4, 1.78), 0)
            : new THREE.Vector3(-0.11, -0.02, 0);
          if (!(local.distanceTo(grip) < 0.05)) throw Error(side + ' hand left the ' + weapon);
        }
      }
      for (const speed of [0, 8, 16.5, 27]) {
        for (let i = 0; i < 90; i++) {
          const step = Math.floor(d.stride / Math.PI);
          pose('knife', speed, false);
          const next = Math.floor(d.stride / Math.PI);
          if (i < 30 || (speed && step === next)) continue;
          for (const [index, { foot }] of d.legRig.legs.entries()) {
            if (speed && index !== next % 2) continue;
            foot.updateWorldMatrix(true, true);
            const bounds = new THREE.Box3().setFromObject(foot, true);
            if (!(Math.abs(bounds.min.y) < 0.015)) throw Error('Boot missed the ground at speed ' + speed);
          }
        }
      }
    });
    console.log('Weapon grips and planted soles passed');

    // The blade crosses the target during the same hit window as knife.js.
    await page.evaluate(async () => {
      const { player, THREE } = window.game;
      const { CONFIG } = await import('/client/config.js');
      const { animateStride } = await import('/client/player/player-model.js');
      const { advanceArms, solveFigure } = await import('/client/player/arms.js');
      const { swingPhase } = await import('/client/weapons/weapon-pose.js');
      const { weapons: { knife }, arms: { right } } = player.userData.armState;
      const tip = new THREE.Vector3(), previous = new THREE.Vector3();
      for (const fps of [30, 60, 120]) {
        const dt = 1 / fps;
        for (const speed of [0, 8, 27]) for (const swingId of [1, 2, 3, 4]) {
          const pose = swing => {
            animateStride(player, speed, true, dt);
            advanceArms(player, { weapon: 'knife', swingId, swing, recoil: 0, reload: 0 }, dt);
            solveFigure(player);
            tip.set(.17, 1.18, 0).applyQuaternion(knife.quaternion).add(knife.position);
          };
          for (let i = 0; i < fps; i++) pose(1);
          const carry = knife.position.clone(), wrist = right.hand.quaternion.clone();
          let contact = false, crossed = false, high = false, followedThrough = false;
          for (let frame = 1; frame <= Math.ceil(CONFIG.knifeCooldown * fps); frame++) {
            const time = frame * dt;
            previous.copy(tip);
            pose(swingPhase(time));
            if (right.hand.position.distanceTo(knife.position) > 0.04) throw Error('Lost knife grip');
            if (wrist.angleTo(right.hand.quaternion) > 1.5) throw Error('Knife wrist flipped');
            wrist.copy(right.hand.quaternion);
            const inWindow = t => t >= CONFIG.knifeDuration * CONFIG.knifeHitStart && t <= CONFIG.knifeDuration * CONFIG.knifeHitEnd;
            if (inWindow(time) && tip.z > 2) contact = true;
            if (swingId === 1) {
              if (right.hand.position.y > right.shoulder.y) throw Error('Forehand became a chop');
              if (previous.x < 0 && tip.x >= 0) {
                const fraction = -previous.x / (tip.x - previous.x);
                crossed = previous.lerp(tip, fraction).z > 2 && inWindow(time - dt + dt * fraction);
              }
              if (crossed && tip.x > 1) followedThrough = true;
            } else if (swingId === 2) {
              if (tip.x > .4) crossed = true;
              if (crossed && tip.x < -2) followedThrough = true;
            } else if (swingId === 3) {
              if (tip.z > 3) followedThrough = true;
            } else {
              if (tip.y > 5) high = true;
              if (high && tip.y < 2) followedThrough = true;
            }
          }
          if (!contact || !followedThrough || knife.position.distanceTo(carry) > 0.01) {
            throw Error('Incomplete knife stroke ' + swingId + ' at ' + fps + ' FPS and speed ' + speed);
          }
        }
      }
    });
    console.log('All four knife strokes, hit timing, grip and recovery passed');

    await page.evaluate(require('./raptor-collision.cjs'));
    console.log('Raptor hull traversal, takeoff, camera, flyover and hitboxes, and Dragonfly and Lighter footing, passed at 20, 60 and 144 FPS');

  } finally {
    await browser?.close();
    server.close();
  }
}

checkTraversal().catch(error => { console.error(error); process.exitCode = 1; });
