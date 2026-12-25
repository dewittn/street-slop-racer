import settings from "../../config/scenery.json";
import { layeredNoise } from "../geo/noise";
import { boxOf, signedArea } from "../geo/polygon";
import type { Point } from "../geo/projection";
import type { Block, BlockMap } from "./blocks";
import type { Building } from "./buildings";
import type { CitySurvey } from "./city";
import { GreenMap } from "./green-map";
import type { Ground } from "./ground";
import type { Landscape, Surface, SurfaceKind } from "./landscape";
import type { Terrain } from "./terrain";
import type { TreeSurvey } from "./tree-survey";

type LandSources = { ground: Ground; landscape: Landscape; buildings: readonly Building[]; blocks: BlockMap; survey?: CitySurvey };

const KINDS = Object.keys(settings.ground) as SurfaceKind[];
const { greenPatchM, greenEdge, builtReachM } = settings;
const { seenGreenAbove, shadedByBlockAbove, shadedBuiltBelow, parkBareShare } = settings.greenness;
const PLANTED: readonly (SurfaceKind | undefined)[] = ["park", "grass", "garden", "wood", "meadow", "scrub"];
const DECK_SAMPLE_M = 4;
const DECK_MARGIN_M = 8;
const NOISE_START = 90;

export class LandCover {
  readonly #terrain: Terrain;
  readonly #blocks: BlockMap;
  readonly #codes: Uint8Array;
  readonly #isBuilt: Uint8Array;
  readonly #isUnderDeck: Uint8Array;
  readonly #isShaded: Uint8Array;
  readonly #green?: GreenMap;

  constructor({ ground, landscape, buildings, blocks, survey = {} }: LandSources) {
    this.#terrain = ground.terrain;
    this.#blocks = blocks;
    const size = this.#terrain.heights.length;
    this.#codes = new Uint8Array(size);
    this.#isBuilt = new Uint8Array(size);
    this.#isUnderDeck = new Uint8Array(size);
    this.#isShaded = new Uint8Array(size);
    for (const surface of paintingOrder(landscape.surfaces)) this.#paint(surface);
    for (const building of buildings) this.#markBuilt(building);
    for (const { edge, line } of ground.decks) {
      const reach = edge.halfWidth + DECK_MARGIN_M;
      for (const { x, z } of line.resampled(DECK_SAMPLE_M)) this.#fill(this.#isUnderDeck, x - reach, x + reach, z - reach, z + reach);
    }
    if (survey.greenness) this.#green = this.#readGreenness(survey.greenness, buildings);
    if (this.#green && survey.trees) this.#markShade(survey.trees);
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
    return this.#green ? this.#seenShareAt(this.#green, point) : this.guessedShareAt(point);
  }

  guessedShareAt(point: Point): number {
    const patch = layeredNoise(point.x / greenPatchM + NOISE_START, point.z / greenPatchM + NOISE_START, 2);
    return Math.min(1, Math.max(0, (this.blockAt(point).green - patch) / greenEdge + 0.5));
  }

  isSeenGreen(point: Point): boolean {
    const index = this.#terrain.indexAt(point.x, point.z);
    return this.#green !== undefined && this.#isShaded[index] === 0 && this.#green.shareAt(index) > seenGreenAbove;
  }

  bareShareAt(index: number): number {
    if (!this.#green || this.#isShaded[index] > 0) return 0;
    return PLANTED.includes(this.kindAt(index)) ? (1 - this.#green.shareAt(index)) * parkBareShare : 0;
  }

  #seenShareAt(green: GreenMap, point: Point): number {
    const index = this.#terrain.indexAt(point.x, point.z);
    if (this.#isShaded[index] > 0) {
      const hasLawns = this.blockAt(point).green > shadedByBlockAbove && this.#blocks.builtShareAt(point) < shadedBuiltBelow;
      return hasLawns ? 1 : 0;
    }
    return green.shareAt(index);
  }

  #readGreenness(greenness: Uint8Array, buildings: readonly Building[]): GreenMap | undefined {
    const isRoofed = new Uint8Array(greenness.length);
    for (const building of buildings) this.#terrain.forEachVertexInside(building, (index) => (isRoofed[index] = 1));
    const isPlanted = (index: number) => PLANTED.includes(this.kindAt(index));
    return GreenMap.from({ greenness, terrain: this.#terrain, isPlanted, isBuilt: (index) => isRoofed[index] > 0 });
  }

  #markShade(trees: TreeSurvey): void {
    for (let i = 0; i < trees.count; i++) {
      const { x, z, crownM } = trees.treeAt(i);
      this.#fill(this.#isShaded, x - crownM, x + crownM, z - crownM, z + crownM);
    }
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
