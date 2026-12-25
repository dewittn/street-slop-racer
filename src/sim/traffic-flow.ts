import settings from "../../config/traffic.json";
import type { TrafficLevel } from "../course/types";
import { valueNoise } from "../geo/noise";
import type { Point } from "../geo/projection";
import type { Random } from "../geo/random";
import { clearHalfWidth } from "../world/kerbs";
import { laneWidth, type RoadClass, type RoadEdge } from "../world/road-network";
import type { City } from "../world/city";
import { phaseFor, signalColour, type SignalColour } from "../world/signals";
import { CAR_LENGTH_M } from "./traffic-driver";
import type { Lane } from "./traffic-lanes";

type Level = { maxCars: number; carsPerLaneKm: Partial<Record<RoadClass, number>>; jam: { onHighways: boolean; slowest: number; fastest: number } };

const LANES_APART = 17.3;
const HASH_STRIDE = 2654435761;
const LOOK_BACK_STEP_S = 1;
const LONGEST_LOOK_BACK_S = 16;
const QUEUE_AT_START_OF_RED = 0.45;
const FULL_QUEUE_AFTER_S = 11;
const QUEUE_GONE_AFTER_S = 8;
const { jam, lean, laneSpeedSpread, standstillGapM, headwaySeconds, wreckage } = settings;

export class TrafficFlow {
  readonly maxCars: number;
  readonly #level: Level;
  readonly #city: Pick<City, "signals" | "drivingSide">;

  constructor(level: TrafficLevel, city: Pick<City, "signals" | "drivingSide">) {
    this.#level = settings.levels[level];
    this.maxCars = this.#level.maxCars;
    this.#city = city;
  }

  readonly carsPerLaneKm = ({ kind }: RoadEdge): number => this.#level.carsPerLaneKm[kind] ?? 0;

  isJammed({ isHighway }: RoadEdge): boolean {
    return this.#level.jam.onHighways && isHighway;
  }

  paceAt(lane: Lane, { x, z }: Point, time: number): number {
    const { edge } = lane;
    const free = edge.speed * (1 + laneSpeedSpread * (0.5 - lane.kerbShare));
    if (!this.isJammed(edge)) return free;
    const { slowest, fastest } = this.#level.jam;
    const patch = valueNoise(x / jam.patchM + lane.index * LANES_APART, z / jam.patchM + time / jam.changeSeconds);
    return Math.min(free, slowest + (fastest - slowest) * ease((patch - jam.from) / (jam.to - jam.from)));
  }

  leanAt({ edge, heading, side }: Lane): number {
    const count = edge.lanesForward + edge.lanesBackward;
    const width = laneWidth(edge);
    const place = Math.round((side * heading) / width + (count - 1) / 2);
    const openAt = Math.min(count - 1, Math.max(1, 1 + Math.floor(this.#gapShare(edge) * (count - 1))));
    const towards = place === openAt ? 1 : place === openAt - 1 ? -1 : 0;
    const most = Math.max(0, Math.min(count === 1 ? lean.mostAloneM : lean.mostM, clearHalfWidth(edge, this.#city.drivingSide) - Math.abs(side) - lean.kerbM));
    return towards * heading * most;
  }

  #gapShare(edge: RoadEdge): number {
    if (!this.isJammed(edge)) return shareForStreet(edge);
    return this.#city.drivingSide === "right" ? 0 : 1;
  }

  spacingAt(lane: Lane, pace: number, random: Random): number {
    const density = this.carsPerLaneKm(lane.edge);
    if (density === 0) return Infinity;
    const usual = (1000 / density) * (this.isJammed(lane.edge) ? (2 * pace) / this.#level.jam.fastest : 1);
    return Math.max(CAR_LENGTH_M + standstillGapM + pace * headwaySeconds * 0.8, usual * (0.55 + 0.9 * random()));
  }

  waitingAt(lane: Lane, time: number, random: Random): number {
    const light = this.lightAt(lane, time);
    if (!light) return 0;
    const cars = (this.carsPerLaneKm(lane.edge) * lane.length) / 1000;
    const since = this.#secondsSince(lane, light, time);
    const share =
      light === "red"
        ? Math.min(1, QUEUE_AT_START_OF_RED + (1 - QUEUE_AT_START_OF_RED) * (since / FULL_QUEUE_AFTER_S))
        : QUEUE_AT_START_OF_RED * Math.max(0, 1 - since / QUEUE_GONE_AFTER_S);
    return Math.floor(cars * share * (0.7 + 0.6 * random()) + random());
  }

  backedUpAt(lane: Lane, seconds: number, random: Random): number {
    const { edge, heading } = lane;
    const arrivals = (this.carsPerLaneKm(edge) / 1000) * edge.speed * seconds;
    const staying = (heading === 1 ? edge.lanesForward : edge.lanesBackward) === 1 ? 1 : wreckage.stayInLaneShare;
    return Math.floor(Math.min(wreckage.longestQueue, arrivals * staying) * (0.7 + 0.6 * random()) + random());
  }

  lightAt({ endNode, exit }: Lane, time: number): SignalColour | undefined {
    const junction = this.#city.signals.junctions.get(endNode);
    return junction && signalColour(junction, phaseFor(junction, exit.dirX, exit.dirZ), time);
  }

  #secondsSince(lane: Lane, light: SignalColour, time: number): number {
    const isRed = light === "red";
    let since = 0;
    while (since < LONGEST_LOOK_BACK_S && (this.lightAt(lane, time - since) === "red") === isRed) since += LOOK_BACK_STEP_S;
    return since;
  }
}

function shareForStreet({ name, line }: RoadEdge): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), HASH_STRIDE);
  const share = (hash >>> 0) / 2 ** 32;
  const { dirX, dirZ } = line.at(line.length / 2);
  return dirX + dirZ < 0 ? 1 - share : share;
}

function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
