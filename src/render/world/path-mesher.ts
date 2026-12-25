import { pointBox } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { SpatialGrid } from "../../geo/spatial-grid";
import settings from "../../../config/scenery.json";
import type { City } from "../../world/city";
import type { Path } from "../../world/paths";
import { DrawnLand } from "./drawn-land";
import { linear, look, type Rgb } from "./look";
import type { MeshBuilder, Surface } from "./mesh-builder";
import { terrainNormal } from "./street-frame";
import { photoLayer } from "./surface/photo-files";

export type PathSpan = { path: Path; from: number; to: number };
type Row = (number | undefined)[];
type Coat = { surface: Surface; tint: Rgb };

const { paths: style, markings } = look;
const { stall } = settings.paths;
const TURN_REACH_M = 0.8;
const GRID_CELL_M = 25;
const PAINT: Surface = { photo: photoLayer("asphalt") };
const WHITE = linear(markings.white);
const coats = Object.fromEntries(
  Object.entries(style.surfaces).map(([name, { photo, tint }]) => [name, { surface: { photo: photoLayer(photo) }, tint: linear(tint) }]),
) as Record<Path["surface"], Coat>;

export function spansOf(path: Path): PathSpan[] {
  const count = Math.ceil(path.line.length / style.spanM);
  const at = (i: number) => (path.line.length * i) / count;
  return Array.from({ length: count }, (_, i) => ({ path, from: at(i), to: at(i + 1) }));
}

export class PathMesher {
  readonly #city: City;
  readonly #land: DrawnLand;
  readonly #aisles = new SpatialGrid<Path>(GRID_CELL_M);

  constructor(city: City) {
    this.#city = city;
    this.#land = new DrawnLand(city.ground.terrain);
    for (const path of city.paths.filter(isAisle)) {
      for (const spot of path.line.resampled(style.rowM)) this.#aisles.insert(path, pointBox(spot));
    }
  }

  lay({ path, from, to }: PathSpan, builder: MeshBuilder): void {
    const reach = path.widthM / 2 + (isAisle(path) ? stall.depthM : 0);
    const { surface, tint } = coats[path.surface];
    builder.covered(surface).shaded(1).tinted(tint);
    let previous: Row | undefined;
    for (const s of evenly(from, to, style.rowM)) {
      const row = evenly(-reach, reach, style.columnM).map((offset) => {
        const spot = spotAt(path, s, offset);
        const isStall = Math.abs(offset) > path.widthM / 2;
        return this.#isInSight(spot) && !(isStall && this.#city.cover.isSeenGreen(spot)) ? this.#put(builder, spot, style.liftM) : undefined;
      });
      if (previous) join(builder, previous, row);
      previous = row;
    }
  }

  markStalls({ path, from, to }: PathSpan, builder: MeshBuilder): void {
    if (!isAisle(path)) return;
    builder.covered(PAINT).shaded(1).tinted(WHITE);
    const [near, far] = [path.widthM / 2, path.widthM / 2 + stall.depthM];
    const last = Math.min(to, path.line.length - stall.endGapM);
    for (let i = Math.ceil(Math.max(from, stall.endGapM) / stall.widthM); i * stall.widthM < last; i++) {
      const s = i * stall.widthM;
      for (const side of [-1, 1]) {
        if ([near, far].every((offset) => this.#isStallAt(path, spotAt(path, s, side * offset)))) this.#paintLine(builder, path, s, [side * near, side * far]);
      }
    }
  }

  #paintLine(builder: MeshBuilder, path: Path, s: number, [near, far]: [number, number]): void {
    let previous: Row | undefined;
    for (const offset of evenly(Math.min(near, far), Math.max(near, far), style.columnM)) {
      const row = [1, -1].map((edge) => this.#put(builder, spotAt(path, s + (edge * stall.lineM) / 2, offset), style.liftM * 2));
      if (previous) join(builder, previous, row);
      previous = row;
    }
  }

  #isStallAt(path: Path, spot: Point): boolean {
    const { cover, roads } = this.#city;
    if (!this.#isInSight(spot) || cover.isSeenGreen(spot) || !roads.isClearOfRoads(spot, stall.roadGapM)) return false;
    return [...this.#aisles.near(spot.x, spot.z, stall.depthM)].every((other) => other === path || other.line.nearest(spot).distance > other.widthM / 2);
  }

  #isInSight({ x, z }: Point): boolean {
    const { cover, ground, half } = this.#city;
    if (Math.max(Math.abs(x), Math.abs(z)) > half) return false;
    return !ground.terrain.isShapedAt(x, z) && cover.kindAt(ground.terrain.indexAt(x, z)) !== "water";
  }

  #put(builder: MeshBuilder, spot: Point, liftM: number): number {
    builder.facing(...terrainNormal(this.#city.ground, spot));
    return builder.vertex(spot.x, this.#land.at(spot) + liftM, spot.z, spot.x, spot.z);
  }
}

function isAisle({ kind }: Path): boolean {
  return kind === "parking_aisle";
}

function spotAt({ line }: Path, s: number, offset: number): Point {
  const { x, z, dirX, dirZ } = line.smoothAt(s, TURN_REACH_M);
  return { x: x - dirZ * offset, z: z + dirX * offset };
}

function join(builder: MeshBuilder, near: Row, far: Row): void {
  for (let i = 0; i < near.length - 1; i++) {
    const [a, b, c, d] = [near[i], near[i + 1], far[i + 1], far[i]];
    if (a !== undefined && b !== undefined && c !== undefined && d !== undefined) builder.quad(a, b, c, d);
  }
}

function evenly(from: number, to: number, stepM: number): number[] {
  const count = Math.max(1, Math.ceil((to - from) / stepM));
  return Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);
}
