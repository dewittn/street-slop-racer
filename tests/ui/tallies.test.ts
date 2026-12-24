import { describe, expect, test } from "bun:test";
import text from "../../config/text/race.json";
import { TALLIES } from "../../src/ui/hud/tallies";

const racer = (score: number, finishTime?: number) => ({ score, finishTime });

describe("what the final table counts", () => {
  test("a race counts time, and says who is still on the road", () => {
    expect(TALLIES.race.result(racer(0, 65.4))).toBe("1:05.40");
    expect(TALLIES.race.result(racer(0))).toBe(text.results.racing);
  });

  test("a derby counts cars", () => {
    expect(TALLIES.derby.result(racer(12, 90))).toBe("12");
    expect([1, 12].map((cars) => TALLIES.derby.headline(racer(cars, 90)))).toEqual(["1 car", "12 cars"]);
  });

  test("a rush counts points, also while someone is still driving", () => {
    expect(TALLIES.rush.result(racer(0))).toBe("0");
    expect(TALLIES.rush.headline(racer(850, 40))).toBe("850 points");
  });
});
