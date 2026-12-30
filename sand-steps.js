// Footsteps on sand: a soft, low press as the foot sinks, then a quiet hiss of grains
// sliding back. Generated rather than sampled, because shoe recordings click and tap.

const DURATION = 0.34;
const VARIANTS = 6;

// Smooth rise to 1 at `attack` seconds, then an exponential fade.
function envelope(t, attack, decay) {
  if (t <= 0) return 0;
  if (t < attack) return 0.5 - 0.5 * Math.cos((Math.PI * t) / attack);
  return Math.exp(-(t - attack) / decay);
}

// One step as mono samples. `random` returns 0..1.
export function renderSandStep(sampleRate, random = Math.random) {
  const length = Math.floor(DURATION * sampleRate);
  const out = new Float32Array(length);
  const smoothing = hz => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
  const lowCut = smoothing(260 + random() * 90);
  const hissTop = smoothing(2300 + random() * 700);
  const hissBottom = smoothing(650);
  const grainRate = smoothing(70);
  const slideStart = 0.035 + random() * 0.025;
  const slideLevel = 0.75 + random() * 0.5;
  let low1 = 0, low2 = 0, top1 = 0, top2 = 0, bottom = 0, grain = 0;

  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const noise = random() * 2 - 1;
    low1 += (noise - low1) * lowCut;
    low2 += (low1 - low2) * lowCut;
    top1 += (noise - top1) * hissTop;
    top2 += (top1 - top2) * hissTop;
    bottom += (top2 - bottom) * hissBottom;
    // Slow uneven flutter, so the slide sounds like grains and not steady static.
    grain += (random() * 2 - 1 - grain) * grainRate;
    const flutter = Math.min(1.6, 0.45 + Math.abs(grain) * 14);
    const press = low2 * 3.2 * envelope(t, 0.022, 0.045);
    const slide = (top2 - bottom) * 0.55 * slideLevel * flutter * envelope(t - slideStart, 0.05, 0.06);
    const fadeOut = Math.min(1, (DURATION - t) / 0.04);
    out[i] = (press + slide) * fadeOut;
  }

  // Bring every variant to the same loudness so no single step sticks out.
  let sum = 0, peak = 0;
  for (const v of out) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  const gain = Math.min(0.1 / Math.sqrt(sum / length), 0.95 / peak);
  for (let i = 0; i < length; i += 1) out[i] *= gain;
  return out;
}

export function createSandStep({ volume = 1, isEnabled = () => true } = {}) {
  let ctx = null;
  let buffers = null;
  let last = -1;

  // Built on the first step, which is after the click that browsers require for audio.
  function build() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    buffers = Array.from({ length: VARIANTS }, () => {
      const samples = renderSandStep(ctx.sampleRate);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      return buffer;
    });
    return true;
  }

  return {
    play({ volumeMultiplier = 1, playbackRate = 1 } = {}) {
      if (!isEnabled() || !build()) return;
      if (ctx.state === "suspended") ctx.resume();
      // Never the same variant twice in a row.
      last = (last + 1 + Math.floor(Math.random() * (VARIANTS - 1))) % VARIANTS;
      const source = ctx.createBufferSource();
      source.buffer = buffers[last];
      source.playbackRate.value = playbackRate;
      const gain = ctx.createGain();
      gain.gain.value = volume * volumeMultiplier;
      source.connect(gain).connect(ctx.destination);
      source.start();
    },
  };
}
