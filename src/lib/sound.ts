let ctx: AudioContext | null = null;

function getContext(): AudioContext | null {
  try {
    if (!ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function playCardSound(kind: 'shuffle' | 'draw' | 'flip', enabled: boolean) {
  if (!enabled) return;
  const audio = getContext();
  if (!audio) return;
  const now = audio.currentTime;

  if (kind === 'shuffle') {
    for (let i = 0; i < 5; i++) {
      playNoiseBurst(audio, now + i * 0.09, 0.055, 0.05, 1400 + i * 180);
    }
    return;
  }

  if (kind === 'draw') {
    playNoiseBurst(audio, now, 0.11, 0.09, 1900);
    return;
  }

  // flip: soft paper swish + crystal harmonic
  playNoiseBurst(audio, now, 0.08, 0.07, 2400);
  [523.25, 783.99].forEach((freq, i) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + i * 0.035);
    gain.gain.setValueAtTime(0.0001, now + i * 0.035);
    gain.gain.exponentialRampToValueAtTime(0.055, now + i * 0.035 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.035 + 0.55);
    osc.connect(gain).connect(audio.destination);
    osc.start(now + i * 0.035);
    osc.stop(now + i * 0.035 + 0.6);
  });
}

function playNoiseBurst(audio: AudioContext, start: number, duration: number, volume: number, cutoff: number) {
  const length = Math.floor(audio.sampleRate * duration);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 1.8);
  const src = audio.createBufferSource();
  src.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = cutoff;
  filter.Q.value = 0.9;
  const gain = audio.createGain();
  gain.gain.value = volume;
  src.connect(filter).connect(gain).connect(audio.destination);
  src.start(start);
}
