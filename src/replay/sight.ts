import settings from "../../config/replay.json";
import { segmentsCross } from "../geo/polyline";
import { BuildingIndex } from "../world/building-index";
import type { City, PlacedBuilding, Prop, Wall } from "../world/city";
import type { FilmedPoint } from "./film";

const { stepM, crown, trunkRadiusM, groundGapM } = settings.sight;
const DECK_LIFT_M = 1;
const TREE_REACH_M = 9;

export class Sight {
  readonly #city: City;
  readonly #buildings: BuildingIndex<PlacedBuilding>;

  constructor(city: City) {
    this.#city = city;
    this.#buildings = new BuildingIndex(city.buildings);
  }

  groundAt({ x, y, z }: FilmedPoint): number {
    return this.#city.ground.heightAt(x, z, y);
  }

  isClear(eye: FilmedPoint, target: FilmedPoint): boolean {
    const reach = Math.hypot(target.x - eye.x, target.z - eye.z);
    const count = Math.max(1, Math.ceil(reach / stepM));
    let wasAboveDeck: boolean | undefined;
    for (let i = 0; i <= count; i++) {
      const at = between(eye, target, i / count);
      if (i > 0 && i < count && this.#city.ground.terrain.at(at.x, at.z) + groundGapM > at.y) return false;
      const isAboveDeck = this.#isAboveDeck(at);
      if (isAboveDeck !== undefined && wasAboveDeck !== undefined && isAboveDeck !== wasAboveDeck) return false;
      wasAboveDeck = isAboveDeck;
      if (this.#hitsWall(eye, target, at) || this.#hitsTree(eye, target, at)) return false;
    }
    return true;
  }

  isOpen(spot: FilmedPoint, wallGapM: number, treeGapM = 0): boolean {
    const isInside = (building: PlacedBuilding) => spot.y < building.topY + wallGapM;
    if (this.#buildings.allAt(spot).some(isInside)) return false;
    if (this.#buildings.gapFrom(spot, wallGapM, (building) => !isInside(building)) < wallGapM) return false;
    let isFree = Math.max(Math.abs(spot.x), Math.abs(spot.z)) < this.#city.half - wallGapM;
    if (treeGapM > 0) {
      this.#city.props.forEachNear(spot.x, spot.z, TREE_REACH_M, (prop) => (isFree &&= isApart(prop, spot, treeGapM)));
    }
    return isFree;
  }

  #isAboveDeck({ x, y, z }: FilmedPoint): boolean | undefined {
    const { ground } = this.#city;
    if (ground.decks.length === 0) return undefined;
    const top = ground.heightAt(x, z, Infinity);
    return top > ground.terrain.at(x, z) + DECK_LIFT_M ? y > top : undefined;
  }

  #hitsWall(eye: FilmedPoint, target: FilmedPoint, at: FilmedPoint): boolean {
    let isHit = false;
    this.#city.walls.forEachNear(at.x, at.z, stepM / 2, (wall) => (isHit ||= crossesWall(eye, target, wall)));
    return isHit;
  }

  #hitsTree(eye: FilmedPoint, target: FilmedPoint, at: FilmedPoint): boolean {
    let isHit = false;
    this.#city.props.forEachNear(at.x, at.z, TREE_REACH_M, (prop) => (isHit ||= prop.kind === "tree" && crossesTree(eye, target, prop)));
    return isHit;
  }
}

function crossesWall(eye: FilmedPoint, target: FilmedPoint, { a, b, minY, maxY, kind }: Wall): boolean {
  if (kind !== "building") return false;
  const share = segmentsCross(eye, target, a, b);
  if (share === undefined) return false;
  const y = eye.y + (target.y - eye.y) * share;
  return y > minY && y < maxY;
}

function crossesTree(eye: FilmedPoint, target: FilmedPoint, tree: Prop): boolean {
  const [dx, dy, dz] = [target.x - eye.x, target.y - eye.y, target.z - eye.z];
  const flat = dx * dx + dz * dz || 1;
  const share = Math.min(1, Math.max(0, ((tree.x - eye.x) * dx + (tree.z - eye.z) * dz) / flat));
  const gap = Math.hypot(eye.x + dx * share - tree.x, eye.z + dz * share - tree.z);
  const height = eye.y + dy * share - tree.y;
  const { tall, wide } = growthOf(tree);
  const top = (crown.y + crown.halfHeightM) * tall;
  if (height < 0 || height > top) return false;
  const rise = (height / tall - crown.y) / crown.halfHeightM;
  const width = Math.abs(rise) < 1 ? crown.radiusM * wide * Math.sqrt(1 - rise * rise) : 0;
  return gap < Math.max(trunkRadiusM, width);
}

function isApart(prop: Prop, spot: FilmedPoint, gapM: number): boolean {
  const { tall, wide } = growthOf(prop);
  const isInCrown = prop.kind === "tree" && spot.y - prop.y > (crown.y - crown.halfHeightM) * tall - gapM;
  return Math.hypot(prop.x - spot.x, prop.z - spot.z) > gapM + (isInCrown ? crown.radiusM * wide : 0);
}

function growthOf({ scale, size }: Prop): { tall: number; wide: number } {
  return size ? { tall: size.heightM / (crown.y + crown.halfHeightM), wide: size.crownM / crown.radiusM } : { tall: scale, wide: scale };
}

function between(a: FilmedPoint, b: FilmedPoint, share: number): FilmedPoint {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share, z: a.z + (b.z - a.z) * share };
}
