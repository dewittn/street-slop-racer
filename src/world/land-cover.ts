import settings from "../../config/scenery.json";
import { layeredNoise } from "../geo/noise";
import { boxOf, signedArea } from "../geo/polygon";
import type { Point } from "../geo/projection";
import type { Block, BlockMap } from "./blocks";
import type { Building } from "./buildings";
import type { Ground } from "./ground";
import type { Landscape, Surface, SurfaceKind } from "./landscape";
import type { Terrain } from "./terrain";

type LandSources = { ground: Ground; landscape: Landscape; buildings: readonly Building[]; blocks: BlockMap };

const KINDS = Object.keys(settings.ground) as SurfaceKind[];
const { greenPatchM, greenEdge, builtReachM } = settings;
const DECK_SAMPLE_M = 4;
const DECK_MARGIN_M = 8;
const NOISE_START = 90;

export class LandCover {
  readonly #terrain: Terrain;
  readonly #blocks: BlockMap;
  readonly #codes: Uint8Array;
  readonly #isBuilt: Uint8Array;
  readonly #isUnderDeck: Uint8Array;

  constructor({ ground, landscape, buildings, blocks }: LandSources) {
    this.#terrain = ground.terrain;
    this.#blocks = blocks;
    const size = this.#terrain.heights.length;
    this.#codes = new Uint8Array(size);
    this.#isBuilt = new Uint8Array(size);
    this.#isUnderDeck = new Uint8Array(size);
    for (const surface of paintingOrder(landscape.surfaces)) this.#paint(surface);
    for (const building of buildings) this.#markBuilt(building);
    for (const { edge, line } of ground.decks) {
      const reach = edge.halfWidth + DECK_MARGIN_M;
      for (const { x, z } of line.resampled(DECK_SAMPLE_M)) this.#fill(this.#isUnderDeck, x - reach, x + reach, z - reach, z + reach);
    }
  }

  kindAt(index: number): SurfaceKind | undefined {
    return KINDS[this.#codes[index] - 1];
  }

  isBuiltAt(index: number): boolean {
    return this.#isBuilt[index] > 0;
  }

  isNearRoad(index: number): boolean {
    return this.#isUnderDeck[index] > 0 || this.#terrain.isByRoad(index);
  }

  isNearDeck(index: number): boolean {
    return this.#isUnderDeck[index] > 0;
  }

  blockAt(point: Point): Block {
    return this.#blocks.at(point);
  }

  greenShareAt(point: Point): number {
    const patch = layeredNoise(point.x / greenPatchM + NOISE_START, point.z / greenPatchM + NOISE_START, 2);
    return Math.min(1, Math.max(0, (this.blockAt(point).green - patch) / greenEdge + 0.5));
  }

  #paint(surface: Surface): void {
    const code = KINDS.indexOf(surface.kind) + 1;
    this.#terrain.forEachVertexInside(surface, (index) => (this.#codes[index] = code));
  }

  #markBuilt({ ring }: Building): void {
    const { minX, maxX, minZ, maxZ } = boxOf(ring);
    this.#fill(this.#isBuilt, minX - builtReachM, maxX + builtReachM, minZ - builtReachM, maxZ + builtReachM);
  }

  #fill(marks: Uint8Array, minX: number, maxX: number, minZ: number, maxZ: number): void {
    const [first, last] = [this.#terrain.slotAt(minX), this.#terrain.slotAt(maxX) + 1];
    const { cells } = this.#terrain.shape;
    for (let row = this.#terrain.slotAt(minZ); row <= this.#terrain.slotAt(maxZ); row++) marks.fill(1, row * cells + first, row * cells + last);
  }
}

function paintingOrder(surfaces: readonly Surface[]): Surface[] {
  const sized = surfaces.map((surface) => ({ surface, size: surface.kind === "water" ? 0 : Math.abs(signedArea(surface.ring)) }));
  return sized.sort((a, b) => b.size - a.size).map(({ surface }) => surface);
}
