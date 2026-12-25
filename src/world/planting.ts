import settings from "../../config/scenery.json";
import { layeredNoise } from "../geo/noise";
import { boxOf, isInsideBox, isInsidePolygon, pointBox, type Box } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { createRandom, rangeOf, type Random } from "../geo/random";
import { SpatialGrid } from "../geo/spatial-grid";
import { BuildingIndex } from "./building-index";
import type { Habitat, PlacedBuilding, Prop } from "./city";
import type { Ground } from "./ground";
import type { LandCover } from "./land-cover";
import type { Landscape, Surface } from "./landscape";
import type { Path } from "./paths";
import type { RoadIndex } from "./road-index";
import { alongSidewalk, type RoadEdge, type RoadNetwork } from "./road-network";
import type { SurveyedTree, TreeSurvey } from "./tree-survey";

export type Bush = Point & { y: number; heading: number; scale: number };
export type PlantingSite = {
  network: RoadNetwork;
  roads: RoadIndex;
  buildings: readonly PlacedBuilding[];
  ground: Ground;
  landscape: Landscape;
  cover: LandCover;
  paths: readonly Path[];
  survey?: TreeSurvey;
};

type Growth = { treesPerM2: number; bushesPerM2: number; habitat: Habitat };
type Bed = { box: Box; firstId: number; random: Random; trees: Prop[] };

const { planting, streetTrees, surveyed, ground: soils } = settings;
const SEED = 20461;
const SEED_STRIDE = 7919;
const BUSH_SEED = 90173;
const FIRST_TREE_ID = 2 ** 20;
const FIRST_SURVEYED_ID = 2 ** 25;
const NUDGE_TURNS = 8;
const USUAL_HEIGHT_M = 7.4;
const TREES_PER_CELL = 1024;
const TREE_RADIUS_M = 0.35;
const PATH_CELL_M = 10;
const M2_PER_HA = 10_000;
const NOTHING: Growth = { treesPerM2: 0, bushesPerM2: 0, habitat: "park" };
const GROVE_EDGES = [0.36, 0.64];

export class Planting {
  readonly #site: PlantingSite;
  readonly #half: number;
  readonly #perSide: number;
  readonly #buildings: BuildingIndex<PlacedBuilding>;
  readonly #waters = new SpatialGrid<Surface>(planting.cellM);
  readonly #mapped = new SpatialGrid<Point>(planting.cellM);
  readonly #paths = new SpatialGrid<Path>(PATH_CELL_M);
  readonly #surveyed = new Map<number, SurveyedTree[]>();
  readonly #trees = new Map<number, readonly Prop[]>();

  constructor(site: PlantingSite) {
    this.#site = site;
    this.#half = site.survey ? site.ground.terrain.shape.half : site.network.half;
    this.#perSide = Math.ceil((this.#half * 2) / planting.cellM);
    this.#buildings = new BuildingIndex(site.buildings);
    for (const surface of site.landscape.surfaces) {
      if (surface.kind === "water") this.#waters.insert(surface, boxOf(surface.ring));
    }
    for (const tree of site.landscape.trees) this.#mapped.insert(tree, pointBox(tree));
    for (const path of site.paths) {
      for (const spot of path.line.resampled(PATH_CELL_M / 2)) this.#paths.insert(path, pointBox(spot));
    }
    if (site.survey) this.#sortSurvey(site.survey);
  }

  get isSurveyed(): boolean {
    return this.#site.survey !== undefined;
  }

  cellsWithin(box: Box): number[] {
    const [firstColumn, lastColumn] = [this.#slot(box.minX), this.#slot(box.maxX)];
    const keys: number[] = [];
    for (let row = this.#slot(box.minZ); row <= this.#slot(box.maxZ); row++) {
      for (let column = firstColumn; column <= lastColumn; column++) keys.push(row * this.#perSide + column);
    }
    return keys;
  }

  treesIn(cell: number): readonly Prop[] {
    const known = this.#trees.get(cell);
    if (known) return known;
    const box = this.#boxOf(cell);
    const firstId = (this.#site.survey ? FIRST_SURVEYED_ID : FIRST_TREE_ID) + cell * TREES_PER_CELL;
    const bed: Bed = { box, firstId, random: createRandom(SEED + cell * SEED_STRIDE), trees: [] };
    if (this.#site.survey) this.#plantSurveyed(bed, this.#surveyed.get(cell) ?? []);
    this.#plantMapped(bed);
    if (!this.#site.survey) this.#plantGuessed(bed);
    this.#trees.set(cell, bed.trees);
    return bed.trees;
  }

  bushesIn(cell: number): Bush[] {
    const { cover } = this.#site;
    const random = createRandom(BUSH_SEED + cell * SEED_STRIDE);
    const bushes: Bush[] = [];
    forEachSpot(this.#boxOf(cell), random, (spot, roll) => {
      if (roll >= this.#growthAt(spot, cover.greenShareAt(spot)).bushesPerM2 || !this.#isOpen(spot, planting.roadGapM, planting.bushWallGapM) || this.#isOnPath(spot)) return;
      bushes.push({ ...spot, y: this.#heightAt(spot), heading: random() * Math.PI * 2, scale: rangeOf(planting.bushScale, random) });
    });
    return bushes;
  }

  #sortSurvey(survey: TreeSurvey): void {
    for (let i = 0; i < survey.count; i++) {
      const tree = survey.treeAt(i);
      if (tree.heightM < surveyed.smallestM) continue;
      const cell = this.#slot(tree.z) * this.#perSide + this.#slot(tree.x);
      const others = this.#surveyed.get(cell);
      if (others) others.push(tree);
      else this.#surveyed.set(cell, [tree]);
    }
  }

  #plantSurveyed(bed: Bed, trees: readonly SurveyedTree[]): void {
    const { trunkPerM, trunkM, mostSpread } = surveyed;
    for (const tree of trees) {
      const spot = this.#footingFor(tree, bed.box);
      if (!spot) continue;
      const { heightM } = tree;
      const crownM = Math.min(tree.crownM, heightM * mostSpread);
      const radius = Math.min(trunkM[1], Math.max(trunkM[0], heightM * trunkPerM));
      this.#addTree(bed, spot, heightM / USUAL_HEIGHT_M, this.#habitatAt(spot), { size: { heightM, crownM }, radius });
    }
  }

  #footingFor({ x, z }: Point, box: Box): Point | undefined {
    const { nudgesM, roadGapM, wallGapM } = surveyed;
    const spots = [0, ...nudgesM].flatMap((reach) =>
      Array.from({ length: reach === 0 ? 1 : NUDGE_TURNS }, (_, turn) => {
        const angle = (turn / NUDGE_TURNS) * Math.PI * 2;
        return { x: x + Math.cos(angle) * reach, z: z + Math.sin(angle) * reach };
      }),
    );
    return spots.find((spot) => isInsideBox(spot, box) && this.#isOpen(spot, roadGapM, wallGapM));
  }

  #habitatAt(spot: Point): Habitat {
    const { cover, ground, roads } = this.#site;
    const index = ground.terrain.indexAt(spot.x, spot.z);
    const kind = cover.kindAt(index);
    if (kind) return kind === "wood" ? "wood" : "park";
    return cover.isNearRoad(index) && !roads.isClearOfRoads(spot, surveyed.streetReachM) ? "street" : "yard";
  }

  #plantGuessed(bed: Bed): void {
    for (const edge of this.#site.roads.edgesWithin(bed.box)) this.#plantStreet(bed, edge);
    this.#plantGround(bed);
  }

  #plantMapped(bed: Bed): void {
    const isKnown = (tree: Point) => bed.trees.some(({ x, z }) => Math.hypot(tree.x - x, tree.z - z) < surveyed.mappedReachM);
    for (const tree of this.#mapped.within(bed.box)) {
      if (!isInsideBox(tree, bed.box) || !this.#isOpen(tree, streetTrees.roadGapM, streetTrees.wallGapM)) continue;
      if (this.#site.survey && isKnown(tree)) continue;
      this.#addTree(bed, tree, rangeOf(streetTrees.scale, bed.random), "street");
    }
  }

  #plantStreet(bed: Bed, edge: RoadEdge): void {
    if (!edge.hasSidewalk || edge.isBridge) return;
    const { cover, network } = this.#site;
    const random = createRandom(SEED - edge.id * SEED_STRIDE);
    alongSidewalk(network, edge, streetTrees.spacingM, (s) => {
      for (const side of [-1, 1]) {
        const [chance, size] = [random(), rangeOf(streetTrees.scale, random)];
        const spot = edge.line.offsetAt(s, side * (edge.halfWidth + streetTrees.kerbGapM));
        if (!isInsideBox(spot, bed.box) || chance > cover.blockAt(spot).streetTreeChance || this.#isByMappedTree(spot)) continue;
        if (this.#isOpen(spot, streetTrees.roadGapM, streetTrees.wallGapM)) this.#addTree(bed, spot, size, "street");
      }
    });
  }

  #plantGround(bed: Bed): void {
    const { treeScale, tightScale, roadGapM, treeWallGapM, tightWallGapM } = planting;
    const { cover } = this.#site;
    forEachSpot(bed.box, bed.random, (spot, roll) => {
      const { treesPerM2, habitat } = this.#growthAt(spot, cover.guessedShareAt(spot));
      if (roll >= treesPerM2) return;
      if (this.#isOpen(spot, roadGapM, treeWallGapM)) this.#addTree(bed, spot, rangeOf(treeScale, bed.random), habitat);
      else if (this.#isOpen(spot, roadGapM, tightWallGapM)) this.#addTree(bed, spot, rangeOf(tightScale, bed.random), habitat);
    });
  }

  #growthAt(spot: Point, greenShare: number): Growth {
    const { cover, ground } = this.#site;
    const kind = cover.kindAt(ground.terrain.indexAt(spot.x, spot.z));
    if (!kind) {
      const share = greenShare / M2_PER_HA;
      const { treesPerHa, bushesPerHa } = cover.blockAt(spot);
      return { treesPerM2: treesPerHa * share, bushesPerM2: bushesPerHa * share, habitat: "yard" };
    }
    const { treesPerHa, bushesPerHa, groves } = soils[kind];
    if (treesPerHa + bushesPerHa === 0) return NOTHING;
    const share = (1 + (groveAt(spot) - 1) * groves) / M2_PER_HA;
    return { treesPerM2: treesPerHa * share, bushesPerM2: bushesPerHa * share, habitat: kind === "wood" ? "wood" : "park" };
  }

  #isOnPath(spot: Point): boolean {
    for (const { line, widthM } of this.#paths.near(spot.x, spot.z, PATH_CELL_M)) {
      if (line.nearest(spot).distance < widthM / 2 + planting.bushPathGapM) return true;
    }
    return false;
  }

  #isOpen(point: Point, roadGap: number, wallGap: number): boolean {
    const { roads, ground, landscape, cover } = this.#site;
    if (Math.max(Math.abs(point.x), Math.abs(point.z)) > this.#half) return false;
    const index = ground.terrain.indexAt(point.x, point.z);
    if (cover.kindAt(index) === "water") return false;
    if (cover.isBuiltAt(index) && !this.#buildings.isClearOf(point, wallGap)) return false;
    if (cover.isNearRoad(index) && !roads.isClearOfRoads(point, roadGap)) return false;
    if (landscape.hasCoastline && this.#heightAt(point) < ground.terrain.seaLevel + planting.shoreRiseM) return false;
    let isDry = true;
    this.#waters.forEachNear(point.x, point.z, 0, (water) => (isDry &&= !isInsidePolygon(point, water)));
    return isDry;
  }

  #isByMappedTree({ x, z }: Point): boolean {
    let isBy = false;
    this.#mapped.forEachNear(x, z, streetTrees.mappedReachM, (tree) => (isBy ||= Math.hypot(tree.x - x, tree.z - z) < streetTrees.mappedReachM));
    return isBy;
  }

  #addTree({ firstId, random, trees }: Bed, { x, z }: Point, scale: number, habitat: Habitat, known: Partial<Prop> = {}): void {
    if (trees.length >= TREES_PER_CELL) return;
    const heading = random() * Math.PI * 2;
    const id = firstId + trees.length;
    trees.push({ id, kind: "tree", x, z, y: this.#heightAt({ x, z }), heading, scale, radius: TREE_RADIUS_M * scale, habitat, ...known });
  }

  #boxOf(cell: number): Box {
    const minX = (cell % this.#perSide) * planting.cellM - this.#half;
    const minZ = Math.floor(cell / this.#perSide) * planting.cellM - this.#half;
    return { minX, maxX: minX + planting.cellM, minZ, maxZ: minZ + planting.cellM };
  }

  #heightAt({ x, z }: Point): number {
    return this.#site.ground.terrain.at(x, z);
  }

  #slot(value: number): number {
    const slot = Math.floor((value + this.#half) / planting.cellM);
    return Math.min(this.#perSide - 1, Math.max(0, slot));
  }
}

function forEachSpot({ minX, maxX, minZ, maxZ }: Box, random: Random, visit: (spot: Point, roll: number) => void): void {
  const { stepM } = planting;
  for (let z = minZ; z < maxZ; z += stepM) {
    for (let x = minX; x < maxX; x += stepM) visit({ x: x + random() * stepM, z: z + random() * stepM }, random() / stepM ** 2);
  }
}

function groveAt({ x, z }: Point): number {
  const thickness = layeredNoise(x / planting.groveM, z / planting.groveM, 2);
  const [bare, full] = GROVE_EDGES;
  return Math.min(2, Math.max(0, ((thickness - bare) / (full - bare)) * 2));
}
