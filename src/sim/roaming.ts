import type { RoadPlace } from "../world/cross-streets";
import type { RoadNetwork } from "../world/road-network";
import { placeOn, type Place } from "./open-course";
import type { CourseProgress, ProgressNews } from "./progress";
import type { RoadLocator } from "./road-locator";
import { placeFacing } from "./street-guide";
import type { VehicleState } from "./types";

const STEADY_SPEED = 3;
const STEADY_SLIP = 0.4;
const TURN_ROUND_M = 25;

type Streets = { network: RoadNetwork; locator: RoadLocator; closedEdges: ReadonlySet<number> };

export class Roaming implements CourseProgress {
  readonly lap = 1;
  readonly nextGate = 0;
  readonly isFinished = false;
  readonly isGoingWrongWay = false;
  readonly courseAlert = undefined;
  readonly travelled = 0;
  readonly distanceLeft = 0;
  readonly distanceFromRoute = 0;
  readonly routeS: number;
  readonly #streets: Streets;
  readonly #vehicle: VehicleState;
  #heading: number;

  constructor(streets: Streets, routeS: number, vehicle: VehicleState) {
    this.#streets = streets;
    this.routeS = routeS;
    this.#vehicle = vehicle;
    this.#heading = vehicle.heading;
  }

  respawnPlace(): Place | undefined {
    const { network, locator, closedEdges } = this.#streets;
    const spots = locator.spotsUnder(this.#vehicle, ({ id }) => !closedEdges.has(id));
    const place = placeFacing(spots, this.#heading);
    const spot = spots.find(({ edge }) => edge === place?.edge);
    if (!place || !spot) return undefined;
    const isForward = endsSoon(network, place) ? !place.isForward : place.isForward;
    return placeOn(spot, isForward ? 1 : -1);
  }

  update({ heading, isGrounded, forwardSpeed, slipAngle }: VehicleState): ProgressNews {
    if (isGrounded && forwardSpeed > STEADY_SPEED && Math.abs(slipAngle) < STEADY_SLIP) this.#heading = heading;
    return {};
  }
}

function endsSoon({ nodes }: RoadNetwork, { edge, s, isForward }: RoadPlace): boolean {
  const [left, end] = isForward ? [edge.line.length - s, edge.to] : [s, edge.from];
  return left < TURN_ROUND_M && nodes[end].edges.length < 2;
}
