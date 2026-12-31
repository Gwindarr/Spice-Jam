// Shared by solo combat and the multiplayer server. Roll once per landed strike.
(function (root) {
  const knife = {
    damage: 25,
    pierceChance: 1 / 3,
    pierceDamage: 15,
    shieldedDamage(random = Math.random) {
      return random() < knife.pierceChance ? knife.pierceDamage : 0;
    },
  };
  if (typeof module === 'object' && module.exports) module.exports = knife;
  else root.KnifeRules = knife;
})(globalThis);
