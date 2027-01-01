import { Vector3 } from "three";

// Solve |target + velocity*t - origin| = rocketSpeed*t. The Lance flies straight.
function intercept(out, origin, target, velocity, spec) {
  out.subVectors(target, origin);
  const closing = spec.velocity ** 2 - velocity.lengthSq();
  if (closing <= 0) return false;
  const drift = out.dot(velocity);
  const time = (drift + Math.sqrt(drift * drift + closing * out.lengthSq())) / closing;
  if (time > spec.life) return false;
  out.copy(target).addScaledVector(velocity, time);
  return true;
}

export function createRocketSight(camera, visible, cue) {
  const mark = document.createElement("div");
  mark.id = "thopterLock";
  mark.hidden = true;
  document.body.appendChild(mark);
  const last = new Vector3(), velocity = new Vector3(), step = new Vector3();
  const point = new Vector3(), forward = new Vector3(), screen = new Vector3();
  let tracked, mode, elapsed = 0, aligned = false, cooldown = 0, depth;

  function reset() {
    tracked = depth = null;
    mark.hidden = true;
    aligned = false;
    elapsed = 0;
    velocity.setScalar(0);
  }

  function update(dt, list, spec, origin, missileTarget) {
    mark.hidden = true;
    depth = null;
    cooldown = Math.max(0, cooldown - dt);
    camera.getWorldDirection(forward);
    if (mode !== spec?.kind) {
      reset();
      mode = spec?.kind;
      cooldown = 0;
    }
    const lead = spec && !spec.turn;
    let target = missileTarget;
    if (spec) {
      target = ThopterKit.lock(camera.position, forward, list, null, lead ? .94 : undefined, visible);
      // A boosting Raptor needs 24 degrees of lead, outside the 20 degree acquisition cone.
      if (lead && !target && tracked) {
        const previous = list.find(t => t.id === tracked);
        if (previous) target = ThopterKit.lock(camera.position, forward, [previous], null, .8, visible);
      }
    }
    if (!target) { reset(); return null; }
    if (tracked !== target.id) {
      reset();
      tracked = target.id;
      last.copy(target);
    }
    point.copy(target);
    if (lead) {
      // Measure across distinct positions so a network update isn't treated as one frame of motion.
      elapsed += dt;
      if (elapsed > 0 && (!last.equals(point) || elapsed > .22)) {
        step.subVectors(point, last).divideScalar(elapsed).clampLength(0, 180);
        velocity.lerp(step, 1 - Math.exp(-16 * elapsed));
        last.copy(point);
        elapsed = 0;
      }
      if (velocity.lengthSq() < 4 || !intercept(point, origin, target, velocity, spec) ||
          !visible(origin, point)) {
        aligned = false;
        return target;
      }
    }
    screen.copy(point).project(camera);
    if (Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) > 1) {
      aligned = false;
      return target;
    }
    const relative = step.subVectors(point, camera.position);
    const range = relative.dot(forward);
    const miss = relative.addScaledVector(forward, -range).length();
    const ready = !!spec && (!lead || miss < (aligned ? 2.5 : 1.5));
    if (ready && !aligned && !cooldown) {
      cue(!lead);
      cooldown = .55;
    }
    aligned = ready;
    if (lead && ready) depth = range;
    mark.hidden = false;
    mark.classList.toggle("lead", !!lead);
    mark.classList.toggle("aligned", !!lead && ready);
    mark.style.left = ((screen.x + 1) * 50) + "%";
    mark.style.top = ((1 - screen.y) * 50) + "%";
    mark.textContent = lead ? "LEAD" : "LOCK  " + Math.round(point.distanceTo(origin)) + " m";
    return target;
  }

  // Converge the muzzle at the marker's depth, keeping the player's exact crosshair direction.
  function aimDistance(direction, range) {
    if (!depth || depth > range || direction.dot(forward) < .99999) return;
    return depth;
  }
  return { update, reset, aimDistance };
}
