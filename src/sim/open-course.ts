import { DistanceField } from "../course/distance-field";
import type { Gate, Route } from "../course/types";
import type { City } from "../world/city";
import type { RoadEdge } from "../world/road-network";
import { RoadLocator, type RoadSpot } from "./road-locator";
import type { VehicleState } from "./types";

export type Place = { x: number; y: number; z: number; heading: number };
export type Whereabouts = { current?: RoadEdge; routeEdges?: ReadonlySet<number> };

const GATE_REACH_M = 2.5;
const GATE_SIDE_MARGIN_M = 5;
const BELOW_GATE_M = 3;
const ABOVE_GATE_M = 4.5;
const HEADING_PROBE_M = 6;

export class OpenCourse {
  readonly raceLength: number;
  readonly #gates: readonly Gate[];
  readonly #gateHeights: number[];
  readonly #fields: DistanceField[];
  readonly #lengthAfter: number[];
  readonly #locator: RoadLocator;
  readonly #closedEdges: ReadonlySet<number>;

  constructor(city: City, { gates, raceLength }: Route, closedEdges: ReadonlySet<number>) {
    this.raceLength = raceLength;
    this.#gates = gates;
    this.#locator = new RoadLocator(city);
    this.#closedEdges = closedEdges;
    const spots = gates.map((gate) => ({ edgeId: gate.edgeId, s: city.network.edges[gate.edgeId].line.nearest(gate).s }));
    this.#gateHeights = spots.map(({ edgeId, s }) => this.#locator.heightOn(city.network.edges[edgeId], s));
    this.#fields = spots.map((spot) => new DistanceField(city.network, spot, closedEdges));
    this.#lengthAfter = gates.map(() => 0);
    for (let i = gates.length - 2; i >= 0; i--) this.#lengthAfter[i] = this.#fields[i + 1].from(spots[i]) + this.#lengthAfter[i + 1];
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
    return gap + this.#fields[nextGate].from({ edgeId: edge.id, s }) + this.#lengthAfter[nextGate];
  }

  isAtGate(index: number, { x, y, z }: VehicleState): boolean {
    const gate = this.#gates[index];
    const along = Math.abs((x - gate.x) * gate.dirX + (z - gate.z) * gate.dirZ);
    const side = Math.abs((x - gate.x) * -gate.dirZ + (z - gate.z) * gate.dirX);
    const above = y - this.#gateHeights[index];
    const isLevel = above > -BELOW_GATE_M && above < ABOVE_GATE_M;
    return isLevel && along < GATE_REACH_M && side < gate.halfWidth + GATE_SIDE_MARGIN_M;
  }

  placeFacingGate({ edge, s, y }: RoadSpot, nextGate: number): Place {
    const pose = edge.line.at(s);
    const distanceAt = (position: number) =>
      this.#fields[nextGate].from({ edgeId: edge.id, s: Math.min(edge.line.length, Math.max(0, position)) });
    const direction = distanceAt(s + HEADING_PROBE_M) <= distanceAt(s - HEADING_PROBE_M) ? 1 : -1;
    return { x: pose.x, y, z: pose.z, heading: Math.atan2(pose.dirX * direction, -pose.dirZ * direction) };
  }
}
