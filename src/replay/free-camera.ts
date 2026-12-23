import settings from "../../config/replay.json";
import type { FilmedPoint } from "./film";
import type { CameraPose } from "./shots";
import type { Sight } from "./sight";

export type FreeMove = { forward: number; right: number; up: number; turn: number; tilt: number; zoom: number };

const { fov: fovRange, steepest, farthestM, groundGapM, wallGapM } = settings.photo;
const UPRIGHT: FilmedPoint = { x: 0, y: 1, z: 0 };
const AIM_M = 10;

export class FreeCamera {
  readonly #sight: Pick<Sight, "groundAt" | "isOpen">;
  readonly #centre: FilmedPoint;
  #eye: FilmedPoint;
  #heading: number;
  #tilt: number;
  #fov: number;

  constructor({ eye, aim, fov }: CameraPose, centre: FilmedPoint, sight: Pick<Sight, "groundAt" | "isOpen">) {
    this.#sight = sight;
    this.#centre = centre;
    this.#eye = eye;
    const [x, y, z] = [aim.x - eye.x, aim.y - eye.y, aim.z - eye.z];
    this.#heading = Math.atan2(x, -z);
    this.#tilt = Math.atan2(y, Math.hypot(x, z));
    this.#fov = fov;
  }

  get pose(): CameraPose {
    const { x, y, z } = this.#facing();
    const { x: eyeX, y: eyeY, z: eyeZ } = this.#eye;
    return { eye: this.#eye, aim: { x: eyeX + x * AIM_M, y: eyeY + y * AIM_M, z: eyeZ + z * AIM_M }, up: UPRIGHT, fov: this.#fov };
  }

  move({ forward, right, up, turn, tilt, zoom }: FreeMove): void {
    const calm = this.#fov / fovRange[1];
    this.#heading += turn * calm;
    this.#tilt = clamp(this.#tilt + tilt * calm, -steepest, steepest);
    this.#fov = clamp(this.#fov * Math.exp(-zoom), fovRange[0], fovRange[1]);
    const facing = this.#facing();
    const [sin, cos] = [Math.sin(this.#heading), Math.cos(this.#heading)];
    this.#slide(facing.x * forward + cos * right, facing.y * forward + up, facing.z * forward + sin * right);
  }

  #facing(): FilmedPoint {
    const flat = Math.cos(this.#tilt);
    return { x: Math.sin(this.#heading) * flat, y: Math.sin(this.#tilt), z: -Math.cos(this.#heading) * flat };
  }

  #slide(dx: number, dy: number, dz: number): void {
    const { x, y, z } = this.#eye;
    const isStuck = !this.#sight.isOpen(this.#eye, wallGapM);
    const ways = [{ x: x + dx, y: y + dy, z: z + dz }, { x: x + dx, y: y + dy, z }, { x, y: y + dy, z: z + dz }, { x, y: y + dy, z }];
    const spots = ways.map((spot) => this.#aboveGround(spot));
    this.#eye = spots.find((spot) => this.#isNear(spot) && (isStuck || this.#sight.isOpen(spot, wallGapM))) ?? this.#eye;
  }

  #aboveGround(spot: FilmedPoint): FilmedPoint {
    return { ...spot, y: Math.max(spot.y, this.#sight.groundAt({ ...spot, y: this.#eye.y }) + groundGapM) };
  }

  #isNear(spot: FilmedPoint): boolean {
    const distanceOf = ({ x, y, z }: FilmedPoint) => Math.hypot(x - this.#centre.x, y - this.#centre.y, z - this.#centre.z);
    return distanceOf(spot) <= Math.max(farthestM, distanceOf(this.#eye));
  }
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
