import { describe, expect, test } from "bun:test";
import usual from "../../config/race-look.json";
import { TIMES_OF_DAY } from "../../src/course/time-of-day";
import { moodFor, withChanges } from "../../src/render/mood";
import { toSunDirection } from "../../src/render/race/stage/haze";

describe("moods", () => {
  test("afternoon uses the usual look with nothing added", () => {
    expect(moodFor("afternoon")).toEqual({ look: usual });
  });

  test("every time of day keeps the settings it doesn't change", () => {
    for (const time of TIMES_OF_DAY) {
      const { look } = moodFor(time);
      expect(look.camera).toEqual(usual.camera);
      expect(look.haze.closedAt).toBe(usual.haze.closedAt);
      expect(look.sun.shadowMapSize).toBe(usual.sun.shadowMapSize);
    }
  });

  test("the sun is low at sunset and dim at night", () => {
    expect(toSunDirection(moodFor("sunset").look.sun).y).toBeLessThan(toSunDirection(usual.sun).y / 2);
    expect(moodFor("night").look.sun.intensity).toBeLessThan(usual.sun.intensity / 5);
  });

  test("the city is lit a little at sunset and fully at night, when the streets are wet", () => {
    const [sunset, night] = [moodFor("sunset").lights, moodFor("night").lights];
    expect(moodFor("afternoon").lights).toBeUndefined();
    expect(sunset?.windows.share).toBeLessThan(night?.windows.share ?? 0);
    expect(sunset?.lamps.power).toBeLessThan(night?.lamps.power ?? 0);
    expect(sunset?.rain).toBe(0);
    expect(night?.rain).toBeGreaterThan(0);
  });
});

describe("changing settings", () => {
  test("replaces only the named values and leaves the original alone", () => {
    const base = { sun: { color: "white", heading: 10 }, tint: [1, 2] };
    expect(withChanges(base, { sun: { heading: 20 }, tint: [3] })).toEqual({ sun: { color: "white", heading: 20 }, tint: [3] });
    expect(base.sun.heading).toBe(10);
  });

  test("refuses a setting that doesn't exist", () => {
    expect(() => withChanges({ sun: { heading: 10 } }, { sun: { headng: 20 } })).toThrow("headng");
  });
});
