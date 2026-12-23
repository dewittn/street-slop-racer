import look from "../../../config/minimap.json";
import type { Point } from "../../geo/projection";
import type { CrossStreet } from "../../world/cross-streets";
import { shortenStreet } from "../../world/shorten-street";
import { onMap, type GateMarker, type MapFrame } from "./map-gates";

export type Sign = { text: string; left: number; top: number; width: number; height: number; fontPx: number; isNext: boolean; isWanted: boolean };
export type SignColours = { plate: string; next: string; ink: string; wanted: string; wantedInk: string };
type Player = Point & { heading: number };
type Measure = (text: string, fontPx: number) => number;
type Scene = { player: Player; frame: MapFrame; markers: readonly GateMarker[]; canvasWidth: number; measure: Measure };

const { signs: style } = look;
const ELLIPSIS = "…";

export function layOutSigns(streets: readonly CrossStreet[], { player, frame, markers, canvasWidth, measure }: Scene): Sign[] {
  const { centre, radius, ratio } = frame;
  const placed: Sign[] = [];
  for (const { name, at, side, metres, isWanted = false } of streets) {
    const spot = onMap(at, player, frame);
    if (Math.hypot(spot.x - centre.x, spot.z - centre.z) > radius) continue;
    const isAhead = side === "ahead";
    const isNext = metres === streets[0].metres;
    const { font, height } = isNext ? style.next : style.plain;
    const [fontPx, gap, padding] = [font * ratio, style.gap * ratio, style.padding * ratio];
    const isLeft = side === "left";
    const beside = markers.filter((marker) => Math.abs(marker.z - spot.z) < marker.radius + (height * ratio) / 2);
    const start = clearOfMarkers(spot.x, gap, isLeft, beside);
    const besideRoom = isLeft ? start : canvasWidth - start;
    const room = (isAhead ? Math.min(spot.x, canvasWidth - spot.x) * 2 : Math.max(besideRoom, style.leastRoom * ratio)) - padding * 2;
    const words = isAhead ? `${style.aheadMark} ${shortenStreet(name)}` : shortenStreet(name);
    const text = fitText(words, room, (part) => measure(part, fontPx));
    const width = measure(text, fontPx) + padding * 2;
    const beyond = isAhead ? height * ratio + gap / 3 : 0;
    const besideLeft = isLeft ? start - width : start;
    const left = isAhead ? spot.x - width / 2 : Math.max(0, Math.min(besideLeft, canvasWidth - width));
    const sign = { text, left, top: spot.z - beyond - (height * ratio) / 2, width, height: height * ratio, fontPx, isNext, isWanted };
    if (!placed.some((other) => overlaps(sign, other))) placed.push(sign);
  }
  return placed;
}

export function drawSigns(context: CanvasRenderingContext2D, signs: readonly Sign[], colours: SignColours, ratio: number): void {
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const { text, left, top, width, height, fontPx, isNext, isWanted } of signs) {
    const ink = isWanted ? colours.wantedInk : colours.ink;
    const plate = isNext ? colours.next : colours.plate;
    context.fillStyle = isWanted ? colours.wanted : plate;
    context.strokeStyle = ink;
    context.lineWidth = style.rim * ratio;
    context.beginPath();
    context.roundRect(left, top, width, height, style.corner * ratio);
    context.fill();
    context.stroke();
    context.fillStyle = ink;
    context.font = signFont(fontPx);
    context.fillText(text, left + width / 2, top + height / 2 + fontPx * style.baselineShift);
  }
}

export function signFont(fontPx: number): string {
  return `800 ${fontPx}px Overpass, sans-serif`;
}

function clearOfMarkers(junction: number, gap: number, isLeft: boolean, markers: readonly GateMarker[]): number {
  const edges = markers.map(({ x, radius }) => (isLeft ? junction - x : x - junction) + radius + gap / 3);
  const away = Math.max(gap, ...edges.filter((edge) => edge < gap * style.markerReach));
  return isLeft ? junction - away : junction + away;
}

function fitText(text: string, room: number, widthOf: (text: string) => number): string {
  if (widthOf(text) <= room) return text;
  let kept = text.length - 1;
  while (kept > 1 && widthOf(text.slice(0, kept).trimEnd() + ELLIPSIS) > room) kept--;
  return text.slice(0, kept).trimEnd() + ELLIPSIS;
}

function overlaps(a: Sign, b: Sign): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}
