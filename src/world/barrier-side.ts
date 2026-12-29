import settings from "../../config/bridges.json";
import type { Point } from "../geo/projection";
import { isApart } from "./carriageways";
import type { Levels } from "./levels";
import type { RampWalls } from "./ramp-walls";
import { DIRECTION_REACH_M, reachAt, type RoadEdge, type RoadNetwork } from "./road-network";
import type { Contact, SampledEdge } from "./surface-contacts";
import { BANK_M } from "./terrain";

export type Stand = { s: number; offset: number; rise: number; isUnderRoad: boolean };
export type Stretch = { stands: Stand[]; startsAtNode: boolean; endsAtNode: boolean };
export type Surroundings = { network: RoadNetwork; levels: Levels; ramps: RampWalls };
type Side = 1 | -1;

const { sampleM, neededAboveM, sameLevelM, narrowestShare, narrowestM, taper, streetMouthM, streetGapM, mapEdgeM, tallestM } = settings.barriers;
const NEAREST_REACH_M = 45;
const NEXT_ROAD_M = 12;
const PAST_END_M = 0.3;
const INSIDE_M = 0.05;
const HALVINGS = 4;
const STRAIGHT_COSINE = 0.8;

export class BarrierSide {
  readonly #edge: RoadEdge;
  readonly #side: Side;
  readonly #sampled: SampledEdge;
  readonly #network: RoadNetwork;
  readonly #levels: Levels;
  readonly #ramps: RampWalls;
  readonly #around: (readonly Contact[] | undefined)[] = [];

  constructor(edge: RoadEdge, side: Side, sampled: SampledEdge, { network, levels, ramps }: Surroundings) {
    this.#edge = edge;
    this.#side = side;
    this.#sampled = sampled;
    this.#network = network;
    this.#levels = levels;
    this.#ramps = ramps;
  }

  stretches(): Stretch[] {
    const { length } = this.#edge.line;
    const count = Math.max(1, Math.ceil(length / sampleM));
    const step = length / count;
    const offsets = this.#evenOut(Array.from({ length: count + 1 }, (_, i) => this.#offsetAt(i * step)), step);
    const offsetAt = (s: number) => {
      const i = Math.min(count - 1, Math.floor(s / step));
      const [here, next] = [offsets[i] ?? offsets[i + 1], offsets[i + 1] ?? offsets[i]];
      return here === undefined || next === undefined ? undefined : here + (next - here) * (s / step - i);
    };
    const standAt = (s: number): Stand | undefined => {
      const offset = this.#offsetAt(s) === undefined ? undefined : offsetAt(s);
      return !offset || offset < narrowestOn(this.#edge) || this.#isOpen(s, offset) ? undefined : { s, offset, rise: this.#ramps.riseAt(this.#edge, s), isUnderRoad: this.#isUnderRoad(s) };
    };
    return this.#collect(count, step, standAt);
  }

  #collect(count: number, step: number, standAt: (s: number) => Stand | undefined): Stretch[] {
    const found: Stretch[] = [];
    let current: Stretch | undefined;
    let before: Stand | undefined;
    for (let i = 0; i <= count; i++) {
      const stand = standAt(i * step);
      if (stand && !current) {
        const start = i > 0 ? closestTo(stand, (i - 1) * step, standAt) : stand;
        current = { stands: start === stand ? [stand] : [start, stand], startsAtNode: i === 0, endsAtNode: false };
        found.push(current);
      } else if (stand) current?.stands.push(stand);
      if (!stand && current && before) {
        const end = closestTo(before, i * step, standAt);
        if (end !== before) current.stands.push(end);
        current = undefined;
      }
      before = stand;
    }
    if (current) current.endsAtNode = true;
    return found.filter(({ stands }) => stands.length > 1);
  }

  #evenOut(offsets: (number | undefined)[], step: number): (number | undefined)[] {
    const even = [...offsets];
    even[0] = narrower(even[0], this.#widthAtNode(this.#edge.from));
    even[even.length - 1] = narrower(even[even.length - 1], this.#widthAtNode(this.#edge.to));
    const most = step * taper;
    const soften = (i: number, beside: number) => {
      const limit = even[beside];
      even[i] = limit === undefined ? even[i] : narrower(even[i], limit + most);
    };
    for (let i = 1; i < even.length; i++) soften(i, i - 1);
    for (let i = even.length - 2; i >= 0; i--) soften(i, i + 1);
    return even;
  }

  #widthAtNode(nodeId: number): number {
    const { isHighway } = this.#edge;
    const halfWidth = this.#reachAtNode(this.#edge, nodeId, this.#side);
    const here = this.#directionFrom(this.#edge, nodeId);
    const next = this.#network.nodes[nodeId].edges
      .map((id) => this.#network.edges[id])
      .filter((edge) => edge.id !== this.#edge.id && edge.isHighway === isHighway)
      .filter((edge) => {
        const there = this.#directionFrom(edge, nodeId);
        return -(here.x * there.x + here.z * there.z) > STRAIGHT_COSINE;
      });
    if (next.length === 0) return halfWidth;
    return Math.min(halfWidth, Math.max(narrowestOn(this.#edge), ...next.map((edge) => this.#reachAtNode(edge, nodeId, this.#sideOn(edge, nodeId)))));
  }

  #reachAtNode(edge: RoadEdge, nodeId: number, side: number): number {
    return reachAt(edge, edge.from === nodeId ? 0 : edge.line.length, side);
  }

  #sideOn(edge: RoadEdge, nodeId: number): number {
    return (this.#edge.from === nodeId) === (edge.from === nodeId) ? -this.#side : this.#side;
  }

  #directionFrom({ from, line }: RoadEdge, nodeId: number): Point {
    const isStart = from === nodeId;
    const { dirX, dirZ } = line.at(isStart ? 0 : line.length);
    return isStart ? { x: dirX, z: dirZ } : { x: -dirX, z: -dirZ };
  }

  #offsetAt(s: number): number | undefined {
    const edge = this.#edge;
    const pose = edge.line.at(s);
    const reach = reachAt(edge, s, this.#side);
    let offset = reach;
    for (const contact of this.#contactsAt(s)) {
      const other = this.#network.edges[contact.edge.id];
      const near = nearestOn(other, pose, contact.s);
      const cosine = pose.dirX * near.point.dirX + pose.dirZ * near.point.dirZ;
      if (!isApart(edge, cosine, contact) || !this.#isLevelWith(s, other, near.s)) continue;
      const rightness = (near.point.x - pose.x) * -pose.dirZ + (near.point.z - pose.z) * pose.dirX;
      const otherReach = reachAt(other, near.s, near.side);
      const overlap = reach + otherReach - near.distance;
      if (rightness * this.#side <= 0 || overlap <= 0) continue;
      const isAlike = edge.isHighway === other.isHighway;
      if (isAlike && (edge.id > other.id || otherReach - overlap / 2 < narrowestOn(other))) return undefined;
      if (isAlike || edge.isHighway) offset = Math.min(offset, reach - (isAlike ? overlap / 2 : overlap + streetGapM));
    }
    return offset < narrowestOn(edge) ? undefined : offset;
  }

  #isOpen(s: number, offset: number): boolean {
    const edge = this.#edge;
    const pose = edge.line.smoothAt(s, DIRECTION_REACH_M);
    const right = offset * this.#side;
    const point = { x: pose.x - pose.dirZ * right, z: pose.z + pose.dirX * right };
    const { half, edges } = this.#network;
    if (Math.max(Math.abs(point.x), Math.abs(point.z)) > half - mapEdgeM) return true;
    const lift = this.#levels.liftAt(edge, s, point);
    if (this.#ramps.riseAt(edge, s) === 0 && lift < neededAboveM && lift > -BANK_M) return true;
    const heights = [this.#levels.heightOn(edge, s), this.#levels.standingOn(edge, s, point)];
    return this.#contactsAt(s).some((contact) => {
      const other = edges[contact.edge.id];
      const mouth = edge.isHighway && !other.isHighway ? streetMouthM : -INSIDE_M;
      const near = nearestOn(other, point, contact.s);
      if (near.distance >= reachAt(other, near.s, near.side) + mouth || isPastEnd(point, other, near)) return false;
      const cosine = pose.dirX * near.point.dirX + pose.dirZ * near.point.dirZ;
      const height = this.#levels.heightOn(other, near.s);
      return !isApart(edge, cosine, contact) && heights.some((own) => height > own - sameLevelM && height < own + tallestM);
    });
  }

  #isLevelWith(s: number, other: RoadEdge, otherS: number): boolean {
    return Math.abs(this.#levels.heightOn(this.#edge, s) - this.#levels.heightOn(other, otherS)) < sameLevelM;
  }

  #isUnderRoad(s: number): boolean {
    const height = this.#levels.heightOn(this.#edge, s);
    return this.#contactsAt(s).some((contact) => this.#levels.heightOn(contact.edge, contact.s) - height > sameLevelM);
  }

  #contactsAt(s: number): readonly Contact[] {
    const { step, contacts } = this.#sampled;
    const slot = Math.min(contacts.length - 1, Math.floor(s / step));
    this.#around[slot] ??= this.#withNextRoads(merged(contacts.slice(Math.max(0, slot - 1), slot + 3)));
    return this.#around[slot] ?? [];
  }

  #withNextRoads(contacts: readonly Contact[]): readonly Contact[] {
    const { nodes, edges } = this.#network;
    const known = new Set([this.#edge.id, ...contacts.map(({ edge }) => edge.id)]);
    const next = contacts.flatMap(({ edge, s, isJoined }) => {
      const ends = [s < NEXT_ROAD_M ? edge.from : undefined, edge.line.length - s < NEXT_ROAD_M ? edge.to : undefined];
      return ends.flatMap((nodeId) => {
        const beyond = nodeId === undefined ? [] : nodes[nodeId].edges.filter((id) => !known.has(id));
        return beyond.map((id): Contact => {
          known.add(id);
          const isStart = edges[id].from === nodeId;
          return { edge: edges[id], s: isStart ? 0 : edges[id].line.length, gap: 0, isAcross: false, isJoined, joinedFor: 0 };
        });
      });
    });
    return [...contacts, ...next];
  }
}

function merged(samples: readonly (readonly Contact[])[]): readonly Contact[] {
  const byId = new Map<number, Contact>();
  for (const contact of samples.flat()) {
    const known = byId.get(contact.edge.id);
    if (!known) byId.set(contact.edge.id, { ...contact });
    if (known && contact.isJoined) known.isJoined = true;
    if (known && contact.isAcross) known.isAcross = true;
  }
  return [...byId.values()];
}

function narrowestOn({ halfWidth }: RoadEdge): number {
  return Math.min(halfWidth, Math.max(narrowestM, halfWidth * narrowestShare));
}

function nearestOn({ line }: RoadEdge, point: Point, aroundS: number) {
  return line.nearest(point, aroundS - NEAREST_REACH_M, aroundS + NEAREST_REACH_M);
}

function isPastEnd(point: Point, { line }: RoadEdge, { s, point: end }: ReturnType<typeof nearestOn>): boolean {
  if (s > 0 && s < line.length) return false;
  return Math.abs((point.x - end.x) * end.dirX + (point.z - end.z) * end.dirZ) > PAST_END_M;
}

function closestTo(stand: Stand, open: number, standAt: (s: number) => Stand | undefined): Stand {
  let best = stand;
  let far = open;
  for (let i = 0; i < HALVINGS; i++) {
    const middle = (best.s + far) / 2;
    const found = standAt(middle);
    if (found) best = found;
    else far = middle;
  }
  return best;
}

function narrower(offset: number | undefined, limit: number): number | undefined {
  return offset === undefined ? undefined : Math.min(offset, limit);
}
