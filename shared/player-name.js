// Both the browser and server apply the same display-name limits.
function sanitizePlayerName(raw) {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/\s+/g, " ")
    .replace(/[^\w .'-]/g, "")
    .trim()
    .slice(0, 24);
}

if (typeof module === "object" && module.exports) module.exports = sanitizePlayerName;
else globalThis.sanitizePlayerName = sanitizePlayerName;
