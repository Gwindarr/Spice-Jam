// Loaded only in the disposable server child of the round lifecycle test.
// Keep the socket and simulation ticks running normally between time jumps.
const realNow = Date.now;
let offset = 0;
Date.now = () => realNow() + offset;
process.on('message', seconds => {
  offset += seconds * 1000;
  process.send(offset);
});
