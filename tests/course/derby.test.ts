import { expect, test } from "bun:test";
import tuning from "../../config/derby.json";
import { requestDerby } from "../../src/course/derby";
import { DerbyScores } from "../../src/course/derby-scores";
import { snapToRoad } from "../../src/course/planner";
import type { RaceSetup } from "../../src/course/types";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads } from "../flat-world";
import { MemoryStorage } from "../memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const setup: RaceSetup = { traffic: "light", speed: "fast", rivals: 4, carId: "comet" };

test("a derby starts where a free drive would, without rivals", () => {
  const start = snapToRoad(network, { x: -250, z: 0 });
  const request = requestDerby({ area: AREA, network, setup, closedEdges: new Set(), start, startHeading: -1 })!;
  expect(request.route).toMatchObject({ isFree: true, isDerby: true });
  expect(request.route.line.at(request.route.startS)).toMatchObject({ x: expect.closeTo(-250), z: expect.closeTo(0) });
  expect(request.setup).toEqual({ ...setup, rivals: 0 });
});

test("there is always traffic to hit", () => {
  const request = requestDerby({ area: AREA, network, setup: { ...setup, traffic: "none" }, closedEdges: new Set() })!;
  expect(request.setup.traffic as string).toBe(tuning.trafficInsteadOfNone);
});

test("it can't start when every street is closed", () => {
  expect(requestDerby({ area: AREA, network, setup, closedEdges: new Set(network.edges.map(({ id }) => id)) })).toBeUndefined();
});

test("the most cars hit in an area is kept, away from the Street Rush scores", () => {
  const storage = new MemoryStorage();
  const scores = new DerbyScores(storage);
  expect(scores.record(AREA, setup, { cars: 12 })).toEqual({ best: { cars: 12 }, isNew: true });
  expect(scores.record(AREA, setup, { cars: 9 })).toEqual({ best: { cars: 12 }, isNew: false });
  expect(new DerbyScores(storage).best(AREA, setup)).toEqual({ cars: 12 });
  expect(storage.length).toBe(1);
  storage.setItem(tuning.scores.storageKey, "{");
  expect(() => scores.best(AREA, setup)).toThrow("can't be read");
});
