import type { Route } from "../../course/types";
import type { Racer } from "../../sim/types";
import type { RoadHit } from "../../world/road-index";

export function gateProgress(route: Route, racer: Racer): { passed: number; total: number } {
  const total = Math.max(0, route.gates.length - 1);
  if (racer.finishTime !== undefined) return { passed: total, total };
  return { passed: Math.min(total, Math.max(0, racer.nextGate - 1)), total };
}

export function currentLap(route: Route, racer: Racer): number {
  return Math.min(route.laps, racer.lap);
}

export function currentLapSeconds(time: number, racer: Racer): number {
  return Math.max(0, time - racer.lapTimes.reduce((total, lap) => total + lap, 0));
}

export function pickStreet(current: string, hits: readonly RoadHit[]): string {
  const names = hits.filter(({ edge, distance }) => distance <= edge.halfWidth).map(({ edge }) => edge.name);
  if (names.includes(current)) return current;
  return names.find((name) => name !== "") ?? current;
}
