import { CONFIG } from "../config.js";

// A short pip at the Lance crossing point, a double pulse for guided lock.
export function createLauncherCue(audioState) {
  let ctx;
  return function cue(guided) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !audioState.enabled) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    for (const delay of guided ? [0, .09] : [0]) {
      const start = ctx.currentTime + delay;
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.frequency.value = guided ? 760 : 1080;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.09 * CONFIG.sfxMasterVolume, start + .005);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .085);
      tone.connect(gain).connect(ctx.destination);
      tone.start(start);
      tone.stop(start + .09);
    }
  };
}
