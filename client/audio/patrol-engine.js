// Layer a pulsing wing beat over filtered air noise. One loop follows the nearer scout.
export function createPatrolEngine(enabled, volume) {
  let ctx, source, gain, pan;
  function start() {
    ctx = new AudioContext();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    let air = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i * 2 * Math.PI / ctx.sampleRate;
      air += .16 * (Math.random() * 2 - 1 - air);
      const beat = .58 + .28 * Math.sin(17 * t) + .14 * Math.sin(18.5 * t);
      samples[i] = beat * (air + .22 * Math.sin(89 * t) + .1 * Math.sin(182 * t));
    }
    source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    gain = ctx.createGain();
    gain.gain.value = 0;
    pan = ctx.createStereoPanner();
    source.connect(gain).connect(pan).connect(ctx.destination);
    source.start();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) gain.gain.setTargetAtTime(0, ctx.currentTime, .05);
    });
  }
  return (range, side) => {
    const level = enabled() && !document.hidden ? Math.max(0, 1 - range / 800) : 0;
    if (!ctx && level && window.AudioContext) start();
    if (!ctx) return;
    gain.gain.setTargetAtTime(volume * level, ctx.currentTime, .15);
    pan.pan.setTargetAtTime(side, ctx.currentTime, .1);
    source.playbackRate.setTargetAtTime(.87 + .25 * level, ctx.currentTime, .2);
  };
}
