const crypto = require('node:crypto');
const World = require('../shared/world');

// The key is configured only on the test service. No client-supplied positions.
function connectEvents(socket, player, { key, storm, patrol, desert, worms, broadcast, surfaceAt }) {
  const wanted = Buffer.from(key);
  socket.on('stormControl', (data, callback) => {
    const reply = message => { if (typeof callback === 'function') callback(message); };
    const supplied = Buffer.from(typeof data?.key === 'string' ? data.key : '');
    if (!wanted.length || supplied.length !== wanted.length || !crypto.timingSafeEqual(supplied, wanted)) {
      socket.emit('stormRefused');
      return reply('Admin key required');
    }
    const action = data.action;
    if (['call', 'peak', 'clear'].includes(action)) {
      storm(player, action);
      return reply(action === 'clear' ? 'Storm cleared' : 'Storm active');
    }
    if (action === 'dismiss') {
      patrol.dismiss();
      broadcast('patrolState', null);
      return reply('Patrol cleared');
    }
    if (player.health <= 0 || World.onCaladan(player.x, player.z) ||
        World.isInsideHeighliner(player.x, player.y, player.z)) return reply('Return to Arrakis first');
    if (action === 'patrol') {
      patrol.clear();
      patrol.start(desert.routeOver(player));
      broadcast('patrolState', patrol.snapshot());
      return reply('Patrol inbound · bases remain protected');
    }
    if (action === 'worm') {
      if (surfaceAt(player.x, player.z) !== 'sand') return reply('Move onto open sand first');
      worms.alert({ x: player.x, z: player.z, source: 'atomic_holtzman' }, true);
      return reply('Local worm alerted');
    }
    reply('Unknown event');
  });
}
module.exports = { connectEvents };
