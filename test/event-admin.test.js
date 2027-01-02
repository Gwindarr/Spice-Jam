const test = require('node:test');
const assert = require('node:assert/strict');
const { connectEvents } = require('../server/event-admin');
const { createDesertPatrol } = require('../server/desert-patrol');
const Patrol = require('../shared/patrol');

test('event controls reject unauthorized calls, use server positions and broadcast patrol changes', () => {
  const player = { x: 34, y: 6, z: 52, health: 100 };
  const desert = createDesertPatrol({ random: () => 0 });
  const patrol = Patrol.create({ desert, ground: () => 0 });
  const events = [];
  let request;
  const socket = { on: (_, fn) => { request = fn; }, emit() {} };
  const key = require('node:crypto').randomUUID();
  const options = { patrol, desert, broadcast: (_, data) => events.push(data), storm: (_, a) => events.push(a),
    surfaceAt: () => 'sand', worms: { alert: pos => events.push(pos) } };
  connectEvents(socket, player, { ...options, key: '' });
  request({ action: 'patrol', key: '' });
  connectEvents(socket, player, { ...options, key });
  request({ action: 'patrol', key: 'wrong' });
  request({ action: 'peak' });
  assert.deepEqual(events, []);
  for (const action of ['patrol', 'dismiss', 'call', 'peak', 'clear', 'worm']) request({ action, key, x: 900 });
  assert.equal(events[0].phase, 'inbound');
  assert.equal(events[0].ships[0].z, 52 + 540);
  assert.deepEqual(events.slice(1,5), [null, 'call', 'peak', 'clear']);
  assert.equal(events[5].x, player.x);
});
