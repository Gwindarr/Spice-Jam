const { createServer } = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { Server } = require("socket.io");
const staticFiles = require("./static-files");

function createTransport(root, seed, worldTime) {
  // Report the revision of the running process, even if the release symlink moves.
  const revisionFile = path.join(root, "REVISION");
  const revision = fs.existsSync(revisionFile) ? fs.readFileSync(revisionFile, "utf8").trim() : "development";
  if (!/^(development|[a-f0-9]{40})$/.test(revision)) throw new Error("Invalid release revision");

  // The page asks for the map seed before it builds anything, so it builds the right desert first time.
  const serveFiles = staticFiles(root);
  const httpServer = createServer((req, res) => {
    if (req.url.split("?")[0] !== "/seed.js") return serveFiles(req, res);
    res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Spice-Revision": revision });
    // Establish the shared sky before the first frame, including time spent loading assets.
    res.end(`window.SPICE_SERVER_SEED = ${seed};\nwindow.SPICE_CLOCK = { time: ${worldTime()}, stamp: performance.now() / 1000 };`);
  });

  const io = new Server(httpServer, {
    maxHttpBufferSize: 8192,
    // Prefer WebSocket, fall back to polling
    transports: ["websocket", "polling"],
  });

  return { httpServer, io };
}

module.exports = { createTransport };
