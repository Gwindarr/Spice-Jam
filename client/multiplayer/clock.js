import { mp, state } from "../state.js";

export function getSynchronizedWorldTimeSeconds() {
  if (mp.connected && state.serverWorldTimeBase !== null) {
    const nowSec = performance.now() * 0.001;
    return state.serverWorldTimeBase + Math.max(0, nowSec - state.serverWorldTimeStamp);
  }
  return state.elapsed;
}

export function applySpawnProtectionFromServer(protectedUntil) {
  const expiresAt = Number(protectedUntil);
  if (!Number.isFinite(expiresAt)) return;
  const remaining = expiresAt - getSynchronizedWorldTimeSeconds();
  state.spawnProtectionTimer = Math.max(state.spawnProtectionTimer, remaining);
}
