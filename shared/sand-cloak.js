// The server runs the same clock as client prediction, with its own time and position.
// No collision, damage, noise or worm rules depend on this visual concealment.
(function (root) {
  const duration = 15000, cooldown = 10000, settle = 1100, warning = 3000;
  function step(data, held, eligible, position, now) {
    if (!held) data.cloakLatch = false;
    if (data.cloakUntil) {
      const moved = Math.hypot(position.x - data.cloakX, position.z - data.cloakZ) > .35;
      if (now >= data.cloakUntil || !held || !eligible || moved) {
        data.cloakReady = Math.min(now, data.cloakUntil) + cooldown;
        data.cloakUntil = 0;
      }
    } else if (held && eligible && !data.cloakLatch && !(now < data.cloakReady)) {
      data.cloakLatch = true;
      data.cloakUntil = now + duration;
      data.cloakX = position.x;
      data.cloakZ = position.z;
    }
    return data.cloakUntil > now;
  }
  const cloak = { step, duration, settle, warning, cooldown };
  if (typeof module === "object" && module.exports) module.exports = cloak;
  else root.SandCloak = cloak;
})(globalThis);
