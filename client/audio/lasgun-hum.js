import { CONFIG } from "../config.js";

// Procedural lightsaber-style hum for the lasgun beam — Web Audio synth.
// Two detuned saws + bandpass-filtered noise + LFO vibrato + lowpass.
// Built lazily on first start() so the AudioContext is created after a
// user gesture (browser autoplay policy).
export function createLasgunHum(audioState) {
  let ctx = null;
  let nodes = null;

  function build() {
    if (nodes) return nodes;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 820;
    lowpass.Q.value = 0.7;
    lowpass.connect(master);

    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.22;
    oscGain.connect(lowpass);

    const osc1 = ctx.createOscillator();
    osc1.type = "sawtooth";
    osc1.frequency.value = 95;
    osc1.connect(oscGain);

    const osc2 = ctx.createOscillator();
    osc2.type = "sawtooth";
    osc2.frequency.value = 142;
    osc2.detune.value = 7;
    osc2.connect(oscGain);

    // LFO vibrato — wobble both oscillators ±10 cents at ~5 Hz
    const lfo = ctx.createOscillator();
    lfo.type = "sine";
    lfo.frequency.value = 5.2;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 10;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.detune);
    lfoGain.connect(osc2.detune);

    // Bandpass-filtered noise — high-frequency edge crackle
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const noiseData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    noise.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = "bandpass";
    noiseFilter.frequency.value = 2400;
    noiseFilter.Q.value = 6;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.06;

    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(master);

    osc1.start();
    osc2.start();
    lfo.start();
    noise.start();

    nodes = { master, lowpass, oscGain, osc1, osc2, noiseGain };
    return nodes;
  }

  return {
    start() {
      if (!audioState.enabled) return;
      const n = build();
      if (!n) return;
      if (ctx.state === "suspended") ctx.resume();
      const now = ctx.currentTime;
      const peak = 0.34 * CONFIG.sfxMasterVolume;
      n.master.gain.cancelScheduledValues(now);
      n.master.gain.setValueAtTime(n.master.gain.value, now);
      n.master.gain.linearRampToValueAtTime(peak, now + 0.05);
      // Ignition pitch swell — start ~50% above target and slide down
      n.osc1.frequency.cancelScheduledValues(now);
      n.osc1.frequency.setValueAtTime(150, now);
      n.osc1.frequency.exponentialRampToValueAtTime(95, now + 0.13);
      n.osc2.frequency.cancelScheduledValues(now);
      n.osc2.frequency.setValueAtTime(220, now);
      n.osc2.frequency.exponentialRampToValueAtTime(142, now + 0.13);
    },
    stop() {
      if (!nodes) return;
      const now = ctx.currentTime;
      nodes.master.gain.cancelScheduledValues(now);
      nodes.master.gain.setValueAtTime(nodes.master.gain.value, now);
      nodes.master.gain.linearRampToValueAtTime(0, now + 0.09);
    },
    // Strain effect — darken the filter and tighten oscGain as charge dies
    setCharge(pct) {
      if (!nodes) return;
      const strain = Math.max(0, Math.min(1, 1 - pct / 0.3));
      nodes.lowpass.frequency.value = 820 - strain * 440;
      nodes.oscGain.gain.value = 0.22 - strain * 0.06;
    },
  };
}
