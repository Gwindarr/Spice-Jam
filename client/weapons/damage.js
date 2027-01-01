import { CONFIG } from "../config.js";

export function resolveImpactDamage(baseDamage, { headshot = false } = {}) {
  const isCritical = !headshot && Math.random() < CONFIG.critChance;
  const multiplier = headshot
    ? CONFIG.headshotMultiplier
    : isCritical ? CONFIG.critMultiplier : 1;
  return {
    damage: Math.round(baseDamage * multiplier),
    isCritical: headshot || isCritical,
    headshot,
  };
}
