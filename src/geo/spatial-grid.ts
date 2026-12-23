import type { Box } from "./polygon";

const ROW_STRIDE = 65536;

export class SpatialGrid<T> {
  readonly #cellSize: number;
  readonly #cells = new Map<number, T[]>();

  constructor(cellSize: number) {
    this.#cellSize = cellSize;
  }

  insert(item: T, box: Box): void {
    this.#forEachCell(box, (key) => {
      const cell = this.#cells.get(key);
      if (!cell) this.#cells.set(key, [item]);
      else if (cell[cell.length - 1] !== item) cell.push(item);
    });
  }

  forEachNear(x: number, z: number, radius: number, visit: (item: T) => void): void {
    this.#forEachIn({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius }, visit);
  }

  near(x: number, z: number, radius: number): Set<T> {
    const found = new Set<T>();
    this.forEachNear(x, z, radius, (item) => found.add(item));
    return found;
  }

  within(box: Box): Set<T> {
    const found = new Set<T>();
    this.#forEachIn(box, (item) => found.add(item));
    return found;
  }

  #forEachIn(box: Box, visit: (item: T) => void): void {
    this.#forEachCell(box, (key) => {
      const cell = this.#cells.get(key);
      if (cell) for (const item of cell) visit(item);
    });
  }

  #forEachCell(box: Box, visit: (key: number) => void): void {
    const lastColumn = Math.floor(box.maxX / this.#cellSize);
    const lastRow = Math.floor(box.maxZ / this.#cellSize);
    for (let row = Math.floor(box.minZ / this.#cellSize); row <= lastRow; row++) {
      for (let column = Math.floor(box.minX / this.#cellSize); column <= lastColumn; column++) {
        visit(row * ROW_STRIDE + column);
      }
    }
  }
}
