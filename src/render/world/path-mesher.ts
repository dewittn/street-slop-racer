import type { Point } from "../../geo/projection";
import settings from "../../../config/scenery.json";
import type { City } from "../../world/city";
import type { Path } from "../../world/paths";
import { besidePath, isAisle, stallLines, Stalls } from "../../world/stalls";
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
const STALL_REACH_M = Math.hypot(stall.depthM, stall.widthM) / 2;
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
  readonly #stalls: Stalls;

  constructor(city: City) {
    this.#city = city;
    this.#land = new DrawnLand(city.ground.terrain);
    this.#stalls = new Stalls(city);
  }

  lay({ path, from, to }: PathSpan, builder: MeshBuilder): void {
    const reach = path.widthM / 2 + (isAisle(path) ? stall.depthM : 0);
    const { surface, tint } = coats[path.surface];
    builder.covered(surface).shaded(1).tinted(tint);
    let previous: Row | undefined;
    for (const s of evenly(from, to, style.rowM)) {
      const row = evenly(-reach, reach, style.columnM).map((offset) => {
        const spot = besidePath(path, s, offset);
        const isStall = Math.abs(offset) > path.widthM / 2;
        return this.#stalls.isOnLand(spot) && !(isStall && this.#isLawn(spot)) ? this.#put(builder, spot, style.liftM) : undefined;
      });
      if (previous) join(builder, previous, row);
      previous = row;
    }
  }

  markStalls({ path, from, to }: PathSpan, builder: MeshBuilder): void {
    if (!isAisle(path)) return;
    builder.covered(PAINT).shaded(1).tinted(WHITE);
    const [near, far] = [path.widthM / 2, path.widthM / 2 + stall.depthM];
    for (const s of stallLines(path, from, to)) {
      for (const side of [-1, 1]) {
        if ([near, far].every((offset) => this.#isStallAt(path, besidePath(path, s, side * offset)))) this.#paintLine(builder, path, s, [side * near, side * far]);
      }
    }
  }

  #paintLine(builder: MeshBuilder, path: Path, s: number, [near, far]: [number, number]): void {
    let previous: Row | undefined;
    for (const offset of evenly(Math.min(near, far), Math.max(near, far), style.columnM)) {
      const row = [1, -1].map((edge) => this.#put(builder, besidePath(path, s + (edge * stall.lineM) / 2, offset), style.liftM * 2));
      if (previous) join(builder, previous, row);
      previous = row;
    }
  }

  #isStallAt(path: Path, spot: Point): boolean {
    return this.#stalls.isFreeAt(path, spot) && !this.#isLawn(spot);
  }

  #isLawn(spot: Point): boolean {
    const { cover, parked } = this.#city;
    if (!cover.isSeenGreen(spot)) return false;
    let isTaken = false;
    parked.forEachNear(spot.x, spot.z, STALL_REACH_M, () => (isTaken = true));
    return !isTaken;
  }

  #put(builder: MeshBuilder, spot: Point, liftM: number): number {
    builder.facing(...terrainNormal(this.#city.ground, spot));
    return builder.vertex(spot.x, this.#land.at(spot) + liftM, spot.z, spot.x, spot.z);
  }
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
