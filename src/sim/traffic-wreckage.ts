import settings from "../../config/traffic.json";
import type { Polyline } from "../geo/polyline";
import type { City } from "../world/city";
import { clearHalfWidth } from "../world/kerbs";
import type { RoadEdge } from "../world/road-network";
import { RoadLocator } from "./road-locator";
import type { TrafficDriver } from "./traffic-driver";
import type { Lane, LaneMap, Leg } from "./traffic-lanes";
import { isInView, isWithinReach, type Viewer } from "./traffic-supply";

type Mark = { x: number; z: number; isAtRest: boolean; since: number; lanes: Lane[]; legs: Leg[] };
type Fit = { s: number; side: number; along: number; room: number };

const { most, swerveM, spareM } = settings.wreckage;
const { halfWidthM } = settings.wreck;
const ROAD_REACH_M = 14;
const JUNCTION_REACH_M = 40;
const SAME_LEVEL_M = 3;

export class Wreckage {
  readonly #city: City;
  readonly #lanes: LaneMap;
  readonly #locator: RoadLocator;
  readonly #marks = new Map<TrafficDriver, Mark>();
  readonly #away = new Set<TrafficDriver>();

  constructor(city: City, lanes: LaneMap) {
    this.#city = city;
    this.#lanes = lanes;
    this.#locator = new RoadLocator(city);
  }

  putAway(wreck: TrafficDriver): void {
    this.#away.add(wreck);
  }

  takeBack(viewers: readonly Viewer[]): TrafficDriver[] {
    const back = [...this.#away].filter((wreck) => isWithinReach(wreck, viewers, 0));
    for (const wreck of back) this.#away.delete(wreck);
    return back;
  }

  survey(wrecks: readonly TrafficDriver[], time: number): void {
    for (const wreck of wrecks) {
      const known = this.#marks.get(wreck);
      const isAtRest = wreck.speed === 0;
      if (known && known.isAtRest === isAtRest && known.x === wreck.x && known.z === wreck.z) continue;
      if (known) this.#unmark(wreck, known);
      const mark: Mark = { x: wreck.x, z: wreck.z, isAtRest, since: known?.since ?? time, lanes: [], legs: [] };
      this.#marks.set(wreck, mark);
      if (isAtRest) this.#markRoads(wreck, mark);
    }
  }

  clearOldest(viewers: readonly Viewer[]): ReadonlySet<TrafficDriver> {
    const cleared = new Set<TrafficDriver>();
    for (const [wreck, mark] of this.#marks) {
      if (this.#marks.size <= most) break;
      if (!this.#away.has(wreck) && viewers.some((viewer) => isInView(viewer, wreck))) continue;
      this.#unmark(wreck, mark);
      this.#marks.delete(wreck);
      this.#away.delete(wreck);
      cleared.add(wreck);
    }
    return cleared;
  }

  #unmark(wreck: TrafficDriver, { lanes, legs }: Mark): void {
    for (const lane of lanes) lane.clear(wreck);
    for (const leg of legs) leg.wrecks.delete(wreck);
  }

  #markRoads(wreck: TrafficDriver, mark: Mark): void {
    for (const edge of this.#city.roads.edgesNear(wreck, JUNCTION_REACH_M)) {
      if (!this.#lanes.isOpen(edge)) continue;
      const { distance, s } = edge.line.nearest(wreck);
      if (Math.abs(this.#locator.heightOn(edge, s) - wreck.y) > SAME_LEVEL_M) continue;
      if (distance < edge.halfWidth + ROAD_REACH_M) this.#markLanes(wreck, edge, mark);
      this.#markTurns(wreck, edge, mark);
    }
  }

  #markLanes(wreck: TrafficDriver, edge: RoadEdge, { since, lanes }: Mark): void {
    const clearWidth = clearHalfWidth(edge, this.#city.drivingSide);
    for (const lane of this.#lanes.lanesOf(edge)) {
      const fit = fitOn(lane.line, wreck);
      if (!fit) continue;
      const { s, along, side, room } = fit;
      lane.obstruct({ wreck, from: s - along, to: s + along, since, side, room, ways: waysPast(lane, fit, clearWidth) });
      lanes.push(lane);
    }
  }

  #markTurns(wreck: TrafficDriver, edge: RoadEdge, { legs }: Mark): void {
    for (const lane of this.#lanes.lanesOf(edge)) {
      for (const leg of this.#lanes.legsFrom(lane)) {
        const fit = fitOn(leg.track, wreck, leg.stopS);
        if (!fit || Math.abs(fit.side) >= fit.room) continue;
        leg.wrecks.add(wreck);
        legs.push(leg);
      }
    }
  }
}

function fitOn(line: Polyline, wreck: TrafficDriver, fromS = 0): Fit | undefined {
  if (fromS >= line.length) return undefined;
  const { s, side, distance, point } = line.nearest(wreck, fromS);
  const { along, across } = wreck.spanAlong(Math.atan2(point.dirX, -point.dirZ));
  const pastTheEnd = Math.sqrt(Math.max(0, distance ** 2 - side ** 2));
  const room = across + halfWidthM + spareM;
  return Math.abs(side) < room + swerveM && pastTheEnd < along ? { s, side, along, room } : undefined;
}

function waysPast({ side: laneSide }: Lane, { side, room }: Fit, clearWidth: number): number[] {
  const outside = Math.max(Math.abs(laneSide), clearWidth - halfWidthM);
  const beside = [side - room, side + room].filter((way) => Math.abs(way) <= swerveM && Math.abs(laneSide + way) <= outside);
  return Math.abs(side) >= room ? [0, ...beside] : beside;
}
