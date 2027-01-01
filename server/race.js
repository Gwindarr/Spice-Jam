// Match times use the same server clock as wormSync. A connected player starts
// the clock, so the first run on an empty server always gets the full five minutes.
const RUN = 300, LAST_CALL = 20, RESULTS = 10;
const OPENS = 75, SURGE = 180;

function start(now, number = 1) {
  return {
    number, phase: 'run', endsAt: now + RUN,
    opensAt: now + OPENS, surgeAt: now + SURGE, wave: 0,
    bonus: 5, bonusTeam: null, winner: null, winningDelivery: null,
  };
}

function leader(scores) {
  if (scores.fremen === scores.harkonnen) return null;
  return scores.fremen > scores.harkonnen ? 'fremen' : 'harkonnen';
}

// Process deadlines before bank and harvest requests as well as on the clock tick.
function advance(race, now, scores) {
  if (now >= race.endsAt) {
    if (race.phase === 'results') return 'restart';
    if (race.phase === 'lastCall' || now >= race.endsAt + LAST_CALL) {
      if (race.phase === 'run') race.endsAt += LAST_CALL;
      race.phase = 'results';
      race.winner = leader(scores);
      race.endsAt += RESULTS;
    } else {
      race.phase = 'lastCall';
      race.endsAt += LAST_CALL;
    }
    return 'close';
  }
  if (race.phase !== 'run') return null;
  const wave = now >= race.surgeAt ? 2 : now >= race.opensAt ? 1 : 0;
  if (wave > race.wave) {
    race.wave = wave;
    return 'open';
  }
  return null;
}

function deposit(race, scores, player) {
  if (race.phase === 'results' || !player.spiceCarry) return 0;
  const bonus = player.plumeCarry > 0 && !race.bonusTeam ? race.bonus : 0;
  if (bonus) race.bonusTeam = player.team;
  const previous = leader(scores);
  scores[player.team] += player.spiceCarry + bonus;
  const current = leader(scores);
  if (current !== previous) race.winningDelivery = current ? player.name : null;
  return bonus;
}

module.exports = { start, advance, deposit };
