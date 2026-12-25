import { describe, expect, test } from "bun:test";
import { SettingsStore } from "../src/settings/settings-store";
import { formatDistance, speedIn, unitsFor } from "../src/settings/units";
import { MemoryStorage } from "./memory-storage";

describe("units", () => {
  test("follow the player's region until they choose", () => {
    expect(["en-US", "en-GB", "en"].map(unitsFor)).toEqual(["mi", "mi", "mi"]);
    expect(["de-DE", "en-AU", "fr"].map(unitsFor)).toEqual(["km", "km", "km"]);
  });

  test("distances in miles and feet, or kilometres and metres", () => {
    expect(formatDistance(1609.344, "mi")).toBe("1.0 mi");
    expect(formatDistance(161, "mi")).toBe("0.1 mi");
    expect(formatDistance(100, "mi")).toBe("350 ft");
    expect(formatDistance(1, "mi")).toBe("50 ft");
    expect(formatDistance(1240, "km")).toBe("1.2 km");
    expect(formatDistance(996, "km")).toBe("1.0 km");
    expect(formatDistance(204, "km")).toBe("200 m");
    expect(formatDistance(Infinity, "km")).toBe("–");
  });

  test("speed is never negative", () => {
    expect(speedIn("km", -10)).toEqual({ value: 36, label: "KM/H" });
    expect(speedIn("mi", 10)).toEqual({ value: 22, label: "MPH" });
  });
});

describe("SettingsStore", () => {
  test("remembers choices and tells listeners", () => {
    const storage = new MemoryStorage();
    const settings = new SettingsStore(storage, "en-US");
    let calls = 0;
    const stop = settings.onChange(() => calls++);
    settings.change({ steering: 1.2 });
    settings.change({ units: "km", wallCrashes: false, carHits: "damage", ghost: false, sound: false });
    stop();
    settings.change({ steering: 1.3 });
    expect(calls).toBe(2);
    expect(new SettingsStore(storage, "en-US")).toMatchObject({ steering: 1.3, units: "km", wallCrashes: false, carHits: "damage", ghost: false, sound: false });
  });

  test.each([[true, "bounce"], [false, "through"]] as const)("reads what was saved before cars could be damaged: %s", (carBounces, carHits) => {
    const storage = new MemoryStorage();
    storage.setItem("streetview-racer.settings", JSON.stringify({ carBounces }));
    expect(new SettingsStore(storage, "en-US").carHits).toBe(carHits);
  });

  test("keeps steering on its steps and within its limits", () => {
    const settings = new SettingsStore(new MemoryStorage(), "en-US");
    settings.change({ steering: 1.1 + 0.1 });
    expect(settings.steering).toBe(1.2);
    settings.change({ steering: 9 });
    expect(settings.steering).toBe(2);
  });

  test.each(["{", "null", "[]", '{"steering":"fast","units":"leagues","wallCrashes":"no","carHits":"ram","ghost":1,"sound":"loud"}'])("falls back when the saved settings are %s", (saved) => {
    const storage = new MemoryStorage();
    storage.setItem("streetview-racer.settings", saved);
    expect(new SettingsStore(storage, "en-US")).toMatchObject({ steering: 1, units: "mi", wallCrashes: true, carHits: "bounce", ghost: true, sound: true });
  });
});
