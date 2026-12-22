import { valueNoise } from "./noise";

export type Finish = "tinted" | "plain" | "glass";
export type Cell = { x: number; y: number; width: number; height: number };

export const TILE_PX = 512;

const MASKS: Record<Finish, string> = { tinted: "#ffffff", plain: "#808080", glass: "#000000" };
const GRAIN_CELL_PX = 4;
const CHANNELS = 4;
const TEXT_SCALE = 100;
const GRAIN = createGrain();

export class TilePainter {
  readonly #colour = createContext();
  readonly #mask = createContext();

  clear(colour: string, finish: Finish): void {
    this.rect(0, 0, TILE_PX, TILE_PX, colour, finish);
  }

  inCell(cell: Cell, unitsWide: number, unitsHigh: number, draw: () => void): void {
    for (const context of [this.#colour, this.#mask]) {
      context.save();
      context.beginPath();
      context.rect(cell.x, cell.y, cell.width, cell.height);
      context.clip();
      context.translate(cell.x, cell.y);
      context.scale(cell.width / unitsWide, cell.height / unitsHigh);
    }
    draw();
    this.#colour.restore();
    this.#mask.restore();
  }

  rect(x: number, y: number, width: number, height: number, colour: string, finish: Finish): void {
    this.#colour.fillStyle = colour;
    this.#colour.fillRect(x, y, width, height);
    this.#mask.fillStyle = MASKS[finish];
    this.#mask.fillRect(x, y, width, height);
  }

  shade(x: number, y: number, width: number, height: number, colour: string): void {
    this.#colour.fillStyle = colour;
    this.#colour.fillRect(x, y, width, height);
  }

  gradient(cell: Cell, stops: readonly string[], finish: Finish): void {
    const fill = this.#colour.createLinearGradient(cell.x, cell.y, cell.x + cell.width * 0.35, cell.y + cell.height);
    stops.forEach((stop, i) => fill.addColorStop(i / (stops.length - 1), stop));
    this.#colour.fillStyle = fill;
    this.#colour.fillRect(cell.x, cell.y, cell.width, cell.height);
    this.#mask.fillStyle = MASKS[finish];
    this.#mask.fillRect(cell.x, cell.y, cell.width, cell.height);
  }

  polygon(corners: readonly (readonly [number, number])[], colour: string, finish: Finish): void {
    this.#colour.fillStyle = colour;
    this.#mask.fillStyle = MASKS[finish];
    for (const context of [this.#colour, this.#mask]) {
      context.beginPath();
      corners.forEach(([x, y]) => context.lineTo(x, y));
      context.closePath();
      context.fill();
    }
  }

  disc(x: number, y: number, radius: number, colour: string, finish: Finish): void {
    this.#colour.fillStyle = colour;
    this.#mask.fillStyle = MASKS[finish];
    for (const context of [this.#colour, this.#mask]) {
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fill();
    }
  }

  text(words: string, x: number, y: number, height: number, maxWidth: number, colour: string): void {
    const context = this.#colour;
    context.save();
    context.translate(x, y);
    context.scale(1 / TEXT_SCALE, 1 / TEXT_SCALE);
    context.fillStyle = colour;
    context.font = `800 ${height * TEXT_SCALE}px Overpass, "Arial Narrow", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(words, 0, 0, maxWidth * TEXT_SCALE);
    context.restore();
  }

  writeTo(target: Uint8Array, layer: number, grain: number): void {
    const colour = this.#colour.getImageData(0, 0, TILE_PX, TILE_PX).data;
    const mask = this.#mask.getImageData(0, 0, TILE_PX, TILE_PX).data;
    const layerStart = layer * TILE_PX * TILE_PX * CHANNELS;
    for (let row = 0; row < TILE_PX; row++) {
      const from = (TILE_PX - 1 - row) * TILE_PX * CHANNELS;
      const to = layerStart + row * TILE_PX * CHANNELS;
      for (let column = 0; column < TILE_PX; column++) {
        const source = from + column * CHANNELS;
        const wear = 1 - grain * GRAIN[row * TILE_PX + column];
        for (let channel = 0; channel < 3; channel++) {
          target[to + column * CHANNELS + channel] = colour[source + channel] * wear;
        }
        target[to + column * CHANNELS + 3] = mask[source];
      }
    }
  }
}

function createGrain(): Float32Array {
  const grain = new Float32Array(TILE_PX * TILE_PX);
  const fine = TILE_PX / GRAIN_CELL_PX;
  const coarse = fine / 8;
  for (let i = 0; i < grain.length; i++) {
    const u = (i % TILE_PX) / TILE_PX;
    const v = Math.floor(i / TILE_PX) / TILE_PX;
    grain[i] = valueNoise(u * fine, v * fine, fine) * 0.5 + valueNoise(u * coarse, v * coarse, coarse) * 0.5;
  }
  return grain;
}

function createContext(): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The browser refused to create a canvas for the city textures.");
  return context;
}
