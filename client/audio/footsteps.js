// Footsteps: single steps cut from one recording per surface, picked at random.

export function createFootstep({ urls, volume = 1, softenSand = false, isEnabled = () => true }) {
  let ctx = null;
  let output;
  let buffers = [];
  let last = 0;
  // Download early so the first step is ready; decoding has to wait for the player's click.
  const files = urls.map(async url => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return response.arrayBuffer();
  });
  const downloaded = Promise.all(files).catch(error => {
    console.warn("Footsteps unavailable", error);
    return [];
  });

  async function build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    output = ctx.destination;
    if (softenSand) {
      // Keep the weight of the step while taming the gritty top end.
      output = ctx.createBiquadFilter();
      output.type = "highshelf";
      output.frequency.value = 2600;
      output.gain.value = -6;
      output.connect(ctx.destination);
    }
    const data = await downloaded;
    buffers = await Promise.all(data.map(file => ctx.decodeAudioData(file)));
  }

  return {
    play({ volumeMultiplier = 1, playbackRate = 1 } = {}) {
      if (!isEnabled()) return;
      if (!ctx) build().catch(error => console.warn("Footsteps unavailable", error));
      if (!buffers.length) return;
      if (ctx.state === "suspended") ctx.resume();
      // Never the same step twice in a row.
      last = (last + 1 + Math.floor(Math.random() * (buffers.length - 1))) % buffers.length;
      const source = ctx.createBufferSource();
      source.buffer = buffers[last];
      source.playbackRate.value = playbackRate;
      const gain = ctx.createGain();
      gain.gain.value = volume * volumeMultiplier;
      const now = ctx.currentTime;
      if (softenSand) {
        // A running stride can arrive before the previous scrape finishes.
        const level = gain.gain.value;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(level, now + .012);
        gain.gain.setValueAtTime(level, now + .13);
        gain.gain.linearRampToValueAtTime(0, now + .29);
      }
      source.connect(gain).connect(output);
      source.start(now);
    },
  };
}
