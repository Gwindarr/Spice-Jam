// Caladan as part of the main game: the same character on foot there, and the
// Guild's destination list between the two Heighliners. Solo, in a real browser.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const staticFiles = require("../server/static-files");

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
      await page.waitForFunction(async () =>
        (await import("/client/main.js")).controls.isLocked && document.activeElement !== document.querySelector("#overlayCta")
      );
    };
    const read = () =>
      page.evaluate(async () => {
        const { player, flight, scene, camera } = await import("/client/main.js");
        const { CALADAN, onCaladan, caladanGround } = await import("/client/world/planets.js");
        const { x, y, z } = player.position;
        return {
          x, y, z, overseas: onCaladan(x, z), mist: Boolean(scene.fog.isFogExp2), shown: player.visible,
          swimming: player.userData.swimming, boot: player.userData.legRig.legs[0].ankle.z,
          cameraY: camera.position.y, grounded: player.userData.grounded, sea: caladanGround(x, z, y) < CALADAN.waterline, waterline: CALADAN.waterline,
          lighter: flight.isLighter, mode: flight.mode, speed: flight.speed, deck: GameWorld.isOnHeighlinerDeck(x, y, z),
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
    await until("boots move on deck", (s) => s.grounded && Math.abs(s.boot - ashore.boot) > .15);
    const afloat = await until("floats in the lagoon", (s) => s.sea && s.swimming && !s.grounded);
    assert.ok(afloat.cameraY > 0 && Math.abs(afloat.y - afloat.waterline) < 2);
    assert.match(await page.locator("#hudStatus").textContent(), /lit steps beside the skiff/);
    await page.waitForTimeout(2000);
    const swum = await read();
    await page.keyboard.up("w");
    const pace = Math.hypot(swum.x - afloat.x, swum.z - afloat.z) / 2;
    assert.ok(pace > 2 && pace < 9, "Swims at " + pace.toFixed(1) + " m/s");
    console.log("Caladan on foot: deck, third-person character and swimming passed");

    // Exercise the actual walking code at a fixed frame rate so a slow browser
    // can't run past the top of the stairs while waiting for a key release.
    const crossing = await page.evaluate(async () => {
      const { player, camera } = await import("/client/main.js");
      const { keyState } = await import("/client/state.js");
      const { updateMovement } = await import("/client/player/movement.js");
      const { CALADAN, caladanFooting } = await import("/client/world/planets.js");
      const { hideout } = await import("/client/world/caladan/caladan-hideout.js");
      const x = CALADAN.x + hideout.x, z = CALADAN.z + hideout.z;
      const p = player.position;
      function stand(u, v) {
        p.set(x + u, caladanFooting(x + u, z + v), z + v);
        player.userData.velocity.set(0, 0, 0);
        player.userData.grounded = true;
        camera.rotation.set(0, 0, 0, "YXZ");
      }
      function walk(key, done) {
        keyState[key] = true;
        for (let i = 0; i < 180 && !done(); i++) updateMovement(1 / 30);
        keyState[key] = false;
        player.userData.velocity.set(0, 0, 0);
        updateMovement(1 / 30);
        return { reached: done(), height: p.y };
      }
      stand(18, -59.5);
      const board = walk("KeyA", () => p.x <= x - 6);
      const pier = walk("KeyD", () => p.x >= x + 16);
      const exits = [-1, 1].map(side => {
        stand(-1, -59.5 + side * 20);
        const start = p.y;
        const climb = walk(side > 0 ? "KeyW" : "KeyS", () => (p.z - z + 59.5) * side <= 1);
        const dry = walk("KeyD", () => p.x >= x + 16);
        return { start, climb, dry };
      });
      return { board, pier, exits };
    });
    assert.ok(crossing.board.reached && crossing.board.height > 2.5 && crossing.board.height < 3, JSON.stringify(crossing));
    assert.deepEqual(crossing.pier, { reached: true, height: 7 });
    for (const exit of crossing.exits) {
      assert.equal(exit.start, afloat.waterline);
      assert.deepEqual(exit.climb, { reached: true, height: 2.8 });
      assert.deepEqual(exit.dry, crossing.pier);
    }
    console.log("Walked onto the moored skiff, back to the pier and out of the water from both ends");

    // The test-site Admin shortcut should use the same character and camera.
    await page.evaluate(() => document.exitPointerLock());
    await page.click("#adminToggle");
    await page.locator("#adminPanel").getByRole("button", { name: "Caladan", exact: true }).click();
    await page.waitForURL(/\?solo&planet=caladan&seed=abcdef$/);
    await page.locator("#overlayCta").click();
    await until("admin arrives on foot", s => s.overseas && s.shown && s.grounded && s.mist);
    assert.equal(await page.locator("#caladan").count(), 0);
    console.log("Admin starts third-person Caladan");
    await page.evaluate(require("./caladan-shore.cjs"));
    console.log("Harbour plunge, surface camera and climb-out passed");

    // From the Arrakis Heighliner the Guild offers a list. Nothing happens until one is chosen.
    await start("");
    const ship = await page.evaluate(async () => {
      const { flight, camera } = await import("/client/main.js");
      flight.boarded("fremen-lighter");
      camera.rotation.set(0, Math.PI, 0, "YXZ");
      return GameWorld.HEIGHLINER;
    });
    await page.keyboard.down("Space");
    // Leave room for inertia after releasing the climb and forward keys.
    await until("ascends from the base", s => s.y >= ship.deckY, 120000);
    await page.keyboard.up("Space");
    await page.keyboard.down("w");
    await until("lines up with the bay", s => s.z >= ship.z + ship.bay.z - 29, 60000);
    await page.keyboard.up("w");
    await until("stops outside the ship", s => s.speed < 1);
    await tap("e");
    assert.equal((await read()).menu, "", "Reaching orbit alone cannot open the destination list");
    await page.evaluate(async () => (await import("/client/main.js")).camera.rotation.set(0, -Math.PI / 2, 0, "YXZ"));
    await page.waitForFunction(async () => Math.abs((await import("/client/main.js")).flight.pilot.yaw - Math.PI / 2) < 0.01);
    await page.keyboard.down("w");
    await until("flies through the bay into the hold", s => /CHOOSE A DESTINATION/.test(s.menu), 60000);
    await page.keyboard.up("w");
    await until("hovers inside", s => s.speed < 1);
    console.log("Flew from the Fremen base into the Heighliner, no destination menu outside the hold");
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
