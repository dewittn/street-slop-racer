import type * as THREE from "three";
import { segmentsCross } from "../../../geo/polyline";
import type { Wall } from "../../../world/city";

export type Obstacles = { forEachNear(x: number, z: number, radius: number, visit: (wall: Wall) => void): void };

const SLIDE_KEPT = 0.8;
const GAP_M = 0.12;

export class WallBounce {
  readonly #obstacles: Obstacles;
  readonly #from = { x: 0, z: 0 };
  readonly #to = { x: 0, z: 0 };
  #y = 0;
  #nearest = 1;
  #wall?: Wall;

  constructor(obstacles: Obstacles) {
    this.#obstacles = obstacles;
  }

  advance(position: THREE.Vector3, velocity: THREE.Vector3, bounce: number, dt: number): void {
    const wall = this.#firstBetween(position, position.x + velocity.x * dt, position.z + velocity.z * dt, position.y);
    position.y += velocity.y * dt;
    if (!wall) {
      position.x = this.#to.x;
      position.z = this.#to.z;
      return;
    }
    const { x, z } = normalOf(wall);
    const into = velocity.x * x + velocity.z * z;
    velocity.x = (velocity.x - x * into) * SLIDE_KEPT - x * into * bounce;
    velocity.z = (velocity.z - z * into) * SLIDE_KEPT - z * into * bounce;
  }

  keepOnSide(fromX: number, fromZ: number, position: THREE.Vector3): void {
    const { x, z } = position;
    position.x = fromX;
    position.z = fromZ;
    const wall = this.#firstBetween(position, x, z, position.y);
    const reach = Math.hypot(x - fromX, z - fromZ) || 1;
    const share = wall ? Math.max(0, this.#nearest - GAP_M / reach) : 1;
    position.x = fromX + (x - fromX) * share;
    position.z = fromZ + (z - fromZ) * share;
  }

  #firstBetween(from: THREE.Vector3, toX: number, toZ: number, y: number): Wall | undefined {
    this.#from.x = from.x;
    this.#from.z = from.z;
    this.#to.x = toX;
    this.#to.z = toZ;
    this.#y = y;
    this.#nearest = 1;
    this.#wall = undefined;
    this.#obstacles.forEachNear(from.x, from.z, Math.hypot(toX - from.x, toZ - from.z) + 0.1, this.#check);
    return this.#wall;
  }

  readonly #check = (wall: Wall): void => {
    if (this.#y < wall.minY || this.#y > wall.maxY) return;
    const t = segmentsCross(this.#from, this.#to, wall.a, wall.b);
    if (t === undefined || t > this.#nearest) return;
    this.#nearest = t;
    this.#wall = wall;
  };
}

function normalOf({ a, b }: Wall): { x: number; z: number } {
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: (b.z - a.z) / length, z: (a.x - b.x) / length };
}
