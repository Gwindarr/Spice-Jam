// Preloaded only by the disposable server. Leave map and spawn randomness alone.
const knife = require('../knife-rules');
const shieldedDamage = knife.shieldedDamage;
const rolls = [.9, .1];
knife.shieldedDamage = () => shieldedDamage(() => {
  if (!rolls.length) throw Error('Unexpected extra knife roll');
  return rolls.shift();
});
