const World = require('../shared/world');

// Shared sandbox controls use the caller's server position.
function connectEvents(socket, player, { enabled, storm, patrol, worms, broadcast, surfaceAt }) {
  if (!enabled) return;
  socket.on('stormControl', (data, callback) => {
    const reply = message => { if (typeof callback === 'function') callback(message); };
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
      patrol.schedule(player);
      broadcast('patrolState', patrol.snapshot());
      return reply('Patrol called · resume play to hide');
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
