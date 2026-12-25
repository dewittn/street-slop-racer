import type { RgbImage } from "./png";

export type HeightMap = { heights: Float32Array; isFine: Uint8Array };
export type TileSpan = { first: number; last: number };
type Patch = { tileX: number; tileY: number; parts: number; isFine: boolean };
type Mark = { first: number; share: number };

export class HeightMosaic {
  readonly tiles: readonly [x: number, y: number][];
  readonly #tilePixels: number;
  readonly #left: number;
  readonly #top: number;
  readonly #tilesAcross: number;
  readonly #width: number;
  readonly #heights: Float32Array;
  readonly #isFine: Uint8Array;

  constructor(tilePixels: number, across: TileSpan, down: TileSpan) {
    this.#tilePixels = tilePixels;
    this.#left = across.first;
    this.#top = down.first;
    this.#tilesAcross = across.last - across.first + 1;
    this.#width = this.#tilesAcross * tilePixels;
    const count = this.#tilesAcross * (down.last - down.first + 1);
    this.tiles = Array.from({ length: count }, (_, i) => [across.first + (i % this.#tilesAcross), down.first + Math.floor(i / this.#tilesAcross)]);
    this.#heights = new Float32Array(count * tilePixels ** 2);
    this.#isFine = new Uint8Array(count);
  }

  put(image: RgbImage, { tileX, tileY, parts, isFine }: Patch): void {
    const size = this.#tilePixels;
    const [columns, rows] = [tileX, tileY].map((tile) => marksIn(tile % parts, parts, size));
    const start = (tileY - this.#top) * size * this.#width + (tileX - this.#left) * size;
    for (let row = 0; row < size; row++) {
      const { first: line, share: down } = rows[row];
      for (let column = 0; column < size; column++) {
        const { first, share } = columns[column];
        const upper = mix(elevationAt(image, first, line), elevationAt(image, first + 1, line), share);
        const lower = mix(elevationAt(image, first, line + 1), elevationAt(image, first + 1, line + 1), share);
        this.#heights[start + row * this.#width + column] = mix(upper, lower, down);
      }
    }
    if (isFine) this.#isFine[(tileY - this.#top) * this.#tilesAcross + tileX - this.#left] = 1;
  }

  sampledAt(columns: Float64Array, rows: Float64Array): HeightMap {
    const map = { heights: new Float32Array(columns.length * rows.length), isFine: new Uint8Array(columns.length * rows.length) };
    let i = 0;
    for (const y of rows) {
      const row = Math.floor(y) - this.#top * this.#tilePixels;
      const down = y - Math.floor(y);
      const tileRow = Math.floor(row / this.#tilePixels) * this.#tilesAcross;
      for (const x of columns) {
        const column = Math.floor(x) - this.#left * this.#tilePixels;
        const share = x - Math.floor(x);
        const at = row * this.#width + column;
        const upper = mix(this.#heights[at], this.#heights[at + 1], share);
        const lower = mix(this.#heights[at + this.#width], this.#heights[at + this.#width + 1], share);
        map.heights[i] = mix(upper, lower, down);
        map.isFine[i++] = this.#isFine[tileRow + Math.floor(column / this.#tilePixels)];
      }
    }
    return map;
  }
}

export function elevationAt({ pixels, channels, width }: RgbImage, x: number, y: number): number {
  const index = (y * width + x) * channels;
  return pixels[index] * 256 + pixels[index + 1] + pixels[index + 2] / 256 - 32768;
}

function marksIn(part: number, parts: number, size: number): Mark[] {
  return Array.from({ length: size }, (_, i) => {
    const position = Math.min(size - 1, Math.max(0, (part * size + i + 0.5) / parts - 0.5));
    const first = Math.min(size - 2, Math.floor(position));
    return { first, share: position - first };
  });
}

function mix(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}
