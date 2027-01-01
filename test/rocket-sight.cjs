module.exports = async function checkRocketSight() {
  const { PerspectiveCamera, Vector3 } = await import('three');
  const { createRocketSight } = await import('/client/weapons/rocket-sight.js');
  const camera = new PerspectiveCamera(70, 1.7, .1, 2000);
  const cue = [];
  let clear = true;
  const sight = createRocketSight(camera, () => clear, guided => cue.push(guided));
  const origin = new Vector3(0, 3.3, 0);
  camera.position.set(4, 8, 10);
  const t = { id:'crossing', hull:{ frame: ThopterKit.frames.raptor }, x:0, y:40, z:-200, yaw:Math.PI/2 };
  const lance = ThopterKit.launcher('fremen');
  const speed = t.hull.frame.boost;
  const aim = new Vector3(), d = new Vector3();
  const step = (spec = lance) => {
    camera.lookAt(aim);
    camera.updateMatrixWorld();
    sight.update(1/60, [t], spec, origin);
  };
  const mark = document.querySelectorAll('#thopterLock');
  const marker = mark[mark.length - 1];
  try {
    // Track at ten position updates per second, then swing out beyond the acquisition cone.
    for (let i = 0; i <= 60; i++) {
      t.x = (Math.floor(i/6) - 10) * speed / 10;
      aim.copy(t);
      step();
    }
    if (marker.hidden || cue.length) throw Error('Expected a visible, unaligned lead');
    const time = origin.distanceTo(t) / Math.sqrt(lance.velocity ** 2 - speed ** 2);
    aim.x += speed * time;
    for (let i = 0; i < 5; i++) step();
    camera.getWorldDirection(d);
    const depth = sight.aimDistance(d, 500);
    if (!depth || marker.hidden || cue.join() !== 'false') throw Error('Lost Lance lead or repeated cue');
    d.multiplyScalar(depth).add(camera.position).sub(origin).normalize();
    const p = ThopterKit.footShot('local', origin, d, 1, 'lance');
    let impact;
    for (let i = 1; i <= 150 && !impact; i++) {
      t.x = speed * i / 60;
      impact = ThopterKit.advance(p, 1/60, [t], () => 0);
    }
    if (impact?.hit !== t || p.lock) throw Error('Unguided crossing shot missed');
    clear = false;
    step();
    if (!marker.hidden || sight.aimDistance(d, 500)) throw Error('Stale lead behind cover');
    clear = true;
    aim.copy(t);
    for (let i = 0; i < 90; i++) step(ThopterKit.launcher('harkonnen'));
    if (cue.join() !== 'false,true') throw Error('Expected one Hammer lock cue');
  } finally { marker.remove(); }
};
