// Handling shared by the desert pads and the Caladan hangar. Turn and
// throttle response are damping rates per second. Higher means less lag.
export const aircraft = {
  raptor: {
    name: "Raptor",
    cruise: 48,
    boost: 95,
    climb: 22,
    descent: 18,
    turn: 3.2,
    throttle: 2.6,
    brake: 3.2,
    seaClimb: 36,
  },
  dragonfly: {
    name: "Dragonfly",
    cruise: 42,
    boost: 78,
    climb: 35,
    descent: 24,
    turn: 6.4,
    throttle: 4.7,
    brake: 7.5,
    seaClimb: 48,
  },
  lighter: {
    name: "Guild Lighter",
    cruise: 76,
    boost: 164,
    climb: 68,
    descent: 58,
    turn: 1.9,
    throttle: 1.65,
    brake: 2.35,
    seaClimb: 68,
  },
};
