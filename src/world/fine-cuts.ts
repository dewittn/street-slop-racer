import settings from "../../config/road-grades.json";

const { pieces } = settings.slopes;

export class FineCuts {
  readonly #isCut: Uint8Array;
  readonly #depths = new Map<number, Float32Array>();

  constructor(cells: number) {
    this.#isCut = new Uint8Array(cells);
  }

  get size(): number {
    return this.#depths.size;
  }

  has(cell: number): boolean {
    return this.#isCut[cell] > 0;
  }

  set(cell: number, depths: Float32Array): void {
    this.#isCut[cell] = 1;
    this.#depths.set(cell, depths);
  }

  depthAt(cell: number, across: number, down: number): number {
    const depths = this.#depths.get(cell);
    if (!depths) return 0;
    const [column, row] = [across, down].map((share) => Math.min(pieces - 1, Math.floor(share * pieces)));
    const [tx, tz] = [across * pieces - column, down * pieces - row];
    const start = row * (pieces + 1) + column;
    const near = depths[start] + (depths[start + 1] - depths[start]) * tx;
    const far = depths[start + pieces + 1] + (depths[start + pieces + 2] - depths[start + pieces + 1]) * tx;
    return near + (far - near) * tz;
  }
}
