// The sietch's rock door seals: opened by hand from close by, shut again behind you.
// Positions are in the sietch's own frame (u across the cliff, v out toward the pass).
const REACH = 5.5;      // how close a hand has to be
const LEAVE = 16;       // an open door closes once its opener is this far away
const SLIDE = 4.6;      // how far the slab slides into the rock

export function createSietchDoors({ player, radius }) {
  let doors = [], site = null, daylight = null, wasDown = false, prompt = "";
  const local = (position) => ({ u: site.z - position.z, v: position.x - site.x, y: position.y - site.y });

  function nearest(position) {
    if (!site) return null;
    const p = local(position);
    let best = null, bestDistance = REACH;
    for (const door of doors) {
      const d = Math.hypot(p.u - door.u, p.v - door.v);
      if (d < bestDistance && p.y > door.y - 2 && p.y < door.y + door.height) {
        best = door;
        bestDistance = d;
      }
    }
    return best;
  }

  return {
    get prompt() { return prompt; },
    get doors() { return doors; },
    attach(sietch, at) {
      doors = sietch?.doors || [];
      daylight = sietch?.open || null;
      site = at || null;
    },
    setOpen(index, open) {
      if (doors[index]) doors[index].target = open ? 1 : 0;
    },
    // Every frame: the interact key, the slabs sliding, and the prompt.
    update(delta, interact) {
      const pressed = interact && !wasDown;
      wasDown = interact;
      prompt = "";
      if (!site) return;
      const near = nearest(player.position);
      if (near) {
        prompt = near.target ? "Press E to close the door seal" : "Press E to open the door seal";
        if (pressed) near.target = near.target ? 0 : 1;
      }
      const p = local(player.position);
      doors.forEach((door, index) => {
        if (door.target && Math.hypot(p.u - door.u, p.v - door.v) > LEAVE) door.target = 0;
        const step = delta / 1.1;
        door.open += Math.max(-step, Math.min(step, door.target - door.open));
        const eased = door.open * door.open * (3 - 2 * door.open);
        // Draw back a hand's width, then slide aside into the rock.
        door.mesh.position.x = door.u + SLIDE * eased;
        door.mesh.position.z = door.v - 0.5 * Math.min(1, door.open * 4);
        if (daylight) daylight.value.setComponent(index, eased);
      });
    },
    // A shut slab stops anyone on foot. start and position are world points; position is corrected.
    block(start, position, velocity) {
      if (!site) return false;
      const a = local(start), b = local(position);
      for (const door of doors) {
        if (door.open > 0.82) continue;
        if (Math.abs(b.u - door.u) > door.half + 1.4 || b.y < door.y - 3 || b.y > door.y + door.height) continue;
        // Stay on the side the step started from: outside against the rock face,
        // inside a body's width off the slab.
        const side = a.v >= door.v ? 1 : -1;
        const limit = side > 0 ? door.face + radius : door.v - 0.45 - radius;
        if ((b.v - limit) * side >= 0) continue;
        if (Math.abs(a.v - door.v) > 6) continue;
        position.x = site.x + limit;
        if (velocity && velocity.x * side < 0) velocity.x = 0;
        return true;
      }
      return false;
    },
  };
}
