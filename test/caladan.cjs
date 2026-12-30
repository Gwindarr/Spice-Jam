// A solo round trip through both Guild departure points in a real browser.
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const staticFiles = require("../static-files");

async function checkConvoy(page, base) {
  await page.goto(base + "/?solo&caladan&boat&convoy&seed=abcdef");
  await page.waitForSelector("#caladan.on-patrol");
  const outcomes = await page.evaluate(async () => {
    const { Scene } = await import("three");
    const { createConvoyRun } = await import("/client/caladan-convoy-run.js");
    const { escapeRoute } = await import("/client/caladan-routes.js");
    const { buildIslands } = await import("/client/caladan-islands.js");
    const islands = buildIslands(new Scene(), true);
    const route = escapeRoute("corsair");
    const simulate = (plan, hz) => {
      const run = createConvoyRun(
        route,
        () => {},
        () => 0.4
      );
      const far = route.getPointAt(0.95);
      for (let frame = 0; !run.result && frame < 74 * hz; frame++) {
        run.update(1 / hz, plan === "crash", frame / hz, 0);
        for (const vessel of [...run.ships, ...run.skiffs]) {
          if (!vessel.hp) continue;
          const { x, z } = vessel.position;
          if (islands.ground(x, z, 2) >= -1.6) throw Error("Grounded in North Sound");
        }
        for (const s of run.skiffs) {
          if (plan === "guns" || (plan === "saveTern" && s.target === run.ships[0])) {
            if (s.hp && !s.fired && s.along - s.target.along < 270) run.strike(s.position);
          }
          if (plan === "torpedoes" && s.torpedo.hp) run.strike(s.torpedo.position);
          if (plan === "far") run.pulse(far);
        }
      }
      const elapsed = run.time;
      run.update(1, true, elapsed, 0);
      if (elapsed !== run.time || !run.result) throw Error("Escort did not finish");
      return [run.result, run.kills, run.intercepts];
    };
    const run = createConvoyRun(
      route,
      () => {},
      () => 0.4
    );
    for (let i = 0; i < 23 * 30; i++) run.update(1 / 30, false, i / 30, 0);
    const point = run.lead.position;
    run.pulse(point);
    const charge = run.cooldown;
    run.update(0, false, 100, 0);
    if (!charge || run.cooldown !== charge || run.intercepts !== 2) throw Error("Double save or pause failed");
    for (let i = 0; i < 9 * 30; i++) {
      run.update(1 / 30, false, 23 + i / 30, 0);
      run.pulse(point);
    }
    if (run.intercepts !== 2) throw Error("Pulse ignored cooldown");
    return [
      simulate("far", 20),
      simulate("crash", 30),
      simulate("guns", 30),
      simulate("saveTern", 60),
      simulate("torpedoes", 20),
    ];
  });
  assert.deepEqual(outcomes, [
    ["Convoy lost", 0, 0],
    ["Escort lost", 0, 0],
    ["Both ships safe", 13, 0],
    ["Tern saved", 10, 0],
    ["Both ships safe", 0, 13],
  ]);
  await page.click("[data-start]");
  await page.waitForSelector("#caladan.running .convoy");
  await page.keyboard.down("w");
  await page.waitForSelector(".convoy .ready");
  await page.keyboard.press("v");
  await page.keyboard.up("w");
  await page.waitForFunction(() => document.querySelector(".convoy-log").textContent === "Torpedo stopped");
  await page.keyboard.press("x");
  await page.waitForFunction(() => parseInt(document.querySelector(".convoy time").textContent) > 2050);
  await page.keyboard.press("e");
  await page.waitForSelector("#caladan.running:not(.on-patrol)");
  assert.equal(await page.locator("[data-place]").textContent(), "North Sound");
  assert.equal(await page.locator(".convoy").isVisible(), false);
  console.log("Convoy escort, torpedo defence, partial rescue, retry and free roam passed");
}

// The hideout must be closed to the sea except through its gap, open from
// above, and usable as a start on foot, by boat and by thopter.
async function checkHideout(page, base) {
  await page.goto(base + "/?solo&caladan&hideout&seed=abcdef");
  await page.waitForSelector("#caladan");
  const site = await page.evaluate(async () => {
    const { Scene } = await import("three");
    const { buildIslands } = await import("/client/caladan-islands.js");
    const { hideout } = await import("/client/caladan-hideout.js");
    const islands = buildIslands(new Scene(), true);
    const { x, z, ring, screen } = hideout;
    const { berth, pad, deck } = islands.cove;
    const afloat = (u, v) => islands.ground(u, v, 2) < -1.6;
    // A boat is 7 m wide. Sail from the pier head out of the gap, then round either end of the screen.
    const lane = (points) => {
      for (let i = 1; i < points.length; i++) {
        const [ax, az] = points[i - 1], [bx, bz] = points[i];
        const length = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s <= length; s += 4)
          for (const side of [-8, 0, 8]) {
            const u = ax + ((bx - ax) * s) / length + ((bz - az) * side) / length;
            const v = az + ((bz - az) * s) / length - ((bx - ax) * side) / length;
            if (!afloat(u, v)) return false;
          }
      }
      return true;
    };
    const gap = [x, z + ring + 70];
    const routes = [-1, 1].map((side) =>
      lane([[berth.x, berth.z], [x, z + ring - 60], gap, [x + side * 330, z + ring + screen], [x + side * 330, z + ring + screen + 260]])
    );
    // Everywhere else the ring is rock, and the screen stands in front of the gap.
    let sealed = true;
    for (let a = 0.75; a < Math.PI * 2 - 0.75; a += 0.02)
      if (afloat(x + ring * Math.sin(a), z + ring * Math.cos(a))) sealed = false;
    return {
      routes, sealed, screened: !afloat(x, z + ring + screen), deck,
      pad: islands.ground(pad.x, pad.z, 200), lagoon: afloat(x, z), roof: islands.roof(pad.x, pad.z),
    };
  });
  assert.deepEqual(site.routes, [true, true], "A boat can leave round either end of the screening rock");
  assert.ok(site.sealed && site.screened && site.lagoon);
  assert.equal(site.pad, site.deck, "The landing deck is level");
  assert.equal(site.roof, Infinity, "Nothing overhangs the landing deck");
  await page.click("[data-start]");
  await page.waitForSelector("#caladan.running");
  const gauge = (pattern) =>
    page.waitForFunction((source) => new RegExp(source).test(document.querySelector("[data-gauge]").textContent), pattern.source);
  assert.equal(await page.locator("[data-place]").textContent(), "Smugglers' Cove");
  await gauge(/ON FOOT/);
  await page.keyboard.press("b");
  await gauge(/PATROL BOAT/);
  await page.keyboard.down("w");
  await gauge(/PATROL BOAT.*[3-4]\d m\/s/);
  await page.keyboard.up("w");
  assert.doesNotMatch(await page.locator("[data-gauge]").textContent(), /HULL/, "Casting off clears the pier");
  // X returns to the deck. From there the thopter can be called and landed again.
  await page.keyboard.press("x");
  await gauge(/ON FOOT/);
  await page.keyboard.press("e");
  await gauge(/RAPTOR/);
  await page.keyboard.down("Space");
  await gauge(/RAPTOR.*[4-9]\d m alt/);
  await page.keyboard.up("Space");
  assert.equal(await page.locator("[data-place]").textContent(), "Smugglers' Cove");
  await page.keyboard.press("e");
  await gauge(/ON FOOT/);
  console.log("Smugglers' Cove sea gap, screen, landing deck, boat and thopter starts passed");
}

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
    const bayHeight = await page.evaluate(() => {
      const { deckY, bay } = GameWorld.HEIGHLINER;
      return Math.round(deckY + bay.height / 2);
    });
    const lighterInBay = new RegExp("GUILD LIGHTER.*" + bayHeight + " m alt");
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
    console.log("Light-rain glide, fuel cutoff and weather change passed");
    await page.keyboard.press("x");
    await page.keyboard.press("e");
    await page.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("DIVING"));
    await page.keyboard.down("c");
    await page.waitForFunction(() => /1\d m deep/.test(document.querySelector("[data-gauge]").textContent));
    await page.keyboard.up("c");
    await page.keyboard.press("e");
    await page.keyboard.press("t");
    await page.waitForFunction(() => document.querySelector(".sea-keys").textContent.includes("Light rain"));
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
    assert.match(await page.locator("[data-gauge]").textContent(), lighterInBay);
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
      height => new RegExp(" 0 m/s.*" + height + " m alt").test(document.querySelector("[data-gauge]").textContent),
      bayHeight,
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
    await gauge(lighterInBay);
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
    // Same as an Arrakis pad launch. Shift alone engages the jets.
    await page.keyboard.down("Shift");
    await gauge(/DRAGONFLY.*88 m\/s/);
    assert.match(await fuel.textContent(), /FUEL .*Boost/);
    await page.keyboard.up("Shift");
    await page.keyboard.down("s");
    await gauge(/DRAGONFLY.* 0 m\/s/);
    await page.keyboard.up("s");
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
      const { createIntercept, createCounterfire, escapeRoute, raids } = await import("/client/caladan-patrol.js");
      const { buildIslands, sailingRadius } = await import("/client/caladan-islands.js");
      const islands = buildIslands(new Scene(), false);
      const { westernSound } = await import("/client/caladan-coast.js");
      const { createBoat } = await import("/client/caladan-boats.js");
      const { swellHeight } = await import("/client/caladan-sea.js");
      for (const sound of [westernSound(), westernSound(true)]) {
        if (sailingRadius < 9000 || sound.getLength() < 7000) throw Error("Outer coast too small");
        const boat = createBoat("patrol");
        const steps = Math.ceil((sound.getLength() * 30) / 65);
        let jumps = 0,
          landings = 0;
        for (let i = 0; i <= steps; i++) {
          const p = sound.getPointAt(i / steps);
          const dir = sound.getTangentAt(i / steps);
          if (p.length() < 4600 || p.length() > sailingRadius - 100) throw Error("Sound outside outer waters");
          for (const offset of [-24, 0, 24]) {
            if (islands.ground(p.x - dir.z * offset, p.z + dir.x * offset, 2) > -2)
              throw Error("West Sound channel obstructed");
          }
          const flying = boat.airborne;
          boat.update(i ? 1 / 30 : 0, i / 30, 0, p, Math.atan2(dir.x, dir.z), 65);
          if (!flying && boat.airborne) jumps++;
          if (flying && !boat.airborne) landings++;
          if (!(boat.height >= swellHeight(p.x, p.z, i / 30, 0))) throw Error("Hull sank below swell");
        }
        if (jumps < 2 || landings < 2) throw Error("Missing wave launches or landings");
      }
      if (swellHeight(3100, 1720, 1, 1) !== 0) throw Error("Ocean swells reached patrols");
      // Test steady flight, breaking course after the warning and cover after launch.
      for (const mode of ["straight", "turn", "cover"]) {
        const source = new Vector3(0, 4, 0),
          pilot = new Vector3(0, 3, 270),
          velocity = new Vector3(0, 0, -55);
        let cover = false;
        const gun = createCounterfire(raids.skiff, { ground: (x, z) => (cover && z > 80 && z < 120 ? 90 : -10) });
        gun.update(1 / 60, source, pilot, velocity, true);
        if (gun.incoming) throw Error("Pirate aimed through smoke");
        gun.update(1 / 60, source, pilot, velocity);
        if (!gun.incoming || gun.flying) throw Error("Missing return fire warning");
        let hit = false;
        for (let i = 0; i < 120; i++) {
          if (mode === "turn" && i === 24) velocity.x = 35;
          if (mode === "cover" && gun.flying) cover = true;
          pilot.addScaledVector(velocity, 1 / 60);
          if (gun.update(1 / 60, source, pilot, velocity, true)) hit = true;
        }
        if (hit !== (mode === "straight")) throw Error("Unexpected return fire result " + mode);
      }
      return Object.keys(raids).map((kind) => {
        const route = escapeRoute(kind);
        const pilot = new Vector3();
        let wall = -10;
        const water = { ground: () => wall };
        const run = createIntercept(route, water, kind);
        // The air raider must also be reachable with a patrol boat.
        if (route.getLength() < 4000) throw Error("Short escape route");
        for (const { x, z } of route.getSpacedPoints(900)) {
          const r = Math.hypot(x, z);
          if (r < 2300 || r > sailingRadius - 80) throw Error(kind + " outside new patrol area");
          for (let a = 0; a < 6.28; a += 0.35) {
            const width = raids[kind].weave + 14;
            if (islands.ground(x + width * Math.sin(a), z + width * Math.cos(a), 2) >= -2)
              throw Error(kind + " grounded");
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
        const firstBurst = Math.ceil(shots / 3);
        for (let i = 0; i < firstBurst; i++) run.strike(run.position);
        run.update(0.15, pilot, false);
        if (!run.obscured(pilot)) throw Error("Missing smoke screen");
        for (let i = firstBurst; i < shots; i++) run.strike(run.position);
        wall = 120;
        run.update(0, pilot, false);
        const blocked = run.recover();
        wall = -10;
        run.update(0, pilot, false);
        const recovered = run.recover();
        const crashed = createIntercept(route, water, kind);
        crashed.update(0, pilot, true);
        const timeout = createIntercept(route, water, kind);
        timeout.update(timeout.escapeDistance / timeout.speed + 1, pilot, false);
        return [passive, miss, blocked, recovered, run.result, crashed.result, timeout.result];
      });
    });
    assert.equal(results.length, 3);
    for (const result of results)
      assert.deepEqual(result, [false, false, false, true, "Cargo recovered", "Patrol lost", "Raider escaped"]);
    await page.click("[data-start]");
    await atSea();
    const view = () => page.evaluate(async () => {
      const { camera } = await import("/client/main.js");
      return [camera.rotation.x, camera.rotation.y];
    });
    const levelView = await view();
    // Only explicit free look should decouple the sight from flight.
    await page.mouse.down({ button: "right" });
    await page.evaluate(async () => {
      const { camera } = await import("/client/main.js");
      camera.rotation.y += 0.75;
      camera.rotation.x = -0.55;
    });
    await page.keyboard.down("w");
    await page.waitForFunction(() => parseFloat(document.querySelector(".patrol time").textContent) > 1.6);
    await page.keyboard.up("w");
    const bearing = await page
      .locator(".sea-course")
      .evaluate((node) => parseFloat(node.style.getPropertyValue("--bearing")));
    assert.ok(Math.abs(bearing - 0.75) < 0.01);
    assert.match(await page.locator("[data-gauge]").textContent(), /41 m alt/);
    await page.mouse.down();
    await page.waitForFunction(
      () => parseFloat(document.querySelector(".sea-sight").style.getPropertyValue("--heat")) > 0
    );
    await page.mouse.up({ button: "right" });
    await page.waitForSelector(".sea-course", { state: "hidden" });
    assert.deepEqual(await view(), levelView);
    await page.mouse.up();
    // Starting from rest, D alone must move the aircraft without turning it.
    await gauge(/RAPTOR.* 0 m\/s/);
    await page.keyboard.down("d");
    await gauge(/RAPTOR.*23 m\/s/);
    await page.keyboard.up("d");
    assert.deepEqual(await view(), levelView);
    // E leaves a pursuit in place. It must not refill the tank or reset altitude.
    await page.keyboard.down("Space");
    await gauge(/1[0-9]{2} m alt/);
    await page.keyboard.up("Space");
    await page.keyboard.press("e");
    await page.waitForSelector("#caladan.running:not(.on-patrol)");
    await gauge(/1[0-9]{2} m alt/);
    await page.goto(base + "/?solo&caladan&dragonfly&convoy&seed=abcdef");
    await page.click("[data-start]");
    await page.waitForSelector("#caladan.running .convoy");
    await page.keyboard.down("w");
    await gauge(/DRAGONFLY.*49 m\/s.*41 m alt/);
    await page.evaluate(async () => {
      const { camera } = await import("/client/main.js");
      camera.rotation.y += 0.4;
      camera.rotation.x = 0.25;
    });
    const climb = await view();
    await gauge(/DRAGONFLY.*[7-9][0-9] m alt/);
    await page.keyboard.up("w");
    assert.deepEqual(await view(), climb);
    await page.keyboard.press("e");
    await page.waitForSelector("#caladan.running:not(.on-patrol)");
    assert.deepEqual(await view(), climb);
    console.log("Thopter strafe, free look, firing, convoy cruise and mouse climb passed");
    await page.goto(base + "/?solo&caladan&boat&patrol=skiff&seed=abcdef");
    await page.click("[data-start]");
    await atSea();
    await gauge(/PATROL BOAT/);
    // Cut inside the first headland, steer the helm from the course arrow,
    // and separately aim the camera at the predicted intercept.
    await page.evaluate(async () => {
      const { camera } = await import("/client/main.js");
      const marker = document.querySelector(".patrol-target");
      const clock = document.querySelector(".patrol time");
      const lead = document.querySelector(".sea-lead");
      const course = document.querySelector(".sea-course");
      let rudder = 0;
      function setTurn(next) {
        if (rudder === next) return;
        const press = (state, dir) =>
          window.dispatchEvent(new KeyboardEvent(state, { code: dir > 0 ? "KeyD" : "KeyA" }));
        if (rudder) press("keyup", rudder);
        if (next) press("keydown", next);
        rudder = next;
      }
      function steer() {
        if (marker.hidden || !document.querySelector("#caladan.on-patrol")) {
          setTurn(0);
          return;
        }
        if (parseFloat(clock.textContent) > 12 || clock.textContent === "STOPPED") {
          const aspect = innerWidth / innerHeight;
          const angle = (element, key, scale) => Math.atan((parseFloat(element.style[key]) / 50 - 1) * scale * 0.625);
          const offset = parseFloat(course.style.getPropertyValue("--bearing"));
          const difference = angle(marker, "left", aspect) - offset;
          setTurn(Math.abs(difference) > 0.1 ? Math.sign(difference) : 0);
          const focus = lead.hidden ? marker : lead;
          camera.rotation.y -= angle(focus, "left", aspect);
          camera.rotation.x -= angle(focus, "top", 1);
        }
        requestAnimationFrame(steer);
      }
      steer();
    });
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await page.waitForSelector(".patrol-threat:not([hidden])", { timeout: 60000 });
    await page.waitForSelector(".sea-sight.tracking", { timeout: 60000 });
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
    assert.equal(await page.evaluate(() => localStorage.getItem("caladan.shipping.skiff")), "open");
    await page.keyboard.press("e");
    await page.waitForSelector("#caladan.running:not(.on-patrol)");
    await gauge(/PATROL BOAT/);
    assert.equal(await page.locator("[data-place]").textContent(), "East Narrows");
    await page.waitForSelector(".sea-waypoint:not([hidden])");
    assert.match(await page.locator(".sea-waypoint span").textContent(), /Supply ship/);
    await page.keyboard.press("e");
    await gauge(/DIVING/);
    await page.keyboard.press("b");
    await gauge(/PATROL BOAT/);
    await page.goto(base + "/?solo&caladan&boat&seed=abcdef");
    await page.waitForSelector("[data-deploy]");
    assert.match(await page.locator("[data-deploy]").textContent(), /East Narrows/);
    await page.click("[data-raid]");
    await page.waitForSelector("[data-deploy]", { state: "hidden" });
    await page.click("[data-raid]");
    await page.click("[data-raid]");
    await page.click("[data-deploy]");
    await atSea();
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "East Narrows");
    await gauge(/PATROL BOAT/);
    console.log("Sea lanes, three pirate types, shooting, salvage, boat recall and leaving in place passed");
    await page.goto(base + "/?solo&caladan&boat&seed=abcdef");
    await page.click("[data-west]");
    await atSea();
    await page.waitForFunction(() => document.querySelector("[data-place]").textContent === "West Sound");
    await page.keyboard.down("Shift");
    await page.keyboard.down("w");
    await gauge(/BOAT\s+\/\s+6[0-5] m\/s/);
    await page.keyboard.up("w");
    await page.keyboard.up("Shift");
    await page.keyboard.press("x");
    await gauge(/BOAT\s+\/\s+0 m\/s/);
    assert.equal(await page.locator("[data-place]").textContent(), "West Sound");
    console.log("West Sound launch, open channel, wave jumps and local restart passed");
    await checkConvoy(page, base);
    await checkHideout(page, base);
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
    // Reuse the Arrakis stick. The outer ring is cruise, past it is boost.
    const gestures = await touch.context().newCDPSession(touch);
    const stick = touch.locator("#caladan .mc-stick-wrap");
    await stick.waitFor();
    const { x, y, width, height } = await stick.boundingBox();
    const point = (dy) => ({ id: 1, x: x + width / 2, y: y + height / 2 + dy });
    await gestures.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point(-60)] });
    await touch.waitForFunction(() => document.querySelector("[data-gauge]").textContent.includes("52 m/s"));
    assert.doesNotMatch(await touch.locator("[data-fuel]").textContent(), /Boost/);
    await gestures.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point(-100)] });
    await touch.waitForFunction(() => /9[67] m\/s/.test(document.querySelector("[data-gauge]").textContent));
    assert.match(await touch.locator("[data-fuel]").textContent(), /Boost/);
    await gestures.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await gestures.detach();
    await touch.tap('[data-action="KeyX"]');
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForSelector("#caladan.running:not(.on-patrol)");
    await touch.tap('[data-action="KeyT"]');
    await touch.tap('[data-action="KeyG"]');
    await touch.waitForFunction(() => document.querySelector("[data-wind]").textContent.includes("Storm glide"));
    await touch.goto(base + "/?solo&caladan&harbour&seed=abcdef");
    await touch.tap("[data-convoy]");
    await touch.waitForSelector("#caladan.running .convoy");
    await touch.tap('[data-action="KeyV"]');
    await touch.tap('[data-action="KeyE"]');
    await touch.waitForSelector("#caladan.running:not(.on-patrol)");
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
