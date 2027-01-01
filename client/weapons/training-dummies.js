// Ordinary targets only. Shielded dummies have separate hit handling.
const dummies = [];

export function registerTrainingDummy(dummy) {
  if (dummy) dummies.push(dummy);
}

export function getAllTrainingDummies() {
  return dummies.slice();
}
