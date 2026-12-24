import { describe, expect, test } from "bun:test";
import { readFields, readFlag, readList, readNumber, readPositive, readText } from "../../src/course/read-fields";

describe("reading saved or sent values", () => {
  test("hands back what fits", () => {
    expect(readFields({ a: 1 }, "it")).toEqual({ a: 1 });
    expect(readList([1, 2], "it", readNumber)).toEqual([1, 2]);
    expect(readText("Ana", "it")).toBe("Ana");
    expect(readFlag(false, "it")).toBe(false);
    expect(readPositive(2, "it")).toBe(2);
  });

  test("names the part that doesn't fit", () => {
    expect(() => readFields([], "message")).toThrow("message is not an object");
    expect(() => readFields(null, "message")).toThrow("message is not an object");
    expect(() => readList([1, "x"], "stops", readNumber)).toThrow("stops[1] is not a number");
    expect(() => readList("x", "stops", readNumber)).toThrow("stops is not a list");
    expect(() => readText("  ", "name")).toThrow("name is missing");
    expect(() => readFlag(1, "isReady")).toThrow("isReady is not true or false");
    expect(() => readNumber(Number.NaN, "steer")).toThrow("steer is not a number");
    expect(() => readPositive(0, "laps")).toThrow("laps is not above zero");
  });
});
