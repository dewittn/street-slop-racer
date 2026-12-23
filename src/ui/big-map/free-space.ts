import type { Box } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { SpatialGrid } from "../../geo/spatial-grid";

export type Disc = Point & { radius: number };
export type Strip = Point & { angle: number; width: number; height: number };

const GRID_PX = 64;

export class FreeSpace {
  readonly #taken = new SpatialGrid<Disc>(GRID_PX);

  block(disc: Disc): void {
    const { x, z, radius } = disc;
    this.#taken.insert(disc, { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius });
  }

  blockBox({ minX, maxX, minZ, maxZ }: Box): void {
    const strip = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, width: maxX - minX, height: maxZ - minZ, angle: 0 };
    const upright = { ...strip, width: strip.height, height: strip.width, angle: Math.PI / 2 };
    for (const disc of discsUnder(strip.width >= strip.height ? strip : upright, 0)) this.block(disc);
  }

  claim(strip: Strip, gap: number): boolean {
    const discs = discsUnder(strip, gap);
    if (discs.some((disc) => this.#isTaken(disc))) return false;
    for (const disc of discs) this.block(disc);
    return true;
  }

  #isTaken({ x, z, radius }: Disc): boolean {
    let isHit = false;
    this.#taken.forEachNear(x, z, radius, (other) => {
      isHit ||= Math.hypot(other.x - x, other.z - z) < other.radius + radius;
    });
    return isHit;
  }
}

function discsUnder({ x, z, angle, width, height }: Strip, gap: number): Disc[] {
  const count = Math.max(2, Math.ceil(width / height) + 1);
  const reach = Math.max(0, (width - height) / 2);
  return Array.from({ length: count }, (_, i) => {
    const along = (i / (count - 1) - 0.5) * reach * 2;
    return { x: x + Math.cos(angle) * along, z: z + Math.sin(angle) * along, radius: height / 2 + gap / 2 };
  });
}
