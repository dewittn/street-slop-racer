import type { Gate } from "../../course/types";
import type { Point } from "../../geo/projection";
import { pinToRim } from "./open-state";

export type MapFrame = { centre: Point; anchor: Point; radius: number; scale: number; ratio: number };
export type GateMarker = Point & { radius: number; isTarget: boolean; number?: number };
export type MarkerColours = { plain: string; target: string; ink: string };

const MARKER_PX = 8;
const TARGET_PX = 11;
const CHECKER = 2;

export function pastTheRim<Item extends { vehicle: Point }>(items: readonly Item[], player: Point & { heading: number }, frame: MapFrame, radius: number): (Item & { at: Point })[] {
  return items.flatMap((item) => {
    const { isPinned, ...at } = pinToRim(onMap(item.vehicle, player, frame), frame.centre, frame.radius - radius);
    return isPinned ? [{ ...item, at }] : [];
  });
}

export function onMap(point: Point, player: Point & { heading: number }, { anchor, scale }: MapFrame): Point {
  const dx = (point.x - player.x) * scale;
  const dz = (point.z - player.z) * scale;
  const cos = Math.cos(player.heading);
  const sin = Math.sin(player.heading);
  return { x: anchor.x + dx * cos + dz * sin, z: anchor.z - dx * sin + dz * cos };
}

export function gateMarkers(gates: readonly Gate[], nextGate: number, player: Point & { heading: number }, frame: MapFrame): GateMarker[] {
  const markers: GateMarker[] = [];
  for (let i = gates.length - 1; i >= Math.max(1, nextGate); i--) {
    const isTarget = i === nextGate;
    const { isPinned, ...marker } = placeMarker(gates[i], isTarget, player, frame);
    if (!isPinned || isTarget) markers.push({ ...marker, number: gates[i].kind === "finish" ? undefined : i });
  }
  return markers;
}

export function targetMarker(place: Point, player: Point & { heading: number }, frame: MapFrame): GateMarker {
  const { x, z, radius } = placeMarker(place, true, player, frame);
  return { x, z, radius, isTarget: true };
}

function placeMarker(place: Point, isTarget: boolean, player: Point & { heading: number }, frame: MapFrame): GateMarker & { isPinned: boolean } {
  const radius = (isTarget ? TARGET_PX : MARKER_PX) * frame.ratio;
  return { ...pinToRim(onMap(place, player, frame), frame.centre, frame.radius - radius - 3 * frame.ratio), radius, isTarget };
}

export function drawMarkers(context: CanvasRenderingContext2D, markers: readonly GateMarker[], colours: MarkerColours): void {
  for (const marker of markers) {
    drawMarker(context, marker, marker.radius, marker.isTarget ? colours.target : colours.plain, colours.ink);
    if (marker.number === undefined) drawChecks(context, marker, marker.radius * 0.55, colours.ink);
    else drawNumber(context, marker, marker.number, marker.radius, colours.ink);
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
