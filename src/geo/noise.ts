const LATTICE = 256;
const lattice = createLattice();

function createLattice(): Float32Array {
  const values = new Float32Array(LATTICE * LATTICE);
  let state = 48271;
  for (let i = 0; i < values.length; i++) {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    values[i] = (state >>> 8) / 0x7fffff;
  }
  return values;
}

export function valueNoise(x: number, y: number, period = LATTICE): number {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const tx = ease(x - left);
  const ty = ease(y - top);
  const x0 = wrap(left, period);
  const x1 = wrap(left + 1, period);
  const y0 = wrap(top, period) * LATTICE;
  const y1 = wrap(top + 1, period) * LATTICE;
  const upper = lattice[y0 + x0] + (lattice[y0 + x1] - lattice[y0 + x0]) * tx;
  const lower = lattice[y1 + x0] + (lattice[y1 + x1] - lattice[y1 + x0]) * tx;
  return upper + (lower - upper) * ty;
}

export function layeredNoise(x: number, y: number, octaves: number, period = LATTICE): number {
  let total = 0;
  let weight = 0;
  let strength = 1;
  for (let octave = 0; octave < octaves; octave++) {
    const scale = 2 ** octave;
    total += valueNoise(x * scale + octave * 17, y * scale + octave * 31, Math.min(LATTICE, period * scale)) * strength;
    weight += strength;
    strength /= 2;
  }
  return total / weight;
}

function wrap(value: number, period: number): number {
  return ((value % period) + period) % period;
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
