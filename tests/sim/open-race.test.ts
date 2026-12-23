import { beforeAll, describe, expect, test } from "bun:test";
import { planRoute, snapToRoad } from "../../src/course/planner";
import { planRivalRoutes } from "../../src/course/rival-routes";
import type { Anchor, CourseDraft, Route } from "../../src/course/types";
import { Race } from "../../src/sim/race";
import type { RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { loadRussianHill } from "../russian-hill";

const FRAME = 1 / 60;
let city: City;
let draft: CourseDraft;
let route: Route;

beforeAll(async () => {
  city = await loadRussianHill();
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  draft = { isCircuit: false, isOpen: true, usesStops: true, laps: 1, start: at(-400, 300), finish: at(400, -400), stops: [], closedEdges: new Set() };
  route = planOpen();
});

function planOpen(changes: Partial<CourseDraft> = {}): Route {
  const { route: planned, problem } = planRoute(city.network, { ...draft, ...changes });
  if (!planned) throw new Error(problem);
  return planned;
}

function startRace(rivals: number, course = route, traffic: "none" | "heavy" = "none"): Race {
  const rivalRoutes = planRivalRoutes(city.network, draft, rivals);
  const race = new Race({ city, route: course, rivalRoutes, setup: { traffic, rivals, carId: "comet", speed: "street" }, closedEdges: new Set(), playerName: "You" });
  while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
  return race;
}

function driveThrough(race: Race, gate: Route["gates"][number], direction: 1 | -1, lift = 0): RaceEvent[] {
  const { vehicle } = race.player;
  const [dirX, dirZ] = [gate.dirX * direction, gate.dirZ * direction];
  const [x, z] = [gate.x - dirX * 8, gate.z - dirZ * 8];
  const y = city.ground.heightAt(x, z, Infinity) + lift;
  Object.assign(vehicle, { x, y, z, vx: dirX * 20, vy: 0, vz: dirZ * 20, heading: Math.atan2(dirX, -dirZ), isGrounded: lift === 0 });
  const events: RaceEvent[] = [];
  for (let i = 0; i < 0.8 / FRAME; i++) events.push(...race.update(FRAME, NO_INPUT));
  return events;
}

describe("an open race", () => {
  test("rivals reach the finish by different streets, through heavy traffic", () => {
    const race = startRace(5, route, "heavy");
    const streets = race.racers.map(() => new Set<number>());
    while (race.time < 150 && race.racers.some(({ finishTime }) => finishTime === undefined)) {
      race.update(FRAME, race.demoInput(FRAME));
      race.racers.forEach(({ vehicle }, i) => streets[i].add(city.roads.hitsNear(vehicle, 20)[0]?.edge.id));
    }
    expect(race.racers.every(({ finishTime }) => finishTime !== undefined)).toBe(true);
    const shared = [...streets[1]].filter((id) => streets[2].has(id));
    expect(shared.length).toBeLessThan(streets[1].size * 0.7);
  });

  test("the finish counts from either direction", () => {
    for (const direction of [1, -1] as const) {
      const race = startRace(0);
      const events = driveThrough(race, route.gates[1], direction);
      expect(events.some(({ type }) => type === "finish")).toBe(true);
      expect(race.player.distanceLeft).toBe(0);
    }
  });

  test("passing far above or below the finish doesn't count", () => {
    const race = startRace(0);
    expect(driveThrough(race, route.gates[1], 1, 12).some(({ type }) => type === "finish")).toBe(false);
  });

  test("a placed checkpoint has to be passed before the finish", () => {
    const stop = snapToRoad(city.network, { x: 0, z: 0 }) as Anchor;
    const course = planOpen({ stops: [stop] });
    const race = startRace(0, course);
    const early = driveThrough(race, course.gates[2], 1);
    expect(early.filter(({ type }) => type === "finish" || type === "gate")).toHaveLength(0);
    expect(early).toContainEqual({ type: "course-alert", alert: "missed-gate", nextGate: 1 });
    expect(driveThrough(race, course.gates[1], -1)).toContainEqual({ type: "gate", index: 1, total: 2 });
    expect(driveThrough(race, course.gates[2], -1).some(({ type }) => type === "finish")).toBe(true);
  });

  test("ranks by the driving distance left, on any street", () => {
    const race = startRace(1);
    expect(race.player.distanceLeft).toBeGreaterThan(route.raceLength * 0.95);
    const elsewhere = city.roads.hitsNear({ x: 250, z: -250 }, 80)[0];
    const { x, z } = elsewhere.edge.line.at(elsewhere.s);
    Object.assign(race.player.vehicle, { x, z, y: city.ground.heightAt(x, z, Infinity), vx: 0, vz: 0 });
    race.update(FRAME, NO_INPUT);
    expect(race.player.place).toBe(1);
    const straight = Math.hypot(x - route.gates[1].x, z - route.gates[1].z);
    expect(race.player.distanceLeft).toBeGreaterThan(straight * 0.95);
    expect(race.player.distanceLeft).toBeLessThan(straight * 2);
    expect(race.player.isGoingWrongWay).toBe(false);
  });

  test("rescues a rival that jitters against a wall without getting anywhere", () => {
    const race = startRace(1);
    const rival = race.racers[1];
    const wedged = { x: rival.vehicle.x, z: rival.vehicle.z + 200 };
    let rescued = false;
    for (let i = 0; i < 4 / FRAME && !rescued; i++) {
      Object.assign(rival.vehicle, wedged, { vx: i % 2 ? 3 : -3 });
      rescued = race.update(FRAME, NO_INPUT).some((event) => event.type === "respawn" && event.racerId === rival.id);
    }
    expect(rescued).toBe(true);
  });

  test("puts the player back on the street they were on, facing the short way", () => {
    const race = startRace(0);
    const { edge, s } = city.roads.hitsNear({ x: 150, z: 100 }, 80)[0];
    const { x, z } = edge.line.at(s);
    Object.assign(race.player.vehicle, { x, z, y: city.ground.heightAt(x, z, Infinity) });
    race.update(FRAME, NO_INPUT);
    race.respawnPlayer();
    const { vehicle, distanceLeft } = race.player;
    expect(edge.line.nearest(vehicle).distance).toBeLessThan(1);
    Object.assign(vehicle, { x: vehicle.x + Math.sin(vehicle.heading) * 10, z: vehicle.z - Math.cos(vehicle.heading) * 10 });
    race.update(FRAME, NO_INPUT);
    expect(race.player.distanceLeft).toBeLessThan(distanceLeft - 5);
  });
});
