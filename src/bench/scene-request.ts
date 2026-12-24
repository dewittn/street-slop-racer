import bench from "../../config/bench.json";
import { requestDerby } from "../course/derby";
import { planRoute, snapToRoad } from "../course/planner";
import { readTimeOfDay } from "../course/time-of-day";
import type { CourseDraft, RaceRequest, RaceSetup, SpeedClass, TrafficLevel } from "../course/types";
import type { Area } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";

export type Scene = (typeof bench.scenes)[number];

export function requestScene({ name, game, setup: planned }: Scene, area: Area, network: RoadNetwork): RaceRequest {
  const setup: RaceSetup = {
    ...planned,
    traffic: planned.traffic as TrafficLevel,
    speed: planned.speed as SpeedClass,
    timeOfDay: readTimeOfDay(planned.timeOfDay),
  };
  const request = game === "derby" ? requestDerby({ area, network, setup, closedEdges: new Set() }) : requestRace(name, setup, area, network);
  if (!request) throw new Error(`The scene ${name} has nowhere to start.`);
  return request;
}

function requestRace(courseName: string, setup: RaceSetup, area: Area, network: RoadNetwork): RaceRequest {
  const { start, finish } = bench.course;
  const draft: CourseDraft = {
    isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set(),
    start: snapToRoad(network, start),
    finish: snapToRoad(network, finish),
  };
  const { route, problem } = planRoute(network, draft);
  if (!route) throw new Error(`The scene ${courseName} has no route: ${problem}.`);
  return { area, network, draft, route, rules: "route", setup, courseName };
}
