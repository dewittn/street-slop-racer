import settings from "../../config/parking.json";
import scenery from "../../config/scenery.json";
import street from "../../config/traffic.json";
import type { RaceSetup } from "../course/types";
import { isInsideBox, pointBox, type Box } from "../geo/polygon";
import type { Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { createRandom, pick, rangeOf, type Random } from "../geo/random";
import { SpatialGrid } from "../geo/spatial-grid";
import type { BuildingIndex } from "./building-index";
import type { City, DrivingSide, PlacedBuilding } from "./city";
import type { CityProps } from "./city-props";
import { kerbParkingOn } from "./kerbs";
import type { Path } from "./paths";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "./road-network";
import { besidePath, isAisle, stallLines, Stalls, type Lots } from "./stalls";

export type ParkedKind = keyof typeof settings.kinds;
export type ParkedCar = Point & { id: number; kind: ParkedKind; paint: string; y: number; heading: number; pitch: number; roll: number };
export type ParkingSite = Lots & {
  network: RoadNetwork;
  buildings: BuildingIndex<PlacedBuilding>;
  props: Pick<CityProps, "forEachNear">;
  drivingSide: DrivingSide;
};
export type Parking = Pick<ParkedCars, "forEachNear">;
type Row = { index: number; firstId: number; random: Random; cars: ParkedCar[] };
type Place = Point & { heading: number };
type Crookedness = { crookedM: number; crookedAngle: number };

export const NO_PARKED_CARS: Parking = { forEachNear: () => undefined };
export const PARKING_VERSION = settings.version;

const { cellM, kerb, lots, driveways } = settings;
const { stall } = scenery.paths;
const KINDS = Object.entries(settings.kinds) as [ParkedKind, number][];
export const FIRST_PARKED_ID = 2 ** 27;
const IDS_PER_ROW = 4096;
const SEED = 60013;
const SEED_STRIDE = 7919;
const PATH_CELL_M = 25;
const PATH_STEP_M = 4;
const CAR_CELL_M = 20;
const AXLE_M = 1.3;
const TRACK_M = 0.8;
const NEIGHBOUR_REACH_M = 35;
const TREE_REACH_M = 2.5;
const NEXT_AISLE_M = 14;
const CAR_REACH_M = 5;
const ROUND_PARTS_M = [-1.45, 0, 1.45];
const PARTS_APART_M = 2.1;

export class ParkedCars {
  readonly #site: ParkingSite;
  readonly #stalls: Stalls;
  readonly #paths = new SpatialGrid<Path>(PATH_CELL_M);
  readonly #rowOf: ReadonlyMap<Path, number>;
  readonly #openCells = new Set<string>();
  readonly #filled = new Set<number>();
  readonly #cars = new SpatialGrid<ParkedCar>(CAR_CELL_M);

  constructor(site: ParkingSite) {
    this.#site = site;
    this.#stalls = new Stalls(site);
    this.#rowOf = new Map(site.paths.map((path, i) => [path, site.network.edges.length + i]));
    for (const path of site.paths) {
      for (const spot of path.line.resampled(PATH_STEP_M)) this.#paths.insert(path, pointBox(spot));
    }
  }

  forEachNear(x: number, z: number, radius: number, visit: (car: ParkedCar) => void): void {
    const box = { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius };
    this.#open(box);
    this.#cars.forEachNear(x, z, radius, (car) => {
      if (isInsideBox(car, box)) visit(car);
    });
  }

  #open(box: Box): void {
    for (let row = Math.floor(box.minZ / cellM); row <= Math.floor(box.maxZ / cellM); row++) {
      for (let column = Math.floor(box.minX / cellM); column <= Math.floor(box.maxX / cellM); column++) {
        const cell = `${column},${row}`;
        if (this.#openCells.has(cell)) continue;
        this.#openCells.add(cell);
        this.#fill({ minX: column * cellM, maxX: (column + 1) * cellM, minZ: row * cellM, maxZ: (row + 1) * cellM });
      }
    }
  }

  #fill(box: Box): void {
    for (const edge of this.#site.roads.edgesWithin(box)) this.#fillRow(edge.id, (row) => this.#parkAtKerb(edge, row));
    for (const path of this.#paths.within(box)) this.#fillPathRow(path, this.#rowOf.get(path) ?? 0);
  }

  #fillPathRow(path: Path, index: number): void {
    this.#fillRow(index, (row) => {
      if (isAisle(path)) this.#parkInStalls(path, row);
      else if (path.kind === "driveway") this.#parkOnDriveway(path, row);
    });
  }

  #fillRow(index: number, park: (row: Row) => void): void {
    if (this.#filled.has(index)) return;
    this.#filled.add(index);
    const row: Row = { index, firstId: FIRST_PARKED_ID + index * IDS_PER_ROW, random: createRandom(SEED + index * SEED_STRIDE), cars: [] };
    park(row);
    for (const car of row.cars) this.#cars.insert(car, pointBox(car));
  }

  #parkAtKerb(edge: RoadEdge, row: Row): void {
    const { network, drivingSide } = this.#site;
    const parking = kerbParkingOn(edge, drivingSide);
    if (!parking) return;
    const from = junctionRadius(network, edge.from) + kerb.junctionGapM;
    const to = edge.line.length - junctionRadius(network, edge.to) - kerb.junctionGapM;
    const withTraffic = drivingSide === "right" ? 1 : -1;
    for (const side of parking.sides) {
      const heads = edge.isOneway || side === withTraffic ? 1 : -1;
      for (let s = from; s < to; s += rangeOf(kerb.spacingM, row.random)) {
        const pose = edge.line.offsetAt(s, side * parking.offset);
        const roll = row.random();
        if (roll > kerb.busy.share || roll > this.#kerbShareAt(edge.line.offsetAt(s, side * edge.halfWidth)) || !this.#isKerbFree(edge, pose)) continue;
        this.#addCar(row, pose, Math.atan2(pose.dirX * heads, -pose.dirZ * heads), kerb);
      }
    }
  }

  #kerbShareAt(spot: Point): number {
    const gap = this.#site.buildings.gapFrom(spot, NEIGHBOUR_REACH_M);
    if (gap >= NEIGHBOUR_REACH_M) return 0;
    return gap < kerb.busy.wallWithinM ? kerb.busy.share : kerb.quietShare;
  }

  #isKerbFree(edge: RoadEdge, spot: Point): boolean {
    const { roads, cover, ground } = this.#site;
    if (cover.isNearDeck(ground.terrain.indexAt(spot.x, spot.z))) return false;
    const isByRoad = roads.hitsNear(spot, stall.depthM * 3).some((hit) => hit.edge !== edge && hit.distance < hit.edge.halfWidth + kerb.drivewayGapM);
    if (isByRoad) return false;
    return [...this.#paths.near(spot.x, spot.z, stall.depthM)].every(({ line, widthM }) => line.nearest(spot).distance > widthM / 2 + kerb.drivewayGapM);
  }

  #parkInStalls(path: Path, row: Row): void {
    const share = rangeOf(lots.share, row.random);
    const [near, far] = [path.widthM / 2, path.widthM / 2 + stall.depthM];
    for (const s of stallLines(path).slice(0, -1)) {
      for (const side of [1, -1]) {
        const [isTaken, isNosedIn] = [row.random() < share, row.random() < lots.nosedInShare];
        if (!isTaken) continue;
        const corners = [s, s + stall.widthM].flatMap((along) => [near, far].map((offset) => besidePath(path, along, side * offset)));
        const pose = besidePath(path, s + stall.widthM / 2, (side * (near + far)) / 2);
        if (!corners.every((corner) => this.#stalls.isFreeAt(path, corner)) || !this.#hasRoom(pose, lots)) continue;
        const outwards = side * (isNosedIn ? 1 : -1);
        const heading = Math.atan2(-pose.dirZ * outwards, -pose.dirX * outwards);
        if (this.#isUntaken({ x: pose.x, z: pose.z, heading }, row)) this.#addCar(row, pose, heading, lots);
      }
    }
  }

  #parkOnDriveway({ line }: Path, row: Row): void {
    const { share, longestM, shortestM, fromEndM, roadGapM } = driveways;
    const { roads } = this.#site;
    if (row.random() > share || line.length > longestM || line.length < shortestM) return;
    const [start, end] = [fromEndM, line.length - fromEndM].map((s) => line.at(s));
    const isBackwards = !roads.isClearOfRoads(end, roadGapM);
    const pose = isBackwards ? start : end;
    if (!roads.isClearOfRoads(pose, roadGapM) || !this.#stalls.isOnLand(pose) || !this.#hasRoom(pose, driveways)) return;
    const heads = isBackwards ? -1 : 1;
    const heading = Math.atan2(pose.dirX * heads, -pose.dirZ * heads);
    if (this.#isUntaken({ x: pose.x, z: pose.z, heading }, row)) this.#addCar(row, pose, heading, lots);
  }

  #isUntaken(place: Place, { index, firstId, cars }: Row): boolean {
    for (const path of this.#paths.near(place.x, place.z, NEXT_AISLE_M)) {
      const other = this.#rowOf.get(path) ?? index;
      if (other < index) this.#fillPathRow(path, other);
    }
    let isUntaken = cars.every((car) => areApart(car, place));
    this.#cars.forEachNear(place.x, place.z, CAR_REACH_M, (car) => (isUntaken &&= car.id >= firstId || areApart(car, place)));
    return isUntaken;
  }

  #hasRoom(spot: Point, { wallGapM, treeGapM }: { wallGapM: number; treeGapM: number }): boolean {
    if (!this.#site.buildings.isClearOf(spot, wallGapM)) return false;
    let hasRoom = true;
    this.#site.props.forEachNear(spot.x, spot.z, TREE_REACH_M, ({ x, z }) => (hasRoom &&= Math.hypot(x - spot.x, z - spot.z) > treeGapM));
    return hasRoom;
  }

  #addCar({ firstId, random, cars }: Row, { x, z, dirX, dirZ }: Pose, straight: number, { crookedM, crookedAngle }: Crookedness): void {
    const { terrain } = this.#site.ground;
    const aside = (random() * 2 - 1) * crookedM;
    const heading = straight + (random() * 2 - 1) * crookedAngle;
    const at = { x: x - dirZ * aside, z: z + dirX * aside };
    const [ahead, beside] = [{ x: Math.sin(heading), z: -Math.cos(heading) }, { x: Math.cos(heading), z: Math.sin(heading) }];
    const heightAt = (along: Point, reach: number) => terrain.at(at.x + along.x * reach, at.z + along.z * reach);
    const [front, back, right, left] = [heightAt(ahead, AXLE_M), heightAt(ahead, -AXLE_M), heightAt(beside, TRACK_M), heightAt(beside, -TRACK_M)];
    const pitch = Math.atan2(front - back, AXLE_M * 2);
    const roll = Math.atan2(left - right, TRACK_M * 2);
    cars.push({ id: firstId + cars.length, kind: pickKind(random), paint: pick(street.paints, random), ...at, y: (front + back) / 2, heading, pitch, roll });
  }
}

export function cityFor({ traffic }: Pick<RaceSetup, "traffic">, city: City): City {
  return traffic === "none" ? { ...city, parked: NO_PARKED_CARS } : city;
}

function areApart(car: Place, other: Place): boolean {
  const others = partsOf(other);
  return partsOf(car).every((part) => others.every(({ x, z }) => Math.hypot(x - part.x, z - part.z) > PARTS_APART_M));
}

function partsOf({ x, z, heading }: Place): Point[] {
  return ROUND_PARTS_M.map((along) => ({ x: x + Math.sin(heading) * along, z: z - Math.cos(heading) * along }));
}

function pickKind(random: Random): ParkedKind {
  let roll = random();
  return (KINDS.find(([, share]) => (roll -= share) <= 0) ?? KINDS[0])[0];
}
