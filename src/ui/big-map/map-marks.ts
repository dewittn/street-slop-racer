import settings from "../../../config/big-map.json";
import text from "../../../config/text/big-map.json";
import type { Gate, Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { Racer, RaceView } from "../../sim/types";
import { shortenStreet } from "../../world/shorten-street";
import { fill } from "../dom";
import type { GateMarker } from "../hud/map-gates";
import type { FreeSpace } from "./free-space";
import type { MapView } from "./map-view";
import type { Measure } from "./name-layout";

export type Tag = Point & { text: string; isTarget: boolean };
export type PlacedTag = Tag & { width: number; height: number };
export type Rival = Point & { paint: string };
export type Pin = Point & { angle: number };
export type Marks = { gates: GateMarker[]; pin?: Pin; passing: Point[]; rivals: Rival[]; tags: Tag[] };
export type GateAhead = { gate: Gate; index: number; isNext: boolean };
export type Course = { route: Route; race: Pick<RaceView, "player" | "racers">; destination?: Point & { name: string } };

const { targetPx, gatePx, passingPx, rivalPx, carPx, rim, tag: tagLook } = settings.marks;
const { marks: words } = text;

export function collectMarks(course: Course, view: MapView): Marks {
  const { route, race, destination } = course;
  const marks: Marks = { gates: [], passing: [], rivals: [], tags: [] };
  if (route.isFree && destination) addTarget(marks, destination, shortenStreet(destination.name), view);
  if (!route.isFree) addCourse(marks, course, view);
  for (const { isPlayer, name, paint, vehicle } of race.racers) {
    if (isPlayer) continue;
    const at = view.toScreen(vehicle);
    marks.rivals.push({ ...at, paint });
    marks.tags.push({ ...at, text: name, isTarget: false });
  }
  return marks;
}

export function gatesAhead({ gates, isCircuit, isRush, laps }: Route, { nextGate, finishTime, lap }: Racer): GateAhead[] {
  if (finishTime !== undefined) return [];
  const hasMoreLaps = isCircuit && lap < laps;
  return gates
    .map((gate, index) => ({ gate, index, isNext: index === nextGate }))
    .filter(({ index, isNext }) => index > 0 && (isNext || (!isRush && (index > nextGate || hasMoreLaps))));
}

function addCourse(marks: Marks, { route, race: { player } }: Course, view: MapView): void {
  const { gates, isCircuit, isOpen, isRush } = route;
  const endName = isCircuit ? words.line : words.finish;
  for (const { gate, index, isNext } of gatesAhead(route, player)) {
    const isEnd = gate.kind === "finish";
    const number = isEnd ? undefined : index;
    if (isNext) {
      addTarget(marks, gate, isEnd ? endName : targetName(gate, index), view, number);
      continue;
    }
    const at = view.toScreen(gate);
    if (isEnd) marks.tags.push({ ...at, text: endName, isTarget: false });
    if (isEnd || isOpen) marks.gates.unshift({ ...at, radius: gatePx, isTarget: false, number });
    else marks.passing.push(at);
  }
  if (isCircuit || isRush) return;
  const start = view.toScreen(gates[0]);
  marks.passing.push(start);
  marks.tags.push({ ...start, text: words.start, isTarget: false });
}

function targetName({ corner }: Gate, index: number): string {
  return corner ? corner.streets.map(shortenStreet).join(words.and) : fill(words.checkpoint, { number: index });
}

function addTarget(marks: Marks, place: Point, name: string, view: MapView, number?: number): void {
  const spot = view.toScreen(place);
  const at = pinned(spot, view);
  if (at.x !== spot.x || at.z !== spot.z) marks.pin = { ...at, angle: Math.atan2(spot.z - at.z, spot.x - at.x) };
  marks.gates.push({ ...at, radius: targetPx, isTarget: true, number });
  if (name) marks.tags.unshift({ ...at, text: name, isTarget: true });
}

function pinned(at: Point, { size: { width, height } }: MapView): Point {
  const middle = { x: width / 2, z: (rim.top + height - rim.bottom) / 2 };
  const [dx, dz] = [at.x - middle.x, at.z - middle.z];
  const reach = Math.min((width / 2 - rim.side) / Math.abs(dx || 1), (height - rim.top - rim.bottom) / 2 / Math.abs(dz || 1));
  if (reach >= 1) return at;
  return { x: middle.x + dx * reach, z: middle.z + dz * reach };
}

export function blockMarks({ gates, passing, rivals }: Marks, car: Point, space: FreeSpace): void {
  space.block({ ...car, radius: carPx * 1.4 });
  for (const { x, z, radius } of gates) space.block({ x, z, radius });
  for (const { x, z } of passing) space.block({ x, z, radius: passingPx });
  for (const { x, z } of rivals) space.block({ x, z, radius: rivalPx });
}

export function placeTags(tags: readonly Tag[], { size }: MapView, space: FreeSpace, measure: Measure): PlacedTag[] {
  return tags.flatMap((tag) => {
    const width = measure(tag.text, tagLook.fontPx) + tagLook.paddingPx * 2;
    const height = tagLook.fontPx * tagLook.heightEm;
    const [aside, away] = [width / 2 + tagLook.offsetPx, height / 2 + tagLook.offsetPx];
    const options = [[aside, 0], [-aside, 0], [0, -away], [0, away], [aside, -away], [aside, away], [-aside, -away], [-aside, away]];
    const spots = options.map(([x, z]) => ({ x: tag.x + x, z: tag.z + z, angle: 0, width, height }));
    const isInView = ({ x, z }: Point) => x > width / 2 && x < size.width - width / 2 && z > 0 && z < size.height;
    const spot = spots.find((candidate) => isInView(candidate) && space.claim(candidate, 0));
    return spot ? [{ ...tag, ...spot }] : [];
  });
}
