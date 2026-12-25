import { describe, expect, test } from "bun:test";
import settings from "../../config/online.json";
import { parseFromServer, readToServer, roundInput } from "../../src/online/protocol";
import { NO_INPUT } from "../../src/sim/vehicle";

const send = (message: unknown) => readToServer(JSON.stringify(message));
const PROFILE = { type: "profile", name: "Ana", carId: "comet", horn: "classic", isReady: true } as const;
const DRIVE = { type: "drive", race: 1, from: 10, steps: 2, input: NO_INPUT } as const;

describe("what a browser may tell the server", () => {
  test("a profile comes through with a tidy name", () => {
    expect(send({ ...PROFILE, name: `  ${"x".repeat(40)}` })).toEqual({ ...PROFILE, name: "x".repeat(settings.nameLength) });
  });

  test("anything a car can't do is refused", () => {
    expect(send(DRIVE)).toEqual(DRIVE);
    expect(() => send({ ...DRIVE, input: { ...NO_INPUT, throttle: 5 } })).toThrow("throttle is not between 0 and 1");
    expect(() => send({ ...DRIVE, input: { ...NO_INPUT, steer: "left" } })).toThrow("steer is not a number");
    expect(() => send({ ...DRIVE, steps: 100000 })).toThrow("steps is not between");
    expect(() => send({ ...DRIVE, input: undefined })).toThrow("input is not an object");
  });

  test("unknown cars, words and broken messages are refused", () => {
    expect(() => send({ ...PROFILE, carId: "tank" })).toThrow();
    expect(() => send({ ...PROFILE, name: "   " })).toThrow("name is missing");
    expect(() => send({ type: "cheat" })).toThrow('"cheat" is not a message');
    expect(() => readToServer("{")).toThrow("message is not an object");
    expect(() => send({ type: "race", course: {}, rules: {} })).toThrow();
  });
});

describe("starting a game without a course", () => {
  const streets = { area: { lat: 37.8, lon: -122.4, size: 1200 }, setup: { traffic: "light", speed: "fast", rivals: 0, carId: "comet" }, closedEdges: [3, 9] };
  const RUN = { type: "run", game: "rush", streets, seed: 7, rules: { canWreck: true, bouncesOffCars: false, takesDamage: true } };

  test("comes through as the host sent it", () => {
    expect(send(RUN)).toEqual(RUN as never);
    const start = { x: 1, z: 2, edgeId: 4, s: 12.5 };
    expect(send({ ...RUN, streets: { ...streets, start, startHeading: -1 } })).toMatchObject({ streets: { start, startHeading: -1 } });
  });

  test("anything else is refused", () => {
    expect(() => send({ ...RUN, game: "race" })).toThrow('"race" is not a game');
    expect(() => send({ ...RUN, seed: "seven" })).toThrow("seed is not a number");
    expect(() => send({ ...RUN, streets: undefined })).toThrow("streets is not an object");
    expect(() => send({ ...RUN, streets: { ...streets, closedEdges: ["Main"] } })).toThrow("streets.closedEdges[0] is not a number");
    expect(() => send({ ...RUN, streets: { ...streets, start: { x: 1, z: 2 } } })).toThrow("streets.start.edgeId is not a number");
    expect(() => send({ ...RUN, rules: {} })).toThrow("rules.canWreck");
  });
});

test("a broken message from the server is left out", () => {
  expect(parseFromServer("{")).toBeUndefined();
  expect(parseFromServer('{"type":"race-off"}')).toEqual({ type: "race-off" });
});

test("pedals are rounded the same way for both sides", () => {
  const input = roundInput({ ...NO_INPUT, throttle: 0.123456, steer: -0.98765 });
  expect(input).toMatchObject({ throttle: 0.123, steer: -0.988 });
  expect(JSON.parse(JSON.stringify(input))).toEqual(input);
});
