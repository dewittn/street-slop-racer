import { planRoute, snapToRoad } from "../src/course/planner";
import { planRivalRoutes } from "../src/course/rival-routes";
import type { Anchor, CourseDraft, RaceRequest, RaceSetup, Route, RushPlan, TrafficLevel } from "../src/course/types";
import { Race } from "../src/sim/race";
import type { Entrant } from "../src/sim/starting-grid";
import type { TrafficCar } from "../src/sim/types";
import { NO_INPUT } from "../src/sim/vehicle";
import type { City } from "../src/world/city";

export const FRAME = 1 / 60;
const LEVEL_PITCH = 0.03;

export type HillCourse = { city: City; route: Route; rush?: RushPlan; makeRace: (setup?: Partial<RaceSetup>, guests?: readonly Entrant[]) => Race };

export function loneSedan(race: Race, clearM = 14): TrafficCar {
  const lone = findLoneSedan(race, clearM);
  if (!lone) throw new Error("no sedan has the road to itself");
  return lone;
}

export function waitForLoneSedan(race: Race, longestS = 10): TrafficCar {
  for (let waited = 0; waited < longestS && !findLoneSedan(race); waited += FRAME) race.update(FRAME, { ...NO_INPUT, brake: 1 });
  return loneSedan(race);
}

function findLoneSedan(race: Race, clearM = 14): TrafficCar | undefined {
  const others = [...race.traffic, ...race.racers.map(({ vehicle }) => vehicle)];
  const room = (car: TrafficCar) => Math.min(...others.filter((other) => other !== car).map(({ x, z }) => Math.hypot(x - car.x, z - car.z)));
  return race.traffic.find((car) => car.kind === "sedan" && car.speed > 9 && Math.abs(car.pitch) < LEVEL_PITCH && room(car) > clearM);
}

export function gameOn(city: City, { route, rush, setup: planned, draft }: RaceRequest): HillCourse {
  const makeRace = (changes: Partial<RaceSetup> = {}, guests: readonly Entrant[] = []): Race => {
    return new Race({ city, route, setup: { ...planned, ...changes }, closedEdges: draft.closedEdges, playerName: "You", guests });
  };
  return { city, route, rush, makeRace };
}

export function streetsOf({ area, network }: City, traffic: TrafficLevel = "none") {
  return { area, network, setup: { traffic, rivals: 0, carId: "comet", speed: "fast" }, closedEdges: new Set<number>() } as const;
}

export function hillCourse(city: City, isOpen: boolean): HillCourse {
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  const draft: CourseDraft = {
    isCircuit: false, isOpen, usesStops: true, laps: 1, start: at(-400, 300), finish: at(400, -400), stops: [], closedEdges: new Set(),
  };
  const { route, problem } = planRoute(city.network, draft);
  if (!route) throw new Error(problem);
  const makeRace = (changes: Partial<RaceSetup> = {}, guests: readonly Entrant[] = []): Race => {
    const setup: RaceSetup = { traffic: "none", rivals: 0, carId: "comet", speed: "street", ...changes };
    const rivalRoutes = isOpen ? planRivalRoutes(city.network, draft, setup.rivals) : [];
    return new Race({ city, route, rivalRoutes, setup, closedEdges: draft.closedEdges, playerName: "You", guests });
  };
  return { city, route, makeRace };
}
