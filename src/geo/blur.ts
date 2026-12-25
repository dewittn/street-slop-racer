const KERNEL = [0.06, 0.24, 0.4, 0.24, 0.06];
const REACH = (KERNEL.length - 1) / 2;

export function blurred(grid: Float32Array, cells: number, passes: number): Float32Array {
  let current = grid;
  for (let pass = 0; pass < passes; pass++) current = blurAxis(blurAxis(current, cells, 1), cells, cells);
  return current;
}

function blurAxis(grid: Float32Array, cells: number, stride: number): Float32Array {
  const result = new Float32Array(grid.length);
  for (let index = 0; index < grid.length; index++) {
    const position = stride === 1 ? index % cells : Math.floor(index / cells);
    let total = 0;
    for (let k = -REACH; k <= REACH; k++) {
      const neighbour = Math.min(cells - 1, Math.max(0, position + k)) - position;
      total += grid[index + neighbour * stride] * KERNEL[k + REACH];
    }
    result[index] = total;
  }
  return result;
}
