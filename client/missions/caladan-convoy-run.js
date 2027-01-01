import * as THREE from "three";
import { waveHeight } from "../world/caladan/caladan-sea.js";

// Distances along the North Sound shipping lane. A skiff makes one pass.
// After launch the torpedo is an independent target, even if the skiff sinks.
const convoySpeed = 30;
const crossing = 2100;
const rearStart = 72;
export const safeWater = rearStart + crossing;
const launchRange = 186;
const closingSpeed = 54;
export const pulseRange = 180;
const pulseReload = 14;
const V = THREE.Vector3;

function vessel(height) {
  return { position: new V(), height, yaw: 0, along: 0, side: 0, hp: 0 };
}

export function createConvoyRun(route, emit, random = Math.random) {
  const length = route.getLength();
  const tangent = new V();
  const previous = new V();
  const ships = ["Tern", "Gull"].map((name, i) => ({
    ...vessel(2),
    name,
    hp: 3,
    side: i ? -13 : 13,
    start: i ? rearStart : rearStart + 82,
    sunk: 0,
    speed: convoySpeed,
  }));
  const skiffs = Array.from({ length: 4 }, () => ({ ...vessel(2.1), torpedo: vessel(1.2) }));
  const attacks = [];
  // Alternate single scouts and pincer attacks. Vary the exposed flank and
  // stagger the two launches so a well-timed pulse can catch both.
  for (const [wave, at] of [0, 8, 17, 26, 35, 43, 51, 58].entries()) {
    const side = random() < 0.5 ? -1 : 1;
    const pair = wave === 2 || wave >= 4;
    for (let i = 0; i < (pair ? 2 : 1); i++) {
      attacks.push({
        at: at + (i ? 0.4 + random() * 1.1 : 0),
        slot: (wave % 2) * 2 + i,
        side: i ? -side : side,
        target: (wave + i + 1) % 2,
        speed: 24 + random() * 6,
      });
    }
  }

  let next = 0;
  function lanePoint(p, along, side) {
    const u = THREE.MathUtils.clamp(along / length, 0, 1);
    route.getPointAt(u, p);
    route.getTangentAt(u, tangent);
    p.x -= tangent.z * side;
    p.z += tangent.x * side;
  }

  function place(body, dt, time, weather) {
    const p = body.position;
    previous.copy(p);
    lanePoint(p, body.along, body.side);
    p.y = body.height + waveHeight(p.x, p.z, time, weather);
    body.yaw = dt ? Math.atan2(p.x - previous.x, p.z - previous.z) : Math.atan2(tangent.x, tangent.z);
  }

  function weave(skiff, time) {
    return skiff.flank * (40 + 6 * Math.sin(time * 1.55));
  }

  function home(skiff, gap) {
    return THREE.MathUtils.lerp(skiff.target.side, skiff.flank * 40, Math.max(0, gap / launchRange));
  }

  function intercept(torpedo) {
    torpedo.hp = 0;
    run.intercepts++;
    emit("intercept", torpedo);
  }

  function advanceSkiff(skiff, dt, time, weather) {
    const target = skiff.target;
    if (!target) return;
    const torpedo = skiff.torpedo;
    if (skiff.hp) {
      skiff.along -= skiff.speed * dt;
      skiff.side = weave(skiff, run.time);
      place(skiff, dt, time, weather);
      if (!skiff.fired && target.hp && skiff.along - target.along <= launchRange) {
        skiff.fired = true;
        Object.assign(torpedo, {
          hp: 1,
          side: skiff.flank * 40,
          along: skiff.along,
          speed: convoySpeed - closingSpeed,
        });
        place(torpedo, 0, time, weather);
        emit("launch", skiff);
      }
      if (skiff.along < run.travel - 215) skiff.hp = 0;
    }
    if (!torpedo.hp) return;
    if (!target.hp) {
      torpedo.hp = 0;
      return;
    }
    // Follow the bend instead of cutting through a headland to the target.
    torpedo.along += torpedo.speed * dt;
    const gap = torpedo.along - target.along;
    torpedo.side = home(skiff, gap);
    torpedo.eta = (gap - 19) / closingSpeed;
    place(torpedo, dt, time, weather);
    if (torpedo.eta <= 0) {
      torpedo.hp = 0;
      target.hp--;
      emit(target.hp ? "hit" : "lost", target);
    }
  }

  const run = {
    ships,
    skiffs,
    time: 0,
    cooldown: 0,
    kills: 0,
    intercepts: 0,
    result: "",
    get travel() {
      return this.time * convoySpeed;
    },
    get remaining() {
      const last = ships[1].hp ? ships[1] : ships[0];
      return Math.max(0, safeWater - last.along);
    },
    get survivors() {
      return Number(ships[0].hp > 0) + Number(ships[1].hp > 0);
    },
    get lead() {
      return ships[0].hp ? ships[0] : ships[1];
    },
    // Account for the bends in the channel during the dart's flight.
    predict(skiff, seconds, out) {
      const target = skiff.fired ? skiff.torpedo : skiff;
      if (skiff.fired) {
        const along = target.along + seconds * target.speed;
        lanePoint(out, along, home(skiff, along - skiff.target.along - seconds * convoySpeed));
      } else {
        lanePoint(out, target.along - seconds * target.speed, weave(skiff, this.time + seconds));
      }
      out.y = target.position.y;
    },
    inRange(torpedo, pilot) {
      return torpedo.hp && torpedo.position.distanceToSquared(pilot) <= pulseRange ** 2;
    },
    pulse(pilot) {
      if (this.result || this.cooldown > 0) return;
      // Don't spend the charge until at least one live torpedo is in range.
      for (const { torpedo } of skiffs) {
        if (this.inRange(torpedo, pilot)) {
          if (!this.cooldown) emit("pulse", { position: pilot });
          this.cooldown = pulseReload;
          intercept(torpedo);
        }
      }
    },
    strike(point) {
      if (this.result) return false;
      for (const skiff of skiffs) {
        const torpedo = skiff.torpedo;
        if (torpedo.hp && point.distanceToSquared(torpedo.position) <= 5 ** 2) {
          intercept(torpedo);
          return true;
        }
        if (skiff.hp && point.distanceToSquared(skiff.position) <= 6 ** 2) {
          if (--skiff.hp === 0) {
            this.kills++;
            emit("kill", skiff);
          }
          return true;
        }
      }
      return false;
    },
    update(dt, crashed, time, weather) {
      if (this.result || !dt) return;
      if (crashed) {
        this.result = "Escort lost";
        return;
      }
      this.time += dt;
      this.cooldown = Math.max(0, this.cooldown - dt);
      for (const ship of ships) {
        if (!ship.hp) {
          ship.sunk += dt;
          continue;
        }
        ship.along = ship.start + this.travel;
        place(ship, dt, time, weather);
      }
      while (next < attacks.length && attacks[next].at <= this.time) {
        const attack = attacks[next++];
        const skiff = skiffs[attack.slot];
        const target = ships[attack.target].hp ? ships[attack.target] : this.lead;
        Object.assign(skiff, {
          target,
          hp: 5,
          fired: false,
          speed: attack.speed,
          flank: attack.side,
          along: target.along + 424,
          side: attack.side * 40,
        });
        place(skiff, 0, time, weather);
      }
      for (const skiff of skiffs) advanceSkiff(skiff, dt, time, weather);
      if (!this.survivors) this.result = "Convoy lost";
      else if (!this.remaining) this.result = this.survivors === 2 ? "Both ships safe" : this.lead.name + " saved";
    },
  };
  for (const ship of ships) {
    ship.along = ship.start;
    place(ship, 0, 0, 0);
  }
  return run;
}
