// Caladan as part of the main game: the same character on foot there, and the
// Guild's destination list between the two Heighliners. Solo, in a real browser.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const staticFiles = require("../static-files");

(async () => {
  const server = http.createServer(staticFiles(path.resolve(__dirname, "..")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const executablePath =
    process.env.CHROME_PATH ||
    (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
  const browser = await chromium.launch({ executablePath });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 650 } });
    page.on("pageerror", (error) => errors.push(error.message));
    const start = async (query) => {
      await page.goto(base + "/?solo&seed=abcdef" + query);
      await page.locator("#overlayCta").click();
      await page.waitForFunction(async () => (await import("/client/main.js")).controls.isLocked);
    };
    const read = () =>
      page.evaluate(async () => {
        const { player, flight, scene } = await import("/client/main.js");
        const { CALADAN, onCaladan, caladanGround } = await import("/client/planets.js");
        const { x, y, z } = player.position;
        return {
          x, y, z, overseas: onCaladan(x, z), mist: Boolean(scene.fog.isFogExp2), shown: player.visible,
          grounded: player.userData.grounded, sea: caladanGround(x, z, y) < CALADAN.waterline, waterline: CALADAN.waterline,
          lighter: flight.isLighter, mode: flight.mode, deck: GameWorld.isOnHeighlinerDeck(x, y, z),
          menu: document.querySelector("#foldMenu").innerText,
        };
      });
    const until = async (what, test, timeout = 30000) => {
      const end = Date.now() + timeout;
      for (;;) {
        const now = await read();
        if (test(now)) return now;
        assert.ok(Date.now() < end, what + ": " + JSON.stringify(now));
        await page.waitForTimeout(100);
      }
    };
    const tap = async (key) => {
      await page.keyboard.down(key);
      await page.waitForTimeout(150);
      await page.keyboard.up(key);
    };

    // On foot at the smugglers' deck: the game's own character, standing on timber under Caladan's sky.
    await start("&planet=caladan&at=hideout");
    const ashore = await until("stands on the deck", (s) => s.overseas && s.mist && s.grounded);
    assert.ok(ashore.shown && !ashore.sea && ashore.y > 6, "Third-person character on the deck");
    // Off the edge the sea carries them, and swimming is slower than running.
    await page.keyboard.down("w");
    const afloat = await until("floats in the lagoon", (s) => s.sea && Math.abs(s.y - s.waterline) < 0.01);
    await page.waitForTimeout(2000);
    const swum = await read();
    await page.keyboard.up("w");
    const pace = Math.hypot(swum.x - afloat.x, swum.z - afloat.z) / 2;
    assert.ok(pace > 2 && pace < 9, "Swims at " + pace.toFixed(1) + " m/s");
    console.log("Caladan on foot: deck, third-person character and swimming passed");

    // From the Arrakis Heighliner the Guild offers a list. Nothing happens until one is chosen.
    await start("");
    await page.evaluate(async () => (await import("/client/main.js")).flight.arriveByLighter());
    await page.keyboard.down("Space");
    await until("lifts off the deck", (s) => s.mode === "hover" && /CHOOSE A DESTINATION/.test(s.menu));
    await page.keyboard.up("Space");
    await tap("e");
    const offered = await until("lists destinations", (s) => /FOLD SPACE TO/.test(s.menu));
    assert.match(offered.menu, /POLAR SINK[\s\S]*CALADAN/);
    assert.doesNotMatch(offered.menu, /ARRAKEEN ORBIT/, "The sector you are in is not offered");
    await tap("e");
    await until("E leaves the list without folding", (s) => /CHOOSE A DESTINATION/.test(s.menu) && !s.overseas);
    // Another sector of Arrakis, by number.
    await tap("e");
    await until("lists destinations again", (s) => /FOLD SPACE TO/.test(s.menu));
    await tap("1");
    await page.waitForFunction(() => /POLAR SINK/.test(document.querySelector("#foldspaceBanner").textContent));
    assert.equal((await read()).overseas, false);
    // Then Caladan: the Lighter comes out hovering in the hold of the Heighliner over the spaceport.
    await until("the Navigator is ready again", (s) => /CHOOSE A DESTINATION/.test(s.menu));
    await tap("e");
    const again = await until("lists destinations", (s) => /FOLD SPACE TO/.test(s.menu));
    assert.match(again.menu, /ARRAKEEN ORBIT/, "The sector left behind is offered now");
    await tap((again.menu.match(/(\d)\s*CALADAN/) || [])[1]);
    const arrived = await until("arrives over Caladan", (s) => s.overseas && s.lighter && s.mode !== "landed");
    assert.ok(arrived.y > 1300 && arrived.mist);
    // The only way offered from there is home, and it lands on the Arrakis deck.
    const home = await until("is offered the way back", (s) => /CHOOSE A DESTINATION/.test(s.menu));
    assert.ok(home.overseas);
    await tap("e");
    const back = await until("lists Arrakis", (s) => /FOLD SPACE TO/.test(s.menu));
    assert.match(back.menu, /1\s*ARRAKIS/);
    assert.doesNotMatch(back.menu, /CALADAN/);
    await tap("1");
    const returned = await until("returns to Arrakis", (s) => !s.overseas && s.lighter);
    assert.ok(returned.deck && !returned.mist, "Back on the Arrakis Heighliner's deck under the desert sky");
    console.log("Guild destination list: stay, sector fold, Caladan and return passed");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
