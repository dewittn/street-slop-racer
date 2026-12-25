import { boxOf, crossingsAt, type Box, type Polygon } from "../geo/polygon";

export type GridShape = { cells: number; cellSize: number; half: number };

export function forEachPointInBox({ cells, cellSize, half }: GridShape, box: Box, visit: (index: number, x: number, z: number) => void): void {
  const lastRow = Math.min(cells - 1, Math.floor((box.maxZ + half) / cellSize));
  const lastColumn = Math.min(cells - 1, Math.floor((box.maxX + half) / cellSize));
  for (let row = Math.max(0, Math.ceil((box.minZ + half) / cellSize)); row <= lastRow; row++) {
    for (let column = Math.max(0, Math.ceil((box.minX + half) / cellSize)); column <= lastColumn; column++) {
      visit(row * cells + column, column * cellSize - half, row * cellSize - half);
    }
  }
}

export function forEachPointInside(shape: GridShape, { ring, holes }: Polygon, visit: (index: number) => void): void {
  let row = NaN;
  let outline: RowScan | undefined;
  let gaps: RowScan[] = [];
  forEachPointInBox(shape, boxOf(ring), (index, x, z) => {
    if (z !== row) {
      row = z;
      outline = new RowScan(crossingsAt(z, ring));
      gaps = holes.map((hole) => new RowScan(crossingsAt(z, hole)));
    }
    if (outline?.isInsideAt(x) && !gaps.some((gap) => gap.isInsideAt(x))) visit(index);
  });
}

class RowScan {
  readonly #crossings: readonly number[];
  #passed = 0;

  constructor(crossings: readonly number[]) {
    this.#crossings = crossings;
  }

  isInsideAt(x: number): boolean {
    while (this.#passed < this.#crossings.length && this.#crossings[this.#passed] <= x) this.#passed++;
    return this.#passed % 2 === 1;
  }
}
