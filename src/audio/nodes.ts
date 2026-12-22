const SMOOTH_S = 0.05;
const NOISE_SECONDS = 2;

export function glide(param: AudioParam, value: number, seconds = SMOOTH_S): void {
  param.setTargetAtTime(value, 0, seconds);
}

export function gainNode(context: AudioContext, value: number, output: AudioNode): GainNode {
  const gain = context.createGain();
  gain.gain.value = value;
  gain.connect(output);
  return gain;
}

export function filterNode(
  context: AudioContext,
  type: BiquadFilterType,
  { hz, q = 0.7 }: { hz: number; q?: number },
  output: AudioNode,
): BiquadFilterNode {
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
  filter.connect(output);
  return filter;
}

export function noiseBuffer(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * NOISE_SECONDS, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

export function noiseLoop(context: AudioContext, buffer: AudioBuffer, output: AudioNode): AudioBufferSourceNode {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(output);
  source.start();
  return source;
}
