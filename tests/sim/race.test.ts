import { beforeAll, describe, expect, test } from "bun:test";
import { planRoute, snapToRoad } from "../../src/course/planner";
import { isInsidePolygon } from "../../src/geo/polygon";
import { nearestRoad } from "../../src/world/road-network";
import type { Anchor, CourseDraft, RaceSetup, Route } from "../../src/course/types";
import { Race } from "../../src/sim/race";
import type { TrafficDriver } from "../../src/sim/traffic-driver";
import type { RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import rules from "../../config/scoring.json";
import { flatCity, way } from "../flat-world";
import { loneSedan } from "../hill-race";
import { emptyKerbs, loadRussianHill } from "../russian-hill";

const FRAME = 1 / 60;
let city: City;
let route: Route;
let circuit: Route;

beforeAll(async () => {
  city = await loadRussianHill();
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  const plan = (draft: Partial<CourseDraft>) => {
    const { route: planned, problem } = planRoute(city.network, { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set(), ...draft });
    if (!planned) throw new Error(problem);
    return planned;
  };
  route = plan({ start: at(-400, 300), finish: at(400, -400) });
  const on = (street: string, x: number, z: number): Anchor => {
    const hit = nearestRoad(city.network, { x, z }, (edge) => edge.name === street);
    if (!hit) throw new Error(`no ${street}`);
    return { ...hit.edge.line.at(hit.s), edgeId: hit.edge.id, s: hit.s };
  };
  circuit = plan({
    isCircuit: true,
    laps: 2,
    start: on("Greenwich Street", 180, 60),
    stops: [on("Mason Street", 300, 150), on("Union Street", 180, 300), on("Jones Street", 40, 150)],
  });
});

function startRace(course: Route, setup: Partial<RaceSetup> = {}, streets = city): Race {
  const full: RaceSetup = { traffic: "none", rivals: 0, carId: "comet", speed: "street", ...setup };
  return new Race({ city: streets, route: course, setup: full, closedEdges: new Set(), playerName: "You" });
}

function runToEnd(race: Race, limitSeconds: number): RaceEvent[] {
  const events: RaceEvent[] = [];
  while (race.time < limitSeconds && race.racers.some((racer) => racer.finishTime === undefined)) {
    events.push(...race.update(FRAME, race.demoInput(FRAME)));
  }
  return events;
}

describe("a race through Russian Hill", () => {
  test("counts down before anyone moves", () => {
    const race = startRace(route);
    const { x } = race.player.vehicle;
    const events = Array.from({ length: 120 }, () => race.update(FRAME, { ...NO_INPUT, throttle: 1 })).flat();
    expect(race.phase).toBe("countdown");
    expect(race.player.vehicle.x).toBe(x);
    expect(events.filter((event) => event.type === "count")).toHaveLength(2);
  });

  test("passes every gate in order and finishes", () => {
    const race = startRace(route);
    const events = runToEnd(race, 120);
    const gates = events.flatMap((event) => (event.type === "gate" ? [event.index] : []));
    expect(gates).toEqual(route.gates.slice(1).map((_, i) => i + 1));
    expect(race.phase).toBe("finished");
    expect(events.some((event) => event.type === "finish" && event.isPlayer)).toBe(true);
  });

  test("the autopilot brings a lost car back to the course", () => {
    const race = startRace(route);
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    Object.assign(race.player.vehicle, { x: 300, z: 400 });
    for (let i = 0; i < 4 / FRAME; i++) race.update(FRAME, race.demoInput(FRAME));
    expect(route.line.nearest(race.player.vehicle).distance).toBeLessThan(10);
  });

  test("warns about a missed checkpoint until the player goes back through it", () => {
    const race = startRace(route);
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    const [, gate] = route.gates;
    const events: RaceEvent[] = [];
    for (let s = route.startS; s < gate.s + 34; s += 0.4) {
      const { x, z, dirX, dirZ } = route.line.offsetAt(s, gate.halfWidth + 8);
      Object.assign(race.player.vehicle, { x, z, vx: dirX * 24, vz: dirZ * 24, heading: Math.atan2(dirX, -dirZ) });
      events.push(...race.update(FRAME, NO_INPUT));
    }
    expect(events.filter((event) => event.type === "course-alert")).toEqual([{ type: "course-alert", alert: "missed-gate", nextGate: 1 }]);
    race.respawnPlayer();
    for (let i = 0; i < 90 && race.player.nextGate === 1; i++) race.update(FRAME, { ...NO_INPUT, throttle: 1 });
    expect(race.player.nextGate).toBe(2);
    expect(race.player.courseAlert).toBeUndefined();
  });

  test("a circuit counts laps", () => {
    const race = startRace(circuit);
    runToEnd(race, 200);
    expect(race.player.lapTimes).toHaveLength(2);
    expect(race.player.finishTime).toBeCloseTo(race.player.lapTimes[0] + race.player.lapTimes[1], 5);
  });

  test("rescues rivals from a course that doubles back in a dead end", () => {
    const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
    const stops = [at(300, 60), at(300, 200)];
    const draft = { isCircuit: true, isOpen: false, usesStops: true, laps: 1, start: at(150, 60), stops, closedEdges: new Set<number>() };
    const awkward = planRoute(city.network, draft).route as Route;
    expect(awkward.turns.some((turn) => Math.abs(turn.angle) > 2.6)).toBe(true);
    const race = startRace(awkward, { rivals: 3 });
    while (race.time < 150) race.update(FRAME, NO_INPUT);
    expect(race.racers.slice(1).every((racer) => racer.finishTime !== undefined)).toBe(true);
  });

  test("ranks a full field by finishing order", () => {
    const race = startRace(route, { rivals: 5 });
    runToEnd(race, 200);
    const order = [...race.racers].sort((a, b) => a.place - b.place).map((racer) => racer.finishTime ?? Infinity);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order.every(Number.isFinite)).toBe(true);
  });

  test("heavy traffic keeps moving and rivals still finish", () => {
    const race = startRace(route, { rivals: 3, traffic: "heavy" });
    let flow = 0;
    let samples = 0;
    while (race.time < 60) {
      race.update(FRAME, NO_INPUT);
      flow += race.traffic.reduce((total, car) => total + car.speed, 0) / race.traffic.length;
      samples++;
    }
    expect(race.traffic.length).toBeGreaterThan(40);
    expect(flow / samples).toBeGreaterThan(4);
    runToEnd(race, 240);
    expect(race.racers.slice(1).every((racer) => racer.finishTime !== undefined)).toBe(true);
  }, 20000);

  test("no traffic means an empty city", () => expect(startRace(route).traffic).toHaveLength(0));
});

describe("hitting a wall", () => {
  const ram = (race: Race, speed: number, turn: number): RaceEvent[] => {
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    const { vehicle } = race.player;
    const heading = vehicle.heading + turn;
    Object.assign(vehicle, { heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed });
    const events: RaceEvent[] = [];
    while (race.time < 3 && !events.some(({ type }) => type === "crash")) events.push(...race.update(FRAME, NO_INPUT));
    return events.filter(({ type }) => type === "crash");
  };

  test("hard wrecks the car, which returns to the course from a stop", () => {
    const race = startRace(route, {}, emptyKerbs(city));
    expect(ram(race, 40, Math.PI / 2)).toMatchObject([{ isWreck: true, isPlayer: true, severity: 1 }]);
    expect(race.player.isWrecked).toBe(true);
    const events: RaceEvent[] = [];
    for (let i = 0; i < 3 / FRAME && race.player.isWrecked; i++) events.push(...race.update(FRAME, { ...NO_INPUT, throttle: 1 }));
    expect(events.filter(({ type }) => type === "respawn")).toHaveLength(1);
    expect(race.player.car.speed).toBeLessThan(1);
    expect(route.line.nearest(race.player.vehicle).distance).toBeLessThan(1);
    for (let i = 0; i < 2 / FRAME; i++) race.update(FRAME, { ...NO_INPUT, throttle: 1 });
    expect(race.player.car.speed).toBeGreaterThan(10);
  });

  test("softly does not", () => {
    const race = startRace(route);
    expect(ram(race, 12, Math.PI / 2)).toMatchObject([{ isWreck: false }]);
    expect(race.player.isWrecked).toBe(false);
  });

  test("only bounces when wrecks are turned off", () => {
    const race = startRace(route);
    race.canWreck = false;
    expect(ram(race, 40, Math.PI / 2)).toMatchObject([{ isWreck: false }]);
    expect(race.player.isWrecked).toBe(false);
  });

  test("at the highest speed never puts the car inside a building", () => {
    const isInside = ({ x, z }: { x: number; z: number }) => city.buildings.some((building) => isInsidePolygon({ x, z }, building));
    for (let turn = 0.2; turn < Math.PI * 2; turn += 0.4) {
      const race = startRace(route, { speed: "extreme" });
      race.canWreck = false;
      expect(ram(race, 150, turn).length).toBeGreaterThan(0);
      for (let i = 0; i < 4 / FRAME; i++) race.update(FRAME, NO_INPUT);
      expect({ turn, isInside: isInside(race.player.vehicle) }).toEqual({ turn, isInside: false });
    }
  });
});

test("rivals finish at every speed, and sooner in the faster ones", () => {
  const times = (["street", "fast", "extreme"] as const).map((speed) => {
    const race = startRace(route, { speed, rivals: 3 });
    runToEnd(race, 120);
    return Math.max(...race.racers.map(({ finishTime }) => finishTime ?? Infinity));
  });
  expect(times).toEqual([...times].sort((a, b) => b - a));
  expect(times[0]).toBeLessThan(Infinity);
});

test("with bouncing off cars turned off, a hit costs no speed and still throws the other car", () => {
  const hit = (bouncesOffCars: boolean) => {
    const race = startRace(route, { traffic: "heavy" });
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    const target = loneSedan(race);
    const [dirX, dirZ] = [Math.sin(target.heading), -Math.cos(target.heading)];
    const speed = target.speed + 15;
    Object.assign(race.player.vehicle, { x: target.x - dirX * 7, z: target.z - dirZ * 7, y: target.y, heading: target.heading, vx: dirX * speed, vz: dirZ * speed });
    race.bouncesOffCars = bouncesOffCars;
    const events: RaceEvent[] = [];
    for (let i = 0; i < 40 && !events.some(({ type }) => type === "traffic-hit"); i++) events.push(...race.update(FRAME, { ...NO_INPUT, throttle: 0.5 }));
    expect(events.some((event) => event.type === "traffic-hit" && event.isPlayer)).toBe(true);
    return race.player.car.speed / speed;
  };
  expect(hit(false)).toBeGreaterThan(0.97);
  expect(hit(true)).toBeLessThan(hit(false));
});

test("ploughing into traffic throws the other car and keeps the player on line", () => {
  const race = startRace(route, { traffic: "heavy" });
  while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
  const target = loneSedan(race);
  const { vehicle } = race.player;
  const { heading } = target;
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  Object.assign(vehicle, { x: target.x - sin * 7, z: target.z + cos * 7, y: target.y, heading, vx: sin * 55, vz: -cos * 55 });
  const events: RaceEvent[] = [];
  for (let i = 0; i < 0.3 / FRAME && !target.isWrecked; i++) events.push(...race.update(FRAME, { ...NO_INPUT, throttle: 1 }));
  expect(events).toContainEqual(expect.objectContaining({ type: "traffic-hit", carId: target.id, racerId: 0, isPlayer: true }));
  expect(race.player.car.speed).toBeGreaterThan(55 * 0.6);
  expect(race.player.isWrecked).toBe(false);
  expect(target.speed).toBeGreaterThan(race.player.car.speed);
  expect(Math.abs(Math.sin(vehicle.heading - heading))).toBeLessThan(0.1);
});

describe("a drift that goes on and on", () => {
  const { fullPaySeconds, payAfter } = rules.longDrift;

  function payPerSecond(): number[] {
    const ends = [{ x: -400, z: 0, node: 1 }, { x: 400, z: 0, node: 2 }];
    const open = flatCity([way(1, { highway: "primary", name: "Long Road" }, ends)], []);
    const at = (x: number) => snapToRoad(open.network, { x, z: 0 }) as Anchor;
    const draft = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set<number>() };
    const straight = planRoute(open.network, { ...draft, start: at(-100), finish: at(300) }).route as Route;
    const setup: RaceSetup = { traffic: "none", rivals: 0, carId: "comet", speed: "street" };
    const race = new Race({ city: open, route: straight, setup, closedEdges: new Set(), playerName: "You" });
    while (race.time < 2) race.update(FRAME, { ...NO_INPUT, throttle: 1 });
    const scores = [0];
    while (scores.length < 20) {
      const second = scores.length;
      for (let i = 0; i < 60; i++) race.update(FRAME, { ...NO_INPUT, throttle: 1, steer: 1, eBrake: second === 1 && i < 20 });
      expect(race.player.vehicle.isDrifting).toBe(true);
      scores.push(race.player.driftScore);
    }
    return scores.slice(1).map((score, i) => score - scores[i]);
  }

  test("pays in full for a long bend and hardly anything after that", () => {
    const pay = payPerSecond();
    const [bend, later] = [pay[fullPaySeconds - 2], pay[fullPaySeconds + 1]];
    expect(bend).toBeGreaterThan(pay[1] * 0.75);
    expect(later).toBeGreaterThan(0);
    expect(later).toBeLessThan(bend * payAfter * 1.3);
    expect(pay[pay.length - 1]).toBeLessThan(bend * payAfter * 1.3);
  });
});

test("a driver who can't stop in time crashes into the wreck ahead", () => {
  const race = startRace(route, { traffic: "light" });
  while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
  const late = loneSedan(race, 40) as TrafficDriver;
  const wreck = race.traffic.find((car) => car !== late && !car.isWrecked) as TrafficDriver;
  const { x, y, z, heading } = late;
  wreck.wreck(5);
  Object.assign(wreck, { x: x + Math.sin(heading) * 6, y, z: z - Math.cos(heading) * 6, heading, vx: 0, vz: 0 });
  const events: RaceEvent[] = [];
  for (let i = 0; i < 1 / FRAME; i++) events.push(...race.update(FRAME, NO_INPUT));
  expect(late.isWrecked).toBe(true);
  expect(events).toContainEqual(expect.objectContaining({ type: "traffic-hit", carId: late.id, racerId: undefined, isPlayer: false }));
});
