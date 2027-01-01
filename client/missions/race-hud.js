import * as THREE from 'three';

function clock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function teamName(team) {
  return team === 'fremen' ? 'Fremen' : 'Harkonnen';
}

// A narrow sunlit column, drawn in a single sprite. The nearby eruption, dust
// and crystals still live at their real coordinates in the world.
function plumeBeacon() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const random = GameWorld.mulberry32(942);
  function puff(x, y, rx, ry, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(rx, ry);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(255,160,28,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  for (let i = 0; i < 310; i++) {
    const t = random();
    const spread = 6 + 65 * t ** 3;
    const x = 128 + (random() - 0.5) * spread + 37 * t ** 4;
    puff(x, 512 - 439 * t, 6 + random() * spread, 8 + random() * 45,
      'rgba(191,83,4,' + (0.29 - 0.2 * t) + ')');
  }
  puff(128, 464, 29, 377, '#ffb526');
  puff(128, 430, 7, 284, '#fff7ba');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map, fog: false, depthWrite: false }));
  beacon.center.set(0.5, 0);
  beacon.visible = false;
  return beacon;
}

export function createRaceHud(scene) {
  const beacon = plumeBeacon();
  scene.add(beacon);
  const hud = document.getElementById('raceHud');
  const title = document.getElementById('raceTitle');
  const route = document.getElementById('raceRoute');
  const needle = document.getElementById('raceNeedle');
  const detail = document.getElementById('raceDetail');
  const direction = new THREE.Vector3();
  const write = (el, value) => { if (el.textContent !== value) el.textContent = value; };

  return function update({ race, team, player, camera, state, nodes, depot, now, riding, progress, cargo }) {
    hud.hidden = !race || !state.hasPlayed;
    beacon.visible = false;
    if (hud.hidden) return;
    const site = nodes[nodes.length - 1];
    const results = race.phase === 'results';
    const lastCall = race.phase === 'lastCall';
    const remaining = clock(race.endsAt - now);
    const starter = nodes[team === 'harkonnen' ? 1 : 0];
    const pos = player.position;
    const distance = n => Math.hypot(n.x - pos.x, n.z - pos.z);
    if (race.wave && site.active && !lastCall && !results) {
      // Preserve angular size and bearing beyond the normal camera far plane.
      direction.subVectors(site.group.position, camera.position);
      const scale = Math.min(1, camera.far * 0.72 / Math.max(1, direction.length()));
      beacon.position.copy(camera.position).addScaledVector(direction, scale);
      const rise = Math.min(1, (now - (race.wave === 1 ? race.opensAt : race.surgeAt)) / 2);
      // Raise the distant crown above the ridges while keeping the base narrow
      // enough for couriers to see each other as they approach the field.
      const far = THREE.MathUtils.smoothstep(direction.length(), 180, 950);
      const height = Math.max(0.01, rise) * scale * (205 + 205 * far + Math.sin(now * 1.9) * 6);
      beacon.scale.set(height * (0.36 + 0.14 * far), height, 1);
      beacon.material.opacity = THREE.MathUtils.smoothstep(direction.length(), 15, 95);
      beacon.visible = beacon.material.opacity > 0;
    }

    hud.classList.toggle('final', results || lastCall);
    needle.hidden = true;
    if (results) {
      write(title, race.winner ? teamName(race.winner) + ' win' : 'Draw');
      write(route, race.winner ? 'Winning run · ' + race.winningDelivery : 'Scores level');
      write(detail, 'Next round in ' + remaining);
      return;
    }
    write(title, (lastCall ? 'Last delivery' : 'Spice race') + '  ·  ' + remaining);
    let note = 'Most banked spice wins';
    const announced = now >= race.opensAt - 45;
    if (lastCall) note = 'Harvest closed';
    else if (announced && !race.wave) note = 'Eruption in ' + clock(race.opensAt - now);
    else if (race.wave === 1 && !site.active) note = 'Next eruption in ' + clock(race.surgeAt - now);
    else if (race.wave && race.bonusTeam) note = teamName(race.bonusTeam) + ' +' + race.bonus + ' plume bonus';
    else if (race.wave) note = 'First plume delivery +' + race.bonus;
    let target, label;
    if (cargo) {
      target = GameWorld.RAPTOR_PADS.find(p => p.id === team);
      label = "Cargo pad";
      note = "Land to bank " + cargo + " spice";
    } else if (state.spiceCarry && state.nearDepot && !riding) {
      label = 'Press E to deposit';
    } else if (state.harvestNode) {
      label = 'Harvesting · ' + progress + '%';
    } else if (state.spiceCarry || (lastCall && riding)) {
      target = depot.worldPos;
      label = 'Home bank';
    } else if (lastCall) {
      label = 'Protect your crew';
    } else if (state.canHarvest && !riding) {
      label = 'Hold E to harvest';
    } else if (announced && (site.active || !race.wave)) {
      label = race.wave ? 'Rich plume' : 'Plume site';
      target = site;
    } else {
      target = starter.active ? starter : nodes.reduce((best, n) =>
        n.active && (!best || distance(n) < distance(best)) ? n : best, null);
      label = target ? 'Spice' : 'Fields depleted';
    }
    if (target) {
      label += ' · ' + Math.round(distance(target)) + ' m';
      camera.getWorldDirection(direction);
      const turn = Math.atan2(target.x - pos.x, pos.z - target.z) - Math.atan2(direction.x, -direction.z);
      needle.style.transform = 'rotate(' + turn.toFixed(3) + 'rad)';
      needle.hidden = false;
    }
    write(route, label);
    write(detail, note);
  };
}
