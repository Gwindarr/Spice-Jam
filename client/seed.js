// Map seed: from the link, the last server, or the default.

// Seeded PRNG (mulberry32) — share MAP_SEED with other clients for identical terrain.
export function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const LAST_SERVER_SEED_STORAGE_KEY = "spice_last_server_seed";
const LAST_SERVER_SEED_TTL_MS = 1000 * 60 * 60 * 2;

export function readStoredServerSeed() {
  try {
    const raw = localStorage.getItem(LAST_SERVER_SEED_STORAGE_KEY);
    if (!raw) return null;
    const parsedRecord = JSON.parse(raw);
    if (!parsedRecord || typeof parsedRecord !== "object") return null;
    const savedAt = Number(parsedRecord.savedAt);
    const parsedSeed = parseInt(String(parsedRecord.seed || ""), 16);
    if (!Number.isFinite(savedAt) || !Number.isFinite(parsedSeed)) return null;
    if ((Date.now() - savedAt) > LAST_SERVER_SEED_TTL_MS) {
      localStorage.removeItem(LAST_SERVER_SEED_STORAGE_KEY);
      return null;
    }
    return (parsedSeed >>> 0) & 0xFFFFFF;
  } catch {
    return null;
  }
}

export function rememberServerSeed(seed) {
  const parsed = Number(seed);
  if (!Number.isFinite(parsed)) return;
  try {
    localStorage.setItem(
      LAST_SERVER_SEED_STORAGE_KEY,
      JSON.stringify({
        seed: (parsed >>> 0).toString(16).padStart(6, "0"),
        savedAt: Date.now(),
      })
    );
  } catch {}
}

export function stripSeedFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("seed")) return;
  url.searchParams.delete("seed");
  const next = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, "", next || "/");
}
