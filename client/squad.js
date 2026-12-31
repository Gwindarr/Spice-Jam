// One call for support per contact. Only the spotter can update the fix.
// The runner never gets a reference to the player's live position.
export function createSquad(fighters) {
  let contact, runner;

  function clear() {
    if (runner) runner.flank = null;
    runner = contact = null;
  }

  function report(spotter, position) {
    if (!contact) {
      const root = spotter.npc.root;
      const forward = position.clone().sub(root.position).setY(0).normalize();
      if (!forward.lengthSq()) root.getWorldDirection(forward);
      // Commit to a side even if the spotter turns to dodge a knife.
      const across = forward.clone().set(-forward.z, 0, forward.x).multiplyScalar(45);
      contact = { spotter, point: position.clone(), across, delay: .55 };
    }
    if (contact.spotter !== spotter) return;
    contact.point.copy(position);
    contact.fresh = 4;
  }

  function update(dt, shooter) {
    if (!contact) return;
    if (runner) {
      if (runner.npc.dead || runner.mode !== "engaged") clear();
      return;
    }
    // A quiet kill before the call goes out gives away no position.
    if (contact.delay > 0 && contact.spotter.npc.dead) return clear();
    contact.fresh -= dt;
    contact.delay -= dt;
    if (contact.fresh <= 0) return clear();
    if (contact.delay > 0) return;

    // Leave at least one other launcher for the crawler, including fighters
    // still on approach. Never interrupt a shot or flush a hidden fighter.
    const { spotter, point, across } = contact;
    const support = fighters.filter(f => f !== spotter && !f.npc.dead && f.mode !== "gone" && f.mode !== "engaged");
    if (support.length < 2) return;
    let best = Infinity, offset;
    for (const f of support) {
      if (f === shooter || (f.mode !== "ready" && f.mode !== "advancing")) continue;
      if (!support.some(other => other !== f && other.ammo > 0)) continue;
      for (const side of [1, -1]) {
        const entry = point.clone().addScaledVector(across, side);
        const distance = f.npc.root.position.distanceTo(entry);
        if (distance >= best) continue;
        best = distance;
        runner = f;
        offset = across.clone().multiplyScalar(side);
      }
    }
    if (runner) {
      runner.flank = { point, offset, wide: true, running: true, remaining: 11, stuck: 0 };
    }
  }

  return { report, update, clear };
}
