export function sanitizePlayerName(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\s+/g, " ")
    .replace(/[^\w .'-]/g, "")
    .trim()
    .slice(0, 24);
}

export function getPreferredPlayerName(queryParams) {
  const candidates = ["utm_name", "name", "player_name", "player"];
  for (const key of candidates) {
    const value = sanitizePlayerName(queryParams.get(key) || "");
    if (value) {
      try { localStorage.setItem("spice_player_name", value); } catch {}
      return value;
    }
  }
  try {
    return sanitizePlayerName(localStorage.getItem("spice_player_name") || "");
  } catch {
    return "";
  }
}

export function getOrCreatePlayerToken() {
  const storageKey = "spice_player_token";
  const makeToken = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  };
  try {
    const existing = String(localStorage.getItem(storageKey) || "").trim();
    if (/^[a-z0-9_-]{12,64}$/i.test(existing)) return existing;
    const token = makeToken();
    localStorage.setItem(storageKey, token);
    return token;
  } catch {
    return makeToken();
  }
}

function hashString32(value) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function getPlayerAccentColor(team, playerId = "") {
  const fremenPalette = [0xffc05e, 0xf3d384, 0xffa26a, 0xd0d88a];
  const harkPalette = [0xff5c5c, 0xff7f6c, 0xd99880, 0xe58d6a];
  const palette = team === "fremen" ? fremenPalette : harkPalette;
  const idx = playerId ? (hashString32(playerId) % palette.length) : 0;
  return palette[idx];
}
