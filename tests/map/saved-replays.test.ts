import { expect, test } from "bun:test";
import { resultLine } from "../../src/ui/map/saved-replays";

test("a saved race says how it went", () => {
  expect(resultLine({ game: "race", seconds: 151.4, place: 2, racers: 4 })).toBe("2:31.4, 2nd of 4");
});

test("a race without rivals leaves out the place", () => {
  expect(resultLine({ game: "race", seconds: 151.4, place: 1, racers: 1 })).toBe("2:31.4");
});

test("the other games say what they count", () => {
  expect(resultLine({ game: "rush", points: 950, corners: 1 })).toBe("950 points, 1 corner");
  expect(resultLine({ game: "derby", cars: 12 })).toBe("12 cars hit");
});
