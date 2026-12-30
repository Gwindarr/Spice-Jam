// Footsteps: single steps cut from one recording per surface, picked at random.

export function createFootstep({ urls, volume = 1, isEnabled = () => true }) {
  let ctx = null;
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
      source.connect(gain).connect(ctx.destination);
      source.start();
    },
  };
}
