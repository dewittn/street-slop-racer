import settings from "../../config/big-map.json";
import { nodesReachedFrom } from "../course/free-drive";
import { findPath, type PathLimits } from "../course/path-search";
import { pointsAlong } from "../course/planner";
import type { Anchor, Gate, Route } from "../course/types";
import { distance, Polyline } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { RoadLocator } from "../sim/road-locator";
import { placeFacing } from "../sim/street-guide";
import type { City } from "../world/city";
import type { RoadPlace } from "../world/cross-streets";

export type Destination = Anchor & { name: string };
type Car = Point & { y: number; heading: number };
type Spot = Pick<RoadPlace, "edge" | "s">;

const { turnCostM, wrongWayHighwayFactor, sideStreetFactor, mainStreetRank, pickWithinM, strayM, besideCourseM, sameLevelM } = settings.way;
const LEAST_WAY_M = 1;

export class WayFinder {
  readonly #city: City;
  readonly #closed: ReadonlySet<number>;
  readonly #locator: RoadLocator;
  readonly #limits: PathLimits;

  constructor(city: City, closedEdges: ReadonlySet<number>) {
    this.#city = city;
    this.#closed = closedEdges;
    this.#locator = new RoadLocator(city);
    const dislike = (id: number) => (city.network.edges[id].rank < mainStreetRank ? sideStreetFactor : 1);
    this.#limits = { closedEdges, turnCostM, wrongWayHighwayFactor, dislike, isAimed: true };
  }

  find(car: Car, to: Anchor): Polyline | undefined {
    const place = this.#placeOf(car);
    if (!place) return undefined;
    const { edge, s, isForward } = place;
    const from = { ...edge.line.at(s), edgeId: edge.id, s };
    const spans = findPath(this.#city.network, from, to, { ...this.#limits, leaveHeading: isForward ? 1 : -1 });
    const points = spans && pointsAlong(this.#city.network, spans);
    return points && spreadOf(points) > LEAST_WAY_M ? new Polyline(points) : undefined;
  }

  streetNear(point: Point, car: Car): Destination | undefined {
    const place = this.#placeOf(car);
    if (!place) return undefined;
    const reached = nodesReachedFrom(this.#city.network, place.edge, this.#closed);
    for (const radius of pickWithinM) {
      const hit = this.#city.roads.hitsNear(point, radius).find(({ edge }) => !this.#closed.has(edge.id) && reached.has(edge.from));
      if (!hit) continue;
      const { x, z } = hit.edge.line.at(hit.s);
      return { x, z, edgeId: hit.edge.id, s: hit.s, name: hit.edge.name };
    }
    return undefined;
  }

  anchorOf({ x, z, edgeId }: Gate): Anchor {
    return { x, z, edgeId, s: this.#city.network.edges[edgeId].line.nearest({ x, z }).s };
  }

  isOnCourse(car: Car, { line, edgeIds }: Pick<Route, "line" | "edgeIds">): boolean {
    if (line.nearest(car).distance > strayM) return false;
    const place = this.#placeOf(car);
    if (!place || edgeIds.includes(place.edge.id)) return true;
    const beside = this.#city.roads.hitsNear(car, strayM).filter(({ edge }) => edgeIds.includes(edge.id));
    return beside.some((course) => this.#isSameStreet(place, course) || this.#metresByRoad(place, course) < besideCourseM);
  }

  #isSameStreet(here: Spot, there: Spot): boolean {
    const [height, other] = [here, there].map(({ edge, s }) => this.#locator.heightOn(edge, s));
    return here.edge.name !== "" && here.edge.name === there.edge.name && Math.abs(height - other) < sameLevelM;
  }

  #metresByRoad(from: Spot, to: Spot): number {
    const [start, end] = [from, to].map(({ edge, s }) => ({ ...edge.line.at(s), edgeId: edge.id, s }));
    const spans = findPath(this.#city.network, start, end, { closedEdges: this.#closed, isAimed: true });
    return spans ? spans.reduce((total, { fromS, toS }) => total + Math.abs(toS - fromS), 0) : Infinity;
  }

  #placeOf(car: Car): RoadPlace | undefined {
    const spots = this.#locator.spotsUnder(car, ({ id }) => !this.#closed.has(id));
    return placeFacing(spots, car.heading);
  }
}

function spreadOf(points: readonly Point[]): number {
  return Math.max(0, ...points.map((point) => distance(point, points[0])));
}
