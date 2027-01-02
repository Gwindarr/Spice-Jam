// Two connected browsers. Compare the observer's view against the same dune
// without the player, keeping lighting, weather, camera and shadows fixed.
module.exports = async function checkCloak(open) {
  const a = await open('&post=0');
  await a.waitForFunction(() => __t.mp.team === 'fremen');
  const id = await a.evaluate(() => __t.mp.socket.id);
  const b = await open('&post=0');
  await b.waitForFunction(id => __t.remotePlayers.has(id), id);
  for (let i = 0; i < 65; i++) {
    const ready = await a.evaluate(() => {
      const t = __t, p = t.player.position;
      if (p.z >= -618 && t.state.surfaceType === 'sand' && t.player.userData.grounded) return true;
      p.z += 1.6;
      p.y = t.samplePlayerGroundHeight(p.x, p.z);
      t.player.userData.velocity.set(0, 0, 0);
    });
    if (ready) break;
    await a.waitForTimeout(100);
  }
  await a.waitForFunction(() => __t.state.surfaceType === 'sand' && __t.player.userData.grounded, null, {timeout:3000});
  if (await a.evaluate(() => __t.state.shieldActive)) await a.keyboard.press('KeyF');
  await a.keyboard.down('ControlLeft');
  await a.evaluate(() => document.addEventListener('keydown', e => {
    if (e.code === 'KeyV') window.blockedPaste = e.ctrlKey && e.defaultPrevented;
  }));
  await a.keyboard.down('KeyV');
  if (!await a.evaluate(() => window.blockedPaste)) throw Error('Ctrl+V was not captured');
  await b.waitForFunction(id => {
    const d = __t.remotePlayers.get(id).mesh.userData;
    return d.sandCover?.visible && !d.rollPivot.visible && !d.teamIndicator.visible;
  }, id, {timeout:6000});
  await b.waitForTimeout(700);
  const results = await b.evaluate(async id => {
    const {renderer, sandMaterial} = await import('/client/main.js');
    const {updateTerrainTiles} = await import('/client/world/arrakis/terrain.js');
    const {scene, THREE, remotePlayers} = __t;
    const mesh = remotePlayers.get(id).mesh, d = mesh.userData, p = mesh.position;
    if (!mesh.visible || d.sandCover.material !== sandMaterial) throw Error('Observer lost sand shading');
    updateTerrainTiles(p.x, p.z, Infinity);
    const view = new THREE.PerspectiveCamera(55, 1, .2, 2000);
    const target = new THREE.WebGLRenderTarget(384, 384);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    function draw(body, cover) {
      d.rollPivot.visible = body;
      d.sandCover.visible = cover;
      renderer.render(scene, view);
      const pixels = new Uint8Array(384 * 384 * 4);
      renderer.readRenderTargetPixels(target, 0, 0, 384, 384, pixels);
      return pixels;
    }
    const scores = [];
    for (const [x,y,z] of [[0,5,12],[-30,12,0],[1,22,1]]) {
      view.position.copy(p).add(new THREE.Vector3(x,y,z));
      view.lookAt(p);
      const empty = draw(false, false);
      function contrast(pixels) {
        let total = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          total += Math.abs(empty[i] - pixels[i]) + Math.abs(empty[i+1] - pixels[i+1])
            + Math.abs(empty[i+2] - pixels[i+2]);
        }
        return total;
      }
      const exposed = contrast(draw(true, false)), covered = contrast(draw(false, true));
      scores.push({x,y,z,exposed,covered});
    }
    renderer.setRenderTarget(prev);
    target.dispose();
    return scores;
  }, id);
  console.log('Observer contrast against bare sand', results);
  for (const s of results) {
    if (!s.covered || s.covered >= s.exposed * .5) throw Error('Expected a visible, lower contrast cloak');
  }
  await a.keyboard.up('KeyV');
  await a.keyboard.up('ControlLeft');
  await b.waitForFunction(id => {
    const d = __t.remotePlayers.get(id).mesh.userData;
    return !d.sandCover && d.rollPivot.visible && d.teamIndicator.visible;
  }, id);
};
