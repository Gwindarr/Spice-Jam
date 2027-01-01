const test = require('node:test');
const assert = require('node:assert/strict');
const World = require('../shared/world');
const Kit = require('../shared/thopter-kit');
const Rules = require('../server/game-rules');
const { movedPayload } = require('../server/player-state');
const terrain = World.createTerrain(0xabcdef);
const at = { x: 740, z: 260 };
const player = () => ({ id:'target', ...at, y:World.groundHeight(terrain, at.x, at.z),
  team:'fremen', health:100, surfaceType:'sand', crouching:true, holstered:true });
const hold = (p, now, cloak = true) => Rules.updateSandCloak(p, {cloak}, terrain, now);

test('server caps one cloak at 15 seconds, requires release and enforces recovery', () => {
  const p = player(), now = Date.now();
  assert.ok(hold(p, now));
  assert.ok(movedPayload(p).cloakMs > 14000);
  assert.ok(hold(p, now + 14999));
  assert.ok(!hold(p, now + 15000));
  assert.ok(!hold(p, now + 25000));
  hold(p, now + 25001, false);
  assert.ok(hold(p, now + 25002));
  p.x++;
  assert.ok(!hold(p, now + 26000));
  hold(p, now + 26001, false);
  assert.ok(!hold(p, now + 35999));
  assert.ok(hold(p, now + 36000));
});

test('concealment requires unshielded stationary Fremen on sand and does not block damage', () => {
  for (const changes of [{team:'harkonnen'}, {surfaceType:'rock'}, {shieldActive:true},
    {vehicle:'raptor'}, {health:0}, {y:player().y + 3}, {holstered:false}, {rollPhase:.5}]) {
    assert.ok(!hold({...player(), ...changes}, 1000));
  }
  const target = player();
  const enemy = {...player(), id:'enemy', z:at.z-2, rotY:0, equipped:'knife', lastKnifeAt:0};
  const damage = Rules.hit(enemy, target, 'knife', terrain, 1000);
  assert.ok(damage > 0);
  const rocket = { ...at, z:at.z+3, y:target.y, kind:'lance', owner:'enemy' };
  const blast = Kit.damage(rocket, null, target);
  assert.ok(blast > 0);
  assert.ok(hold(target, 2000));
  assert.equal(Kit.damage(rocket, null, target), blast);
  assert.equal(Rules.hit(enemy, target, 'knife', terrain, 4000), damage);
});
