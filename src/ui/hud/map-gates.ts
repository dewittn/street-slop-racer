import type { Gate } from "../../course/types";
import type { Point } from "../../geo/projection";
import { pinToRim } from "./open-state";

export type MapFrame = { centre: Point; anchor: Point; radius: number; scale: number; ratio: number };
export type MarkerColours = { plain: string; target: string; ink: string };

const MARKER_PX = 8;
const TARGET_PX = 11;
const CHECKER = 2;

export function onMap(point: Point, player: Point & { heading: number }, { anchor, scale }: MapFrame): Point {
  const dx = (point.x - player.x) * scale;
  const dz = (point.z - player.z) * scale;
  const cos = Math.cos(player.heading);
  const sin = Math.sin(player.heading);
  return { x: anchor.x + dx * cos + dz * sin, z: anchor.z - dx * sin + dz * cos };
}

export function drawOpenGates(
  context: CanvasRenderingContext2D,
  { gates, nextGate, player }: { gates: readonly Gate[]; nextGate: number; player: Point & { heading: number } },
  frame: MapFrame,
  colours: MarkerColours,
): void {
  for (let i = gates.length - 1; i >= Math.max(1, nextGate); i--) {
    const isTarget = i === nextGate;
    const radius = (isTarget ? TARGET_PX : MARKER_PX) * frame.ratio;
    const spot = onMap(gates[i], player, frame);
    const shown = pinToRim(spot, frame.centre, frame.radius - radius - 3 * frame.ratio);
    if (shown.isPinned && !isTarget) continue;
    drawMarker(context, shown, radius, isTarget ? colours.target : colours.plain, colours.ink);
    if (gates[i].kind === "finish") drawChecks(context, shown, radius * 0.55, colours.ink);
    else drawNumber(context, shown, i, radius, colours.ink);
  }
}

function drawMarker(context: CanvasRenderingContext2D, at: Point, radius: number, fill: string, ink: string): void {
  context.fillStyle = fill;
  context.strokeStyle = ink;
  context.lineWidth = radius * 0.22;
  context.beginPath();
  context.arc(at.x, at.z, radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();
}

function drawNumber(context: CanvasRenderingContext2D, at: Point, value: number, radius: number, ink: string): void {
  context.fillStyle = ink;
  context.font = `900 ${Math.round(radius * 1.35)}px Overpass, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(value), at.x, at.z + radius * 0.08);
}

function drawChecks(context: CanvasRenderingContext2D, at: Point, half: number, ink: string): void {
  context.fillStyle = ink;
  const side = half / CHECKER;
  for (let row = 0; row < CHECKER * 2; row++) {
    for (let column = row % 2; column < CHECKER * 2; column += 2) {
      context.fillRect(at.x - half + column * side, at.z - half + row * side, side, side);
    }
  }
}
