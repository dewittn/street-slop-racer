import { expect, test } from "bun:test";
import { shownDials } from "../../src/ui/map/setup-step";

const sprint = { isCircuit: false, isOpen: false, stops: [] };
const checkpoint = { x: 0, z: 0, edgeId: 0, s: 0 };
const EVERYWHERE = ["speed", "traffic", "timeOfDay", "carHits", "wallHits"] as const;

test("laps show for circuits only", () => {
  expect(shownDials("race", sprint)).toEqual(["rivals", ...EVERYWHERE, "ghost"]);
  expect(shownDials("race", { ...sprint, isCircuit: true })).toEqual(["rivals", "laps", ...EVERYWHERE, "ghost"]);
});

test("checkpoints can be turned off on open routes that have some", () => {
  expect(shownDials("race", { ...sprint, isOpen: true })).not.toContain("checkpoints");
  expect(shownDials("race", { ...sprint, isOpen: true, stops: [checkpoint] })).toContain("checkpoints");
  expect(shownDials("race", { ...sprint, stops: [checkpoint] })).not.toContain("checkpoints");
});

test("games without a course leave out everything about the course", () => {
  const circuit = { isCircuit: true, isOpen: false, stops: [checkpoint] };
  for (const gameId of ["rush", "derby", "free"] as const) expect(shownDials(gameId, circuit)).toEqual([...EVERYWHERE]);
});
