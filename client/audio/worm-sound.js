// The hiss of sand pouring off the worm as it travels. It gets louder and clearer as the
// worm nears, and pans toward it so the player can tell which way to run.

const HEARING_RANGE = 380;  // the worm appears 300 to 500 units out, so it starts faint
const FULL_RANGE = 25;
const LOOP_FADE = 0.8;      // seconds blended at the seam

// Where the worm is heard from. `right` is the camera's right-hand direction on the ground.
export function wormHissMix(dx, dz, rightX, rightZ) {
  const distance = Math.hypot(dx, dz);
  const fade = Math.min(1, Math.max(0, (distance - FULL_RANGE) / (HEARING_RANGE - FULL_RANGE)));
  const closeness = (1 - fade) ** 2;
  // Overhead or underfoot it comes from everywhere, so centre it at close range.
  const width = 0.85 * Math.min(1, distance / 40);
  const pan = distance > 0.01 ? (((dx * rightX) + (dz * rightZ)) / distance) * width : 0;
  return { closeness, pan, cutoff: 1500 + (closeness * 10500) };
}

// Blend the end of the clip into its start so the loop has no audible seam.
function makeLoop(ctx, clip) {
  const source = clip.getChannelData(0);
  const fade = Math.floor(LOOP_FADE * clip.sampleRate);
  const length = source.length - fade;
  const loop = ctx.createBuffer(1, length, clip.sampleRate);
  const out = loop.getChannelData(0);
  out.set(source.subarray(0, length));
  for (let i = 0; i < fade; i += 1) {
    const t = (i / fade) * Math.PI * 0.5;
    out[i] = (source[i] * Math.sin(t)) + (source[length + i] * Math.cos(t));
  }
  return loop;
}

export function createWormHiss({ url, volume = 1, isEnabled = () => true }) {
  let ctx = null;
  let nodes = null;

  async function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    // The game loop stops in a hidden tab, so it could not fade the hiss out itself.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) ctx.suspend(); else ctx.resume();
    });
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const clip = await ctx.decodeAudioData(await response.arrayBuffer());
      const source = ctx.createBufferSource();
      source.buffer = makeLoop(ctx, clip);
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      const panner = ctx.createStereoPanner();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(panner).connect(ctx.destination);
      source.start();
      nodes = { filter, panner, gain };
    } catch (error) {
      console.warn("Worm hiss unavailable", error);
    }
  }

  return {
    // Call every frame. `strength` is 0 when the worm is not moving through sand.
    update({ strength, dx, dz, rightX, rightZ }) {
      if (!isEnabled()) return;
      if (!ctx) build();
      if (!nodes) return;
      const now = ctx.currentTime;
      const mix = wormHissMix(dx, dz, rightX, rightZ);
      nodes.gain.gain.setTargetAtTime(volume * strength * mix.closeness, now, 0.15);
      if (strength <= 0) return;
      nodes.panner.pan.setTargetAtTime(mix.pan, now, 0.08);
      nodes.filter.frequency.setTargetAtTime(mix.cutoff, now, 0.15);
    },
  };
}
