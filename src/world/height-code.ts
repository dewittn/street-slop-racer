const STEPS_PER_M = 32;
const GROUP_BITS = 7;
const GROUP = 2 ** GROUP_BITS;
const MOST_BYTES = 5;

export function roundHeight(height: number): number {
  return Math.round(height * STEPS_PER_M) / STEPS_PER_M;
}

export function packHeights(heights: Float32Array, cells: number): Uint8Array<ArrayBuffer> {
  const steps = Int32Array.from(heights, (height) => Math.round(height * STEPS_PER_M));
  const packed = new Uint8Array(steps.length * MOST_BYTES);
  let size = 0;
  for (let i = 0; i < steps.length; i++) {
    const surprise = steps[i] - expectedAt(steps, i, cells);
    let rest = surprise < 0 ? -2 * surprise - 1 : 2 * surprise;
    while (rest >= GROUP) {
      packed[size++] = (rest % GROUP) + GROUP;
      rest = Math.floor(rest / GROUP);
    }
    packed[size++] = rest;
  }
  return packed.slice(0, size);
}

export function unpackHeights(packed: Uint8Array, cells: number): Float32Array {
  const steps = new Int32Array(cells * cells);
  let at = 0;
  for (let i = 0; i < steps.length; i++) {
    let [rest, scale] = [0, 1];
    while (packed[at] >= GROUP) {
      rest += (packed[at++] - GROUP) * scale;
      scale *= GROUP;
    }
    rest += packed[at++] * scale;
    steps[i] = expectedAt(steps, i, cells) + (rest % 2 === 1 ? -(rest + 1) / 2 : rest / 2);
  }
  if (at !== packed.length) throw new Error("The elevation data is damaged.");
  return Float32Array.from(steps, (step) => step / STEPS_PER_M);
}

function expectedAt(steps: Int32Array, i: number, cells: number): number {
  const hasLeft = i % cells > 0;
  if (i < cells) return hasLeft ? steps[i - 1] : 0;
  return hasLeft ? steps[i - 1] + steps[i - cells] - steps[i - cells - 1] : steps[i - cells];
}
