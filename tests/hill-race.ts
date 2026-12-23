import { planRoute, snapToRoad } from "../src/course/planner";
import { planRivalRoutes } from "../src/course/rival-routes";
import type { Anchor, CourseDraft, RaceSetup, Route } from "../src/course/types";
import { Race } from "../src/sim/race";
import type { City } from "../src/world/city";

export const FRAME = 1 / 60;

export type HillCourse = { city: City; route: Route; makeRace: (setup?: Partial<RaceSetup>) => Race };

export function hillCourse(city: City, isOpen: boolean): HillCourse {
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  const draft: CourseDraft = {
    isCircuit: false, isOpen, usesStops: true, laps: 1, start: at(-400, 300), finish: at(400, -400), stops: [], closedEdges: new Set(),
  };
  const { route, problem } = planRoute(city.network, draft);
  if (!route) throw new Error(problem);
  const makeRace = (changes: Partial<RaceSetup> = {}): Race => {
    const setup: RaceSetup = { traffic: "none", rivals: 0, carId: "comet", speed: "street", ...changes };
    const rivalRoutes = isOpen ? planRivalRoutes(city.network, draft, setup.rivals) : [];
    return new Race({ city, route, rivalRoutes, setup, closedEdges: draft.closedEdges, playerName: "You" });
  };
  return { city, route, makeRace };
}
