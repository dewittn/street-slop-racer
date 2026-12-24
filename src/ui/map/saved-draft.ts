import type { CourseDetails, SavedCourse } from "../../course/course-store";
import { snapToRoad } from "../../course/planner";
import { facingAlong, headingTowards } from "../../course/start-pose";
import type { Anchor, CourseDraft, RaceSetup, Route } from "../../course/types";
import { distance, type Pose } from "../../geo/polyline";
import type { Area, Point } from "../../geo/projection";
import type { RoadNetwork } from "../../world/road-network";

export type RestoredDraft = { draft: CourseDraft; lostPoints: number };
export type CourseParts = {
  name: string;
  area: Area;
  network: RoadNetwork;
  draft: CourseDraft;
  route: Route;
  setup: RaceSetup;
};

const SAME_PLACE_M = 1;

export function toCourseDetails({ name, area, network, draft, route, setup }: CourseParts): CourseDetails {
  const { start, startHeading, finish, stops, closedEdges, isCircuit, isOpen, isFree, usesStops, laps } = draft;
  return {
    name,
    area,
    isCircuit,
    isOpen,
    ...(isFree ? { isFree, isStartAutomatic: !start } : {}),
    usesStops,
    laps,
    start: toPoint(start ?? route.gates[0]),
    ...(start && startHeading ? { startFacing: facingAlong(poseAt(network, start), startHeading) } : {}),
    ...(finish ? { finish: toPoint(finish) } : {}),
    stops: stops.map(toPoint),
    closures: [...closedEdges].map((id) => middleOf(network, id)),
    raceLength: route.raceLength,
    setup,
  };
}

export function restoreDraft(network: RoadNetwork, course: SavedCourse): RestoredDraft {
  const snap = (point: Point | undefined): Anchor | undefined => point && snapToRoad(network, point);
  const start = course.isStartAutomatic ? undefined : snap(course.start);
  const finish = snap(course.finish);
  const stops = course.stops.map(snap).filter((anchor) => anchor !== undefined);
  const closures = course.closures.map(snap).filter((anchor) => anchor !== undefined);
  const wanted = (course.isStartAutomatic ? 0 : 1) + (course.finish ? 1 : 0) + course.stops.length + course.closures.length;
  const found = [start, finish].filter(Boolean).length + stops.length + closures.length;
  return {
    draft: {
      isCircuit: course.isCircuit,
      isOpen: course.isOpen,
      isFree: course.isFree,
      usesStops: course.usesStops,
      laps: course.laps,
      start,
      ...(start && course.startFacing !== undefined ? { startHeading: headingTowards(poseAt(network, start), course.startFacing) } : {}),
      finish,
      stops,
      closedEdges: new Set(closures.map(({ edgeId }) => edgeId)),
    },
    lostPoints: wanted - found,
  };
}

export function hasSameLayout(a: CourseDetails, b: CourseDetails): boolean {
  return (
    a.isCircuit === b.isCircuit &&
    Boolean(a.isFree) === Boolean(b.isFree) &&
    Boolean(a.isStartAutomatic) === Boolean(b.isStartAutomatic) &&
    (!a.isCircuit || a.laps === b.laps) &&
    faceSameWay(a.startFacing, b.startFacing) &&
    a.area.lat === b.area.lat &&
    a.area.lon === b.area.lon &&
    a.area.size === b.area.size &&
    areSamePlaces(layoutPoints(a), layoutPoints(b)) &&
    a.closures.length === b.closures.length &&
    a.closures.every((closure) => b.closures.some((other) => distance(closure, other) < SAME_PLACE_M))
  );
}

function faceSameWay(a: number | undefined, b: number | undefined): boolean {
  return a === undefined || b === undefined ? a === b : Math.cos(a - b) > 0;
}

function poseAt({ edges }: RoadNetwork, { edgeId, s }: Anchor): Pose {
  return edges[edgeId].line.at(s);
}

function layoutPoints({ start, stops, finish }: CourseDetails): Point[] {
  return [start, ...stops, ...(finish ? [finish] : [])];
}

function areSamePlaces(a: Point[], b: Point[]): boolean {
  return a.length === b.length && a.every((point, i) => distance(point, b[i]) < SAME_PLACE_M);
}

function middleOf(network: RoadNetwork, edgeId: number): Point {
  const { line } = network.edges[edgeId];
  return toPoint(line.at(line.length / 2));
}

function toPoint({ x, z }: Point): Point {
  return { x, z };
}
