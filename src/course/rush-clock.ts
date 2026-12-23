import tuning from "../../config/rush.json";
import type { SpeedClass, TrafficLevel } from "./types";

export type RushPace = { speed: SpeedClass; traffic: TrafficLevel };
export type LegShape = { metres: number; turns: number };

const { clock } = tuning;

export function legSeconds(leg: LegShape, index: number, { speed, traffic }: RushPace): number {
  return Math.round(parSeconds(leg, speed) * slackAt(index) * clock.trafficShare[traffic]);
}

export function parSeconds({ metres, turns }: LegShape, speed: SpeedClass): number {
  return clock.legSeconds + turns * clock.turnSeconds + metres / clock.cruise[speed];
}

export function slackAt(index: number): number {
  const { first, last, tightenedAfter } = clock.slack;
  return first + (last - first) * Math.min(1, index / tightenedAfter);
}
