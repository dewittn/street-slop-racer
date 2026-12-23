import settings from "../../config/big-map.json";
import type { Anchor, Route } from "../course/types";
import { distance, type Polyline } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { Racer } from "../sim/types";
import type { City } from "../world/city";
import { WayFinder, type Destination } from "./way-finder";

const { arriveM, behindM, aheadM, strayM, straySeconds, turnedBackM, retrySeconds } = settings.way;

export class Trip {
  readonly #route: Route;
  readonly #finder: WayFinder;
  #destination?: Destination;
  #way?: Polyline;
  #isOffCourse = false;
  #at = 0;
  #furthest = 0;
  #strayedFor = 0;
  #untilRetry = 0;

  constructor(city: City, route: Route, closedEdges: ReadonlySet<number>) {
    this.#route = route;
    this.#finder = new WayFinder(city, closedEdges);
  }

  get destination(): Destination | undefined {
    return this.#destination;
  }

  get way(): Polyline | undefined {
    return this.#way;
  }

  get isOffCourse(): boolean {
    return this.#isOffCourse;
  }

  get metresLeft(): number | undefined {
    return this.#way && this.#way.length - this.#at;
  }

  wayAhead(metres = Infinity): Point[] {
    return this.#way && this.#at < this.#way.length ? this.#way.slice(this.#at, Math.min(this.#way.length, this.#at + metres)) : [];
  }

  headTo(point: Point, player: Racer): boolean {
    const destination = this.#route.isFree ? this.#finder.streetNear(point, player.vehicle) : undefined;
    if (!destination) return false;
    this.#destination = destination;
    this.plan(player);
    return true;
  }

  clear(): void {
    this.#destination = undefined;
    this.#way = undefined;
  }

  plan(player: Racer): void {
    this.#isOffCourse = this.#hasLeftTheCourse(player);
    const goal = this.#goalOf(player);
    this.#way = goal && this.#finder.find(player.vehicle, goal);
    this.#at = this.#furthest = this.#strayedFor = 0;
    this.#untilRetry = retrySeconds;
  }

  follow(player: Racer, dt: number): Destination | undefined {
    const destination = this.#destination;
    if (!destination || player.isWrecked) return undefined;
    if (distance(player.vehicle, destination) < arriveM) {
      this.clear();
      return destination;
    }
    this.#untilRetry -= dt;
    if (this.#hasLeftTheWay(player.vehicle, dt) && this.#untilRetry <= 0) this.plan(player);
    return undefined;
  }

  #hasLeftTheWay(car: Point, dt: number): boolean {
    if (!this.#way) return true;
    const { s, distance: gap } = this.#way.nearest(car, this.#at - behindM, this.#at + aheadM);
    this.#at = s;
    this.#furthest = Math.max(this.#furthest, s);
    this.#strayedFor = gap > strayM ? this.#strayedFor + dt : 0;
    return this.#strayedFor > straySeconds || this.#furthest - s > turnedBackM;
  }

  #goalOf({ nextGate, finishTime }: Racer): Anchor | undefined {
    if (this.#route.isFree) return this.#destination;
    const gate = this.#route.gates.at(nextGate);
    const needsWay = this.#route.isOpen || this.#isOffCourse;
    return needsWay && gate && finishTime === undefined ? this.#finder.anchorOf(gate) : undefined;
  }

  #hasLeftTheCourse({ finishTime, vehicle }: Racer): boolean {
    return !this.#route.isOpen && finishTime === undefined && !this.#finder.isOnCourse(vehicle, this.#route);
  }
}
