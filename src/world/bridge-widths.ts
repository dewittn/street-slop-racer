import settings from "../../config/bridges.json";
import type { Point } from "../geo/projection";
import { BuildingIndex } from "./building-index";
import type { Building } from "./buildings";
import { RoadIndex } from "./road-index";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { SurfaceContacts } from "./surface-contacts";

type Side = -1 | 1;
type Widths = { step: number; sides: Record<Side, number[]> };
type End = { edge: RoadEdge; isStart: boolean };

const { wideM, sampleM, probeM, besideRoadM, besideWallM, taper, leastJoinM } = settings.widths;
const SIDES = [-1, 1] as const;
const DIRECTION_REACH_M = 8;
const STRAIGHT_COSINE = -0.8;
const BRANCH_COSINE = 0.5;
const SEARCH_M = 24;

export function isStreetBridge({ isBridge, isHighway, rank }: RoadEdge): boolean {
  return isBridge && !isHighway && rank > 0;
}

export function widenBridges(network: RoadNetwork, contacts: SurfaceContacts, buildings: readonly Building[]): RoadNetwork {
  if (!network.edges.some(isStreetBridge)) return network;
  const widths = new BridgeWidths(network, contacts, buildings).measure();
  const edges = network.edges.map((edge) => {
    const found = widths.get(edge.id);
    return found ? { ...edge, reach: { step: found.step, left: found.sides[-1], right: found.sides[1] } } : edge;
  });
  return { ...network, edges };
}

class BridgeWidths {
  readonly #network: RoadNetwork;
  readonly #roads: RoadIndex;
  readonly #contacts: SurfaceContacts;
  readonly #buildings: BuildingIndex<Building>;
  readonly #widths = new Map<number, Widths>();

  constructor(network: RoadNetwork, contacts: SurfaceContacts, buildings: readonly Building[]) {
    this.#network = network;
    this.#roads = new RoadIndex(network);
    this.#contacts = contacts;
    this.#buildings = new BuildingIndex(buildings);
  }

  measure(): ReadonlyMap<number, Widths> {
    const bridges = this.#network.edges.filter(isStreetBridge);
    for (const edge of bridges) this.#widths.set(edge.id, this.#widened(edge));
    const joins = [...new Set(bridges.flatMap(({ from, to }) => [from, to]))].flatMap((nodeId) => this.#joinsAt(nodeId));
    for (const { end, side, width } of joins) this.#easeInto(end, side, width);
    return this.#widths;
  }

  #widened(edge: RoadEdge): Widths {
    const widths = plainWidths(edge);
    const crossed = new Set(this.#contacts.of(edge.id)?.contacts.flat().flatMap((contact) => (contact.isAcross && !contact.isJoined ? [contact.edge.id] : [])));
    for (const side of SIDES) {
      const free = widths.sides[side].map((_, i) => this.#roomBeside(edge, i * widths.step, side, crossed));
      widths.sides[side] = tapered(free, widths.step);
    }
    return widths;
  }

  #roomBeside(edge: RoadEdge, s: number, side: Side, crossed: ReadonlySet<number>): number {
    let room = edge.halfWidth;
    while (room < wideM / 2) {
      const next = Math.min(wideM / 2, room + probeM);
      const point = edge.line.offsetAt(s, next * side);
      if (!this.#isClearOfWalls(point) || this.#isBesideRoad(edge, point, crossed)) return room;
      room = next;
    }
    return room;
  }

  #isClearOfWalls(point: Point): boolean {
    return this.#buildings.isClearOf(point, besideWallM);
  }

  #isBesideRoad(edge: RoadEdge, point: Point, crossed: ReadonlySet<number>): boolean {
    return this.#roads.hitsNear(point, SEARCH_M).some(({ edge: other, s, distance }) => {
      if (other.id === edge.id || crossed.has(other.id) || isStraightOn(edge, other)) return false;
      const isPastEnd = s === 0 || s === other.line.length;
      return !isPastEnd && distance < other.halfWidth + (isStreetBridge(other) ? 0 : besideRoadM);
    });
  }

  #joinsAt(nodeId: number): { end: End; side: Side; width: number }[] {
    const ends = this.#network.nodes[nodeId].edges.map((id) => this.#network.edges[id]).filter(({ isHighway, rank, from, to }) => !isHighway && rank > 0 && from !== to).map((edge) => ({ edge, isStart: edge.from === nodeId }));
    return ends.flatMap((end) => {
      const opposite = ends.filter((other) => other !== end && isOpposite(end, other));
      const outer = SIDES.filter((side) => !ends.some((other) => other !== end && isBranchingTo(end, other, side)));
      return outer.flatMap((side) => {
        const own = this.#widthAt(end, side);
        const width = Math.max(own, ...opposite.map((other) => this.#widthAt(other, continuedOn(end, other, side))));
        return width > own ? [{ end, side, width }] : [];
      });
    });
  }

  #widthAt({ edge, isStart }: End, side: Side): number {
    const widths = this.#widths.get(edge.id)?.sides[side];
    return widths ? widths[isStart ? 0 : widths.length - 1] : edge.halfWidth;
  }

  #easeInto({ edge, isStart }: End, side: Side, width: number): void {
    const widths = this.#widths.get(edge.id) ?? plainWidths(edge);
    this.#widths.set(edge.id, widths);
    const own = widths.sides[side];
    const last = own.length - 1;
    const extra = width - own[isStart ? 0 : last];
    const metres = Math.min(edge.line.length, Math.max(leastJoinM, extra / taper));
    widths.sides[side] = own.map((usual, i) => {
      const away = (isStart ? i : last - i) * widths.step;
      const eased = usual + extra * fadeOut(away / metres);
      return eased > usual && this.#isClearOfWalls(edge.line.offsetAt(i * widths.step, eased * side)) ? eased : usual;
    });
  }
}

function plainWidths({ line, halfWidth }: RoadEdge): Widths {
  const count = Math.max(1, Math.ceil(line.length / sampleM));
  const plain = () => Array.from({ length: count + 1 }, () => halfWidth);
  return { step: line.length / count, sides: { [-1]: plain(), 1: plain() } };
}

function tapered(widths: readonly number[], step: number): number[] {
  const even = [...widths];
  for (let i = 1; i < even.length; i++) even[i] = Math.min(even[i], even[i - 1] + step * taper);
  for (let i = even.length - 2; i >= 0; i--) even[i] = Math.min(even[i], even[i + 1] + step * taper);
  return even;
}

function fadeOut(share: number): number {
  const t = Math.min(1, share);
  return 1 - t * t * (3 - 2 * t);
}

function directionOf({ edge, isStart }: End): Point {
  const { line } = edge;
  const reach = Math.min(DIRECTION_REACH_M, line.length);
  const [near, far] = isStart ? [line.at(0), line.at(reach)] : [line.at(line.length), line.at(line.length - reach)];
  const length = Math.hypot(far.x - near.x, far.z - near.z) || 1;
  return { x: (far.x - near.x) / length, z: (far.z - near.z) / length };
}

function isOpposite(a: End, b: End): boolean {
  const [here, there] = [directionOf(a), directionOf(b)];
  return here.x * there.x + here.z * there.z < STRAIGHT_COSINE;
}

function isBranchingTo(end: End, other: End, side: Side): boolean {
  const [here, there] = [directionOf(end), directionOf(other)];
  const outward = end.isStart ? side : -side;
  const isAhead = here.x * there.x + here.z * there.z > BRANCH_COSINE;
  return isAhead && (there.z * here.x - there.x * here.z) * outward > 0;
}

function isStraightOn(a: RoadEdge, b: RoadEdge): boolean {
  return [a.from, a.to].some((nodeId) => (nodeId === b.from || nodeId === b.to) && isOpposite({ edge: a, isStart: a.from === nodeId }, { edge: b, isStart: b.from === nodeId }));
}

function continuedOn(end: End, other: End, side: Side): Side {
  return end.isStart === other.isStart ? (-side as Side) : side;
}
