let context, loop, step = 0;
const chords = [[48, 55, 58, 62], [53, 57, 60, 64], [43, 53, 57, 60], [46, 53, 57, 62]];

function audio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return null;
  context ??= new Audio();
  if (context.state === 'suspended') context.resume().catch(() => {});
  return context;
}

function tone(ctx, note, time, length, level, type = 'sine') {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.value = 440 * 2 ** ((note - 69) / 12);
  gain.gain.setValueAtTime(.0001, time);
  gain.gain.exponentialRampToValueAtTime(level, time + .011);
  gain.gain.exponentialRampToValueAtTime(.0001, time + length);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(time);
  oscillator.stop(time + length + .02);
}

function riffle(ctx, time) {
  const length = .27;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let noise = 149;
  for (let i = 0; i < samples.length; i++) {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    const progress = i / samples.length;
    const flutter = .35 + .65 * Math.sin(progress * Math.PI * 8) ** 2;
    samples[i] = (noise / 2147483648 - 1) * Math.sin(progress * Math.PI) * flutter;
  }
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = 1850;
  gain.gain.value = .075;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(time + .08);
}

export function effect(name) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  if (name === 'chip') {
    tone(ctx, 92, now, .075, .041, 'triangle');
    tone(ctx, 81, now + .04, .11, .036, 'triangle');
  } else if (name === 'shuffle') {
    riffle(ctx, now);
  } else if (name === 'win' || name === 'loss') {
    const notes = name === 'win' ? [60, 67, 72] : [62, 57, 50];
    notes.forEach((note, i) => tone(ctx, note, now + i * .10, .52, .052));
  } else tone(ctx, name === 'card' ? 83 : 72, now, .075, .026, 'triangle');
}

export function music(enabled) {
  if (!enabled) {
    window.clearInterval(loop);
    loop = undefined;
    return;
  }
  if (loop) return;
  const ctx = audio();
  if (!ctx) return;
  const play = () => {
    const chord = chords[step++ % chords.length];
    chord.forEach((note, i) => tone(ctx, note, ctx.currentTime + i * .055, 2.65, i === 0 ? .027 : .013));
  };
  play();
  loop = window.setInterval(play, 2720);
}
