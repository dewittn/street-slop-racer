import { DistanceField } from "../course/distance-field";
import type { Gate, Route } from "../course/types";
import type { City } from "../world/city";
import type { RoadEdge, RoadNetwork } from "../world/road-network";
import { RoadLocator, type RoadSpot } from "./road-locator";
import type { VehicleState } from "./types";

export type Place = { x: number; y: number; z: number; heading: number };
export type Whereabouts = { current?: RoadEdge; routeEdges?: ReadonlySet<number> };

const GATE_REACH_M = 2.5;
const GATE_SIDE_MARGIN_M = 5;
const BELOW_GATE_M = 3;
const ABOVE_GATE_M = 4.5;
const CORNER_LEVEL_M = 9;
const HEADING_PROBE_M = 6;

export class OpenCourse {
  readonly raceLength: number;
  readonly isRush: boolean;
  readonly #network: RoadNetwork;
  readonly #gates: readonly Gate[];
  readonly #gateHeights: number[];
  readonly #spots: { edgeId: number; s: number }[];
  readonly #fields: DistanceField[] = [];
  readonly #lengthAfter: number[];
  readonly #locator: RoadLocator;
  readonly #closedEdges: ReadonlySet<number>;

  constructor(city: City, { gates, raceLength, isRush = false }: Route, closedEdges: ReadonlySet<number>) {
    this.raceLength = raceLength;
    this.isRush = isRush;
    this.#network = city.network;
    this.#gates = gates;
    this.#locator = new RoadLocator(city);
    this.#closedEdges = closedEdges;
    this.#spots = gates.map((gate) => ({ edgeId: gate.edgeId, s: city.network.edges[gate.edgeId].line.nearest(gate).s }));
    this.#gateHeights = this.#spots.map(({ edgeId, s }) => this.#locator.heightOn(city.network.edges[edgeId], s));
    this.#lengthAfter = gates.map(() => 0);
    if (isRush) return;
    for (let i = gates.length - 2; i >= 0; i--) this.#lengthAfter[i] = this.#fieldTo(i + 1).from(this.#spots[i]) + this.#lengthAfter[i + 1];
  }

  get finishGate(): number {
    return this.#gates.length - 1;
  }

  locate(vehicle: VehicleState, nextGate: number, { current, routeEdges }: Whereabouts): RoadSpot | undefined {
    const isPossible = ({ id }: RoadEdge) => routeEdges?.has(id) ?? !this.#closedEdges.has(id);
    const spots = this.#locator.spotsUnder(vehicle, isPossible, current);
    const distances = spots.map((spot) => this.distanceLeft(spot, nextGate));
    return spots[distances.indexOf(Math.min(...distances))];
  }

  distanceLeft({ edge, s, gap }: RoadSpot, nextGate: number): number {
    return gap + this.#fieldTo(nextGate).from({ edgeId: edge.id, s }) + this.#lengthAfter[nextGate];
  }

  isAtGate(index: number, { x, y, z }: VehicleState): boolean {
    const gate = this.#gates[index];
    const above = y - this.#gateHeights[index];
    if (gate.corner) return Math.abs(above) < CORNER_LEVEL_M && Math.hypot(x - gate.x, z - gate.z) < gate.corner.reachM;
    const along = Math.abs((x - gate.x) * gate.dirX + (z - gate.z) * gate.dirZ);
    const side = Math.abs((x - gate.x) * -gate.dirZ + (z - gate.z) * gate.dirX);
    const isLevel = above > -BELOW_GATE_M && above < ABOVE_GATE_M;
    return isLevel && along < GATE_REACH_M && side < gate.halfWidth + GATE_SIDE_MARGIN_M;
  }

  placeFacingGate({ edge, s, y }: RoadSpot, nextGate: number): Place {
    const distanceAt = (position: number) =>
      this.#fieldTo(nextGate).from({ edgeId: edge.id, s: Math.min(edge.line.length, Math.max(0, position)) });
    const direction = distanceAt(s + HEADING_PROBE_M) <= distanceAt(s - HEADING_PROBE_M) ? 1 : -1;
    return placeOn({ edge, s, y }, direction);
  }

  #fieldTo(index: number): DistanceField {
    return (this.#fields[index] ??= new DistanceField(this.#network, this.#spots[index], this.#closedEdges));
  }
}

export function placeOn({ edge, s, y }: Pick<RoadSpot, "edge" | "s" | "y">, direction: 1 | -1): Place {
  const { x, z, dirX, dirZ } = edge.line.at(s);
  return { x, y, z, heading: Math.atan2(dirX * direction, -dirZ * direction) };
}
