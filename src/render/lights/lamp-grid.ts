import { DataTexture, DataUtils, HalfFloatType, NearestFilter, RGBAFormat } from "three";
import settings from "../../../config/city-lights.json";

export type LampSpot = { x: number; y: number; z: number; tone: number; power: number };

export const LAMP_SLOTS = 4;
const CHANNELS = 4;
const { cellM, cellsPerSide, reachM } = settings.lampGrid;
const HALF = 0.5;
const BRIGHTEST = 1.98;

export class LampGrid {
  readonly texture: DataTexture;
  readonly #texels = new Uint16Array(cellsPerSide * cellsPerSide * LAMP_SLOTS * CHANNELS);
  readonly #cells = new Map<number, { originX: number; originZ: number; lamps: LampSpot[] }>();

  constructor() {
    this.texture = new DataTexture(this.#texels, cellsPerSide * LAMP_SLOTS, cellsPerSide, RGBAFormat, HalfFloatType);
    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    this.texture.needsUpdate = true;
  }

  add(lamps: readonly LampSpot[]): void {
    for (const lamp of lamps) {
      for (const [column, row] of cellsAround(lamp)) {
        const key = keyOf(column, row);
        const cell = this.#cells.get(key) ?? { originX: column * cellM, originZ: row * cellM, lamps: [] };
        cell.lamps.push(lamp);
        this.#cells.set(key, cell);
        this.#write(key);
      }
    }
    this.texture.needsUpdate = true;
  }

  remove(lamps: readonly LampSpot[]): void {
    for (const lamp of lamps) {
      for (const [column, row] of cellsAround(lamp)) {
        const key = keyOf(column, row);
        const cell = this.#cells.get(key);
        if (!cell) continue;
        cell.lamps = cell.lamps.filter((other) => other !== lamp);
        this.#write(key);
        if (cell.lamps.length === 0) this.#cells.delete(key);
      }
    }
    this.texture.needsUpdate = true;
  }

  lampsNear(x: number, z: number): LampSpot[] {
    const cell = this.#cells.get(keyOf(Math.floor(x / cellM), Math.floor(z / cellM)));
    return cell ? nearestFirst(cell).slice(0, LAMP_SLOTS) : [];
  }

  dispose(): void {
    this.texture.dispose();
  }

  #write(key: number): void {
    const cell = this.#cells.get(key);
    const lamps = cell ? nearestFirst(cell) : [];
    for (let slot = 0; slot < LAMP_SLOTS; slot++) {
      const at = (key * LAMP_SLOTS + slot) * CHANNELS;
      const lamp = lamps[slot];
      const values = lamp && cell ? [lamp.x - cell.originX, lamp.y, lamp.z - cell.originZ, packed(lamp)] : [0, 0, 0, 0];
      values.forEach((value, channel) => (this.#texels[at + channel] = DataUtils.toHalfFloat(value)));
    }
  }
}

function packed({ tone, power }: LampSpot): number {
  return tone + 1 + Math.min(power, BRIGHTEST) * HALF;
}

function nearestFirst({ originX, originZ, lamps }: { originX: number; originZ: number; lamps: LampSpot[] }): LampSpot[] {
  const gap = ({ x, z }: LampSpot) => Math.hypot(x - originX - cellM * HALF, z - originZ - cellM * HALF);
  return [...lamps].sort((a, b) => gap(a) - gap(b));
}

function cellsAround({ x, z }: LampSpot): [number, number][] {
  const cells: [number, number][] = [];
  for (let row = Math.floor((z - reachM) / cellM); row <= Math.floor((z + reachM) / cellM); row++) {
    for (let column = Math.floor((x - reachM) / cellM); column <= Math.floor((x + reachM) / cellM); column++) cells.push([column, row]);
  }
  return cells;
}

function keyOf(column: number, row: number): number {
  return wrapped(row) * cellsPerSide + wrapped(column);
}

function wrapped(index: number): number {
  return ((index % cellsPerSide) + cellsPerSide) % cellsPerSide;
}
