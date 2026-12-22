import text from "../../../config/text/race.json";
import type { Gate, Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { Racer } from "../../sim/types";

export type Target = { gate: Gate; isFinish: boolean; number: number; checkpoints: number };

const TURN = Math.PI * 2;

export function wrapAngle(angle: number): number {
  return angle - TURN * Math.round(angle / TURN);
}

export function relativeBearing(from: Point & { heading: number }, to: Point): number {
  return wrapAngle(Math.atan2(to.x - from.x, from.z - to.z) - from.heading);
}

export function easeAngle(shown: number, wanted: number, dt: number): number {
  const share = 1 - Math.exp(-text.open.arrowEasePerSecond * Math.max(0, dt));
  return shown + wrapAngle(wanted - shown) * share;
}

export function checkpointCount(route: Route): number {
  return Math.max(0, route.gates.length - 2);
}

export function checkpointsPassed(route: Route, racer: Racer): number {
  const total = checkpointCount(route);
  if (racer.finishTime !== undefined) return total;
  return Math.min(total, Math.max(0, racer.nextGate - 1));
}

export function targetOf(route: Route, racer: Racer): Target {
  const index = Math.min(route.gates.length - 1, Math.max(1, racer.nextGate));
  const gate = route.gates[index];
  return { gate, isFinish: gate.kind === "finish", number: index, checkpoints: checkpointCount(route) };
}

export function formatDistance(metres: number, system: keyof typeof text.distances): string {
  if (!Number.isFinite(metres)) return "–";
  const { far, near } = text.distances[system];
  if (metres >= far.fromMetres) return `${(metres / far.metres).toFixed(1)} ${far.label}`;
  const rounded = Math.round(metres / near.metres / near.step) * near.step;
  return `${Math.max(near.step, rounded)} ${near.label}`;
}

export function pinToRim(point: Point, centre: Point, radius: number): Point & { isPinned: boolean } {
  const dx = point.x - centre.x;
  const dz = point.z - centre.z;
  const gap = Math.hypot(dx, dz);
  if (gap <= radius) return { ...point, isPinned: false };
  return { x: centre.x + (dx / gap) * radius, z: centre.z + (dz / gap) * radius, isPinned: true };
}
