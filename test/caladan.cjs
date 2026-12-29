// A solo round trip through both Guild departure points in a real browser.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const staticFiles = require("../static-files");

async function checkCaladan() {
  const server = http.createServer(staticFiles(path.resolve(__dirname, "..")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const errors = [];
  let browser;
  try {
    const executablePath =
      process.env.CHROME_PATH ||
      (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
    browser = await chromium.launch({ executablePath });
    const makePage = async (options = {}) => {
      const page = await browser.newPage(options);
      // The full server generates this route. Match the Atlas test fixture.
      await page.route(base + "/seed.js", (route) =>
        route.fulfill({
          contentType: "text/javascript",
          body: "window.SPICE_SERVER_SEED = 0xabcdef;",
        })
      );
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });
      return page;
    };
    const page = await makePage();
    const atSea = () => page.waitForSelector("#caladan.running");
    const departurePoint = () =>
      page.evaluate(async () => {
        const { player } = await import("/client/main.js");
        return player.position.toArray();
      });
    async function jump() {
      await page.keyboard.down("e");
      await page.waitForSelector("#caladan.crossing");
      await page.keyboard.up("e");
      await atSea();
    }
    async function returnHome(from) {
      await page.keyboard.press("r");
      await page.waitForFunction(() => !document.body.classList.contains("caladan-active"));
      const to = await departurePoint();
      assert.ok(
        from.every((coordinate, i) => Math.abs(to[i] - coordinate) < 0.4),
        "Returned to departure point"
      );
    }

    await page.goto(base + "/?solo&atlas&seed=abcdef");
    await page.click('[data-region="Spaceport"]');
    await page.click(".land");
    await page.waitForSelector("#caladanGate");
    const port = await departurePoint();
    await jump();
    const stages = await page.evaluate(async () => {
      const { damageStage } = await import("/client/flight-damage.js");
      return [100, 76, 75, 51, 50, 26, 25, 1, 0].map((percent) =>
        damageStage((GameTuning.raptorHealth * percent) / 100)
      );
    });
    assert.deepEqual(stages, [0, 0, 1, 1, 2, 2, 3, 3, 0]);
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "The Needle");
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "Western Reach");
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    assert.doesNotMatch(await page.locator("[data-gauge]").textContent(), /HULL/, "Clean arch pass");
    // Aim at the western pillar of the same arch. Cruise damages the
    // Raptor, while a full-speed nose impact destroys it and clears input.
    for (const boost of [false, true]) {
      await page.keyboard.press("x");
      await page.evaluate(async () => {
        const { camera } = await import("/client/main.js");
        camera.rotation.y = 0.19;
      });
      if (boost) await page.keyboard.down("Shift");
      await page.keyboard.down("w");
      await page.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("HULL"));
      const readout = await page.locator("[data-gauge]").textContent();
      if (boost) {
        assert.match(readout, /HULL 0%/);
        const cause = await page.locator(".sea-loss").textContent();
        assert.match(cause, /Hit the Needle at \d+ m\/s · Hull 100% → 0%/);
        await page.waitForFunction(() => !document.querySelector("[data-gauge]").textContent.includes("HULL"));
        assert.equal(await page.locator(".sea-loss").textContent(), cause);
        assert.equal(await page.locator("[data-place]").textContent(), "Court Shoals");
        assert.match(await page.locator("[data-gauge]").textContent(), /RAPTOR.* 0 m\/s/);
        assert.equal(await page.locator("[data-gauge]").getAttribute("data-damage"), "0");
      } else {
        assert.match(readout, /HULL [1-9]\d?%/);
        assert.equal(await page.locator("[data-gauge]").getAttribute("data-damage"), "1");
      }
      await page.keyboard.up("w");
      await page.keyboard.up("Shift");
    }
    console.log("Clean arch pass, cruise impact, crash and recovery passed");
    await page.keyboard.press("x");
    await page.keyboard.down("Space");
    await page.waitForFunction(() => /1\d\d m alt/.test(document.querySelector("[data-gauge]").textContent));
    await page.keyboard.up("Space");
    await page.keyboard.down("w");
    await page.keyboard.down("Shift");
    await page.waitForFunction(() => /9\d m\/s/.test(document.querySelector("[data-gauge]").textContent));
    await page.keyboard.press("g");
    const fuel = page.locator("[data-fuel]");
    await page.waitForFunction(() => document.querySelector("[data-fuel]").textContent.includes("Engines off"));
    const level = await fuel.textContent();
    assert.match(level, /FUEL 9\d%/);
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "The Needle");
    assert.equal(await fuel.textContent(), level, "Gliding cuts fuel burn even with boost held");
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.keyboard.press("t");
    await page.waitForFunction(() => document.querySelector("[data-wind]").textContent.includes("Storm glide"));
    await page.keyboard.press("t");
    await page.keyboard.press("g");
    await page.waitForFunction(() => !document.querySelector("[data-fuel]").textContent.includes("Engines off"));
    console.log("Clear-weather glide, fuel cutoff and weather change passed");
    await page.keyboard.press("x");
    await page.keyboard.press("e");
    await page.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("DIVING"));
    await page.keyboard.down("c");
    await page.waitForFunction(() => /1\d m deep/.test(document.querySelector("[data-gauge]").textContent));
    await page.keyboard.up("c");
    await page.keyboard.press("e");
    await page.keyboard.press("t");
    await page.waitForFunction(() => document.querySelector(".sea-keys").textContent.includes("Clear skies"));
    assert.deepEqual(await departurePoint(), port, "Desert simulation advanced while away");
    await returnHome(port);
    console.log("Spaceport, arch traversal, dive, recall, weather and return passed");

    await page.evaluate(async () => {
      const { player } = await import("/client/main.js");
      const { x, y, z } = GameWorld.HEIGHLINER.navigatorPos;
      player.position.set(x, y, z + 16);
      player.userData.velocity.set(0, 0, 0);
    });
    await page.waitForSelector("#navigatorPrompt.show");
    const deck = await departurePoint();
    await jump();
    assert.match(await page.locator("[data-gauge]").textContent(), /GUILD LIGHTER.*1444 m alt/);
    assert.equal(await page.locator("[data-place]").textContent(), "Guild Heighliner");
    await returnHome(deck);
    console.log("Navigator round trip passed");

    await page.goto(base + "/?solo&caladan&harbour&seed=abcdef");
    await page.click("[data-start]");
    await atSea();
    const waitForAction = (label) =>
      page.waitForFunction((label) => document.querySelector('[data-action="KeyE"]').textContent === label, label);
    const gauge = (pattern) =>
      page.waitForFunction(
        (pattern) => RegExp(pattern).test(document.querySelector("[data-gauge]").textContent),
        pattern.source
      );
    await waitForAction("Board Guild Lighter");
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    // Reach the raised stairs beyond the gate, not just the location boundary.
    await gauge(/ON FOOT.*6[12] m alt/);
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    assert.equal(await page.locator("[data-place]").textContent(), "Headland Keep");
    console.log("Harbour start, causeway, castle gate and stairs passed");

    // Fly the approach from the normal sea spawn with enough clearance for the pad.
    await page.keyboard.press("x");
    await page.evaluate(async () => {
      const { camera } = await import("/client/main.js");
      camera.rotation.y = Math.atan2(225, 300);
    });
    await page.keyboard.down("Space");
    await gauge(/RAPTOR.*1[0-9]{2} m alt/);
    await page.keyboard.up("Space");
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await waitForAction("Land at spaceport");
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.keyboard.press("e");
    await waitForAction("Board Guild Lighter");
    await page.keyboard.press("e");
    await gauge(/GUILD LIGHTER/);
    await page.keyboard.press("e");
    await waitForAction("Board Guild Lighter");
    await page.keyboard.press("e");
    // A burn from the port levels off opposite the bay. Height alone
    // must never activate Guild passage.
    await page.keyboard.down("Shift");
    await page.keyboard.down("Space");
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "Stratosphere");
    await waitForAction("Face bay");
    await page.waitForFunction(
      () => / 0 m\/s.*1444 m alt/.test(document.querySelector("[data-gauge]").textContent),
      null,
      { timeout: 80000 }
    );
    await page.keyboard.up("Space");
    await page.keyboard.up("Shift");
    assert.equal(await page.locator("[data-place]").textContent(), "Caladan orbit");
    assert.match(await page.locator(".sea-waypoint").textContent(), /Heighliner/);
    await waitForAction("Face bay");
    await page.keyboard.down("w");
    await waitForAction("Passage to Arrakis");
    await page.keyboard.up("w");
    assert.equal(await page.locator("[data-place]").textContent(), "Guild Heighliner");
    await page.keyboard.press("e");
    await page.waitForFunction(() => !document.body.classList.contains("caladan-active"));
    assert.ok(
      await page.evaluate(async () => {
        const { flight, player } = await import("/client/main.js");
        const { x, y, z } = player.position;
        return flight.isLighter && flight.mode === "landed" && GameWorld.isOnHeighlinerDeck(x, y, z);
      }),
      "The Lighter arrives on the Arrakis Heighliner deck"
    );
    await page.keyboard.down("Space");
    await page.waitForSelector("#navigatorPrompt.show");
    await page.keyboard.up("Space");
    await jump();
    await gauge(/GUILD LIGHTER.*1444 m alt/);
    await page.keyboard.down("w");
    await page.waitForFunction(() => document.querySelector(".sea-hint").textContent.includes("descend to the pad"));
    await page.keyboard.up("w");
    await page.keyboard.down("c");
    await page.waitForFunction(() => / 64 m alt/.test(document.querySelector("[data-gauge]").textContent), null, {
      timeout: 100000,
    });
    await page.keyboard.up("c");
    await waitForAction("Dock");
    assert.doesNotMatch(await page.locator("[data-gauge]").textContent(), /HULL/);
    await page.keyboard.press("e");
    await waitForAction("Board Guild Lighter");
    console.log("Lighter ascent, bay approach, two-way orbital passage and safe landing passed");
    await page.goto(base + "/?solo&caladan&storm&seed=abcdef");
    await page.click("[data-swap]");
    await gauge(/DRAGONFLY/);
    await page.click("[data-start]");
    await atSea();
    await page.keyboard.press("g");
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await gauge(/DRAGONFLY.*78 m\/s/);
    assert.equal(await fuel.textContent(), "");
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.waitForFunction(() => document.querySelector("[data-wind]").textContent.includes("Hover locked"));
    await gauge(/DRAGONFLY.* 0 m\/s/);
    await page.goto(base + "/?solo&caladan&storm&seed=abcdef");
    await page.click("[data-start]");
    await atSea();
    await page.keyboard.press("g");
    await page.waitForFunction(() => document.querySelector("[data-wind]").textContent.includes("Storm glide"));
    await gauge(/RAPTOR.*4[0-9] m\/s/);
    await page.keyboard.press("g");
    await gauge(/RAPTOR.* 0 m\/s/);
    console.log("Dragonfly selection, boost, hover lock and Raptor storm glide passed");

    await page.goto(base + "/?solo&caladan&patrol&seed=abcdef");
    await page.waitForSelector("#caladan.on-patrol");
    const results = await page.evaluate(async () => {
      const { Vector3, Scene } = await import("three");
      const { createIntercept, escapeRoute, raids } = await import("/client/caladan-patrol.js");
      const { buildIslands } = await import("/client/caladan-islands.js");
      const islands = buildIslands(new Scene(), false);
      return Object.keys(raids).map((kind) => {
        const route = escapeRoute(kind);
        const pilot = new Vector3();
        let wall = -10;
        const water = { ground: () => wall };
        const run = createIntercept(route, water, kind);
        if (kind !== "air") {
          for (let i = 0; i <= 400; i++) {
            const { x, z } = route.getPointAt(i / 400);
            for (let a = 0; a < 6.28; a += 0.45) {
              if (islands.ground(x + 11 * Math.sin(a), z + 11 * Math.cos(a), 2) >= -2)
                throw Error(kind + " grounded");
            }
          }
        }
        for (let i = 0; i < 240; i++) {
          pilot.copy(run.position);
          pilot.z += 40;
          run.update(1 / 60, pilot, false);
        }
        const passive = run.recover();
        const miss = run.strike(pilot);
        const shots = raids[kind].hits;
        for (let i = 0; i < shots; i++) run.strike(run.position);
        wall = 120;
        run.update(0, pilot, false);
        const blocked = run.recover();
        wall = -10;
        run.update(0, pilot, false);
        const recovered = run.recover();
        const crashed = createIntercept(route, water, kind);
        crashed.update(0, pilot, true);
        const timeout = createIntercept(route, water, kind);
        timeout.update(timeout.duration, pilot, false);
        return [passive, miss, blocked, recovered, run.result, crashed.result, timeout.result];
      });
    });
    assert.equal(results.length, 3);
    for (const result of results)
      assert.deepEqual(result, [false, false, false, true, "Cargo recovered", "Patrol lost", "Raider escaped"]);
    // E leaves a pursuit in place. It must not refill the tank or reset altitude.
    await page.click("[data-start]");
    await atSea();
    await page.keyboard.down("Space");
    await gauge(/1[0-9]{2} m alt/);
    await page.keyboard.up("Space");
    await page.keyboard.press("e");
    await page.waitForSelector("#caladan.running:not(.on-patrol)");
    await gauge(/1[0-9]{2} m alt/);
    await page.goto(base + "/?solo&caladan&boat&patrol=skiff&seed=abcdef");
    await page.click("[data-start]");
    await atSea();
    await gauge(/PATROL BOAT/);
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await page.waitForSelector(".sea-sight.tracking");
    await page.mouse.down();
    await waitForAction("Recover cargo");
    await page.mouse.up();
    // Stay on boost. The launch should brake alongside the disabled skiff.
    await page.waitForFunction(() => parseInt(document.querySelector(".patrol-target span").textContent, 10) <= 25);
    await gauge(/BOAT\s+\/\s+[0-5] m\/s/);
    assert.ok(parseInt(await page.locator(".patrol-target span").textContent(), 10) >= 21);
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.keyboard.press("e");
    await page.waitForSelector(".patrol.finished.won");
    await page.keyboard.press("e");
    await page.waitForSelector("#caladan.running:not(.on-patrol)");
    await gauge(/PATROL BOAT/);
    assert.notEqual(await page.locator("[data-place]").textContent(), "Court Shoals");
    await page.keyboard.press("e");
    await gauge(/DIVING/);
    await page.keyboard.press("b");
    await gauge(/PATROL BOAT/);
    console.log("Sea lanes, three pirate types, shooting, salvage, boat recall and leaving in place passed");
    await page.close();

    const touch = await makePage({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
    await touch.goto(base + "/?solo&caladan&seed=abcdef");
    await touch.tap("[data-start]");
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("DIVING"));
    await touch.tap('[data-action="KeyR"]');
    await touch.waitForSelector("#caladanGate");
    await touch.goto(base + "/?solo&caladan&harbour&seed=abcdef");
    await touch.tap("[data-start]");
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("GUILD LIGHTER"));
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("ON FOOT"));
    await touch.tap('[data-action="KeyB"]');
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("PATROL BOAT"));
    await touch.waitForSelector('[data-hold="KeyF"]');
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("DIVING"));
    await touch.goto(base + "/?solo&caladan&harbour&seed=abcdef");
    await touch.tap("[data-patrol]");
    await touch.waitForSelector("#caladan.running .patrol");
    await touch.tap('[data-action="KeyX"]');
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForSelector("#caladan.running:not(.on-patrol)");
    await touch.tap('[data-action="KeyT"]');
    await touch.tap('[data-action="KeyG"]');
    await touch.waitForFunction(() => document.querySelector("[data-wind]").textContent.includes("Storm glide"));
    await touch.close();
    console.log("Touch launch, dive, return, boarding, docking and pursuit passed");
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}
checkCaladan().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
