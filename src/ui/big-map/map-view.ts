import settings from "../../../config/big-map.json";
import type { Box } from "../../geo/polygon";
import type { Point } from "../../geo/projection";

const { openM, closest } = settings.view;
const { rim } = settings.marks;

export type Size = { width: number; height: number };

export class MapView {
  scale = 1;
  centre: Point = { x: 0, z: 0 };
  size: Size = { width: 1, height: 1 };
  readonly #half: number;

  constructor(half: number) {
    this.#half = half;
  }

  get box(): Box {
    const { x, z } = this.centre;
    const reachX = this.size.width / 2 / this.scale;
    const reachZ = this.size.height / 2 / this.scale;
    return { minX: x - reachX, maxX: x + reachX, minZ: z - reachZ, maxZ: z + reachZ };
  }

  get #leastScale(): number {
    const { width, height } = this.size;
    return Math.min(width - rim.side * 2, height - rim.top - rim.bottom) / (this.#half * 2);
  }

  openAt(car: Point, ahead: readonly Point[]): void {
    const { width, height } = this.size;
    const wanted = Math.max(openM.usual, ...ahead.map((place) => spanToSee(car, place, this.size)));
    this.scale = this.#allowed(Math.min(width, height) / Math.min(openM.most, wanted));
    this.centreOn(car);
  }

  centreOn({ x, z }: Point): void {
    const { width, height } = this.size;
    const [toSide, toTop, toBottom] = [width / 2 - rim.side, height / 2 - rim.top, height / 2 - rim.bottom];
    this.centre = { x: this.#withoutVoid(x, toSide, toSide), z: this.#withoutVoid(z, toTop, toBottom) };
  }

  panBy(right: number, down: number): void {
    const keep = (value: number) => Math.min(this.#half, Math.max(-this.#half, value));
    this.centre = { x: keep(this.centre.x + right / this.scale), z: keep(this.centre.z + down / this.scale) };
  }

  zoomBy(factor: number, at: Point = { x: this.size.width / 2, z: this.size.height / 2 }): void {
    const held = this.toWorld(at);
    this.scale = this.#allowed(this.scale * factor);
    const now = this.toWorld(at);
    this.panBy((held.x - now.x) * this.scale, (held.z - now.z) * this.scale);
    if (factor < 1) this.centreOn(this.centre);
  }

  toScreen({ x, z }: Point): Point {
    return { x: this.size.width / 2 + (x - this.centre.x) * this.scale, z: this.size.height / 2 + (z - this.centre.z) * this.scale };
  }

  toWorld({ x, z }: Point): Point {
    return { x: this.centre.x + (x - this.size.width / 2) / this.scale, z: this.centre.z + (z - this.size.height / 2) / this.scale };
  }

  #allowed(scale: number): number {
    return Math.max(this.#leastScale, Math.min(closest, scale));
  }

  #withoutVoid(at: number, beforePx: number, afterPx: number): number {
    const least = beforePx / this.scale - this.#half;
    const most = this.#half - afterPx / this.scale;
    return least < most ? Math.min(most, Math.max(least, at)) : (least + most) / 2;
  }
}

function spanToSee(car: Point, target: Point, { width, height }: Size): number {
  const shorter = Math.min(width, height);
  const across = Math.abs(target.x - car.x) / (width / 2 - rim.side);
  const down = Math.abs(target.z - car.z) / (height / 2 - (target.z < car.z ? rim.top : rim.bottom));
  return Math.max(across, down) * shorter;
}
