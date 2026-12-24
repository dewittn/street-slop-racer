import signs from "../../config/street-signs.json";
import type { Point } from "../geo/projection";
import type { City } from "../world/city";
import { crossStreetsAhead, type CrossStreet, type RoadPlace } from "../world/cross-streets";
import type { RoadEdge } from "../world/road-network";
import { RoadLocator, type RoadSpot } from "./road-locator";

const ON_ROAD_GAP_M = 12;

export class StreetGuide {
  street = "";
  ahead: readonly CrossStreet[] = [];
  wanted: readonly string[] = [];
  readonly #city: City;
  readonly #closed: ReadonlySet<number>;
  readonly #locator: RoadLocator;
  #edge?: RoadEdge;

  constructor(city: City, closedEdges: ReadonlySet<number>) {
    this.#city = city;
    this.#closed = closedEdges;
    this.#locator = new RoadLocator(city);
  }

  update(car: Point & { y: number; heading: number }): void {
    const spots = this.#locator.spotsUnder(car, () => true, this.#edge).filter(({ gap }) => gap < ON_ROAD_GAP_M);
    const place = placeFacing(spots, car.heading);
    if (!place) return;
    this.#edge = place.edge;
    this.street = place.edge.name || this.street;
    const ahead = crossStreetsAhead(this.#city.network, place, signs.reachM, this.#closed);
    this.ahead = ahead.map((street) => ({ ...street, isWanted: this.wanted.includes(street.name) }));
  }
}

export function roadUnder(spots: readonly Pick<RoadSpot, "edge" | "s">[], heading: number): Point | undefined {
  const place = placeFacing(spots, heading);
  if (!place) return undefined;
  const { dirX, dirZ } = place.edge.line.at(place.s);
  return place.isForward ? { x: dirX, z: dirZ } : { x: -dirX, z: -dirZ };
}

export function placeFacing(spots: readonly Pick<RoadSpot, "edge" | "s">[], heading: number): RoadPlace | undefined {
  let best: { place: RoadPlace; fit: number } | undefined;
  for (const { edge, s } of spots) {
    const { dirX, dirZ } = edge.line.at(s);
    const along = dirX * Math.sin(heading) - dirZ * Math.cos(heading);
    if (!best || Math.abs(along) > best.fit) best = { place: { edge, s, isForward: along >= 0 }, fit: Math.abs(along) };
  }
  return best?.place;
}
