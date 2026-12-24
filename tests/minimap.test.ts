import { describe, expect, test } from "bun:test";
import look from "../config/minimap.json";
import { pastTheRim, targetMarker, type GateMarker, type MapFrame } from "../src/ui/hud/map-gates";
import { layOutSigns } from "../src/ui/hud/map-signs";
import { easeRange } from "../src/ui/hud/minimap";
import { placeFacing, StreetGuide } from "../src/sim/street-guide";
import { shortenStreet } from "../src/world/shorten-street";
import type { CrossStreet } from "../src/world/cross-streets";
import { crossroads, flatCity } from "./flat-world";
import type { OsmWay } from "../src/world/osm";

const frame: MapFrame = { centre: { x: 200, z: 180 }, anchor: { x: 200, z: 260 }, radius: 180, scale: 1, ratio: 1 };
const car = { x: 0, z: 0, heading: 0 };
const WIDTH = 500;
const measure = (text: string, fontPx: number) => text.length * fontPx * 0.6;

function street(name: string, metres: number, side: CrossStreet["side"] = "both"): CrossStreet {
  return { name, metres, side, isRaised: false, kerbs: {}, at: { x: 0, z: -metres } };
}

const lay = (streets: CrossStreet[], markers: GateMarker[] = []) => layOutSigns(streets, { player: car, frame, markers, canvasWidth: WIDTH, measure });

describe("other people on the map", () => {
  test("someone out of range is pinned to the rim in their direction, someone near is left alone", () => {
    const near = { name: "Ana", vehicle: { x: 0, z: -50 } };
    const far = { name: "Ben", vehicle: { x: 900, z: -80 } };
    const [pinned, ...others] = pastTheRim([near, far], car, frame, 7);
    expect(others).toEqual([]);
    expect(pinned).toMatchObject({ name: "Ben", at: { x: 200 + 180 - 7, z: 180 } });
  });

  test("the rim turns with the car", () => {
    const [behind] = pastTheRim([{ vehicle: { x: 900, z: 0 } }], { ...car, heading: -Math.PI / 2 }, { ...frame, anchor: frame.centre }, 7);
    expect(behind.at.x).toBeCloseTo(200);
    expect(behind.at.z).toBeCloseTo(180 + 173);
  });
});

describe("signs on the map", () => {
  test("sit beside their junction, and the next one is larger", () => {
    const [next, later] = lay([street("Pine Street", 60), street("Oak Street", 140)]);
    expect(next).toMatchObject({ text: "Pine St", isNext: true, left: 200 + look.signs.gap });
    expect(next.top + next.height / 2).toBe(200);
    expect(later).toMatchObject({ text: "Oak St", isNext: false });
    expect(later.fontPx).toBeLessThan(next.fontPx);
  });

  test("a street on the left gets its sign on the left", () => {
    const [left, right] = lay([street("Elm Street", 80, "left"), street("Ash Street", 80, "right")]);
    expect(left.left + left.width).toBe(200 - look.signs.gap);
    expect(right.left).toBe(200 + look.signs.gap);
    expect([left.isNext, right.isNext]).toEqual([true, true]);
  });

  test("a name near the edge slides inwards instead of being cut to a few letters", () => {
    const [edge] = layOutSigns([{ ...street("Hicks Street", 60, "left"), at: { x: -140, z: -60 } }], { player: car, frame, markers: [], canvasWidth: WIDTH, measure });
    expect(edge).toMatchObject({ text: "Hicks St", left: 0 });
  });

  test("a new name for the street you are on stands over the road, past the junction", () => {
    const [corner, renamed] = lay([street("Elm Street", 80, "right"), street("Columbus Avenue", 80, "ahead")]);
    expect(renamed.text).toBe("↑ Columbus Ave");
    expect(renamed.left + renamed.width / 2).toBeCloseTo(200, 5);
    expect(renamed.top + renamed.height).toBeLessThan(corner.top + corner.height / 2);
    const [alone] = lay([street("The Longest Street Name That Anybody Ever Put On A Sign", 60, "ahead")]);
    expect(alone.left).toBeGreaterThanOrEqual(0);
    expect(alone.left + alone.width).toBeLessThanOrEqual(WIDTH);
  });

  test("move aside for a checkpoint marker on the same corner", () => {
    const marker = { x: 215, z: 200, radius: 11, isTarget: true };
    const [right, left] = lay([street("Pine Street", 60, "right"), street("Elm Street", 60, "left")], [marker]);
    expect(right.left).toBeGreaterThan(marker.x + marker.radius);
    expect(left.left + left.width).toBe(200 - look.signs.gap);
    const [far] = lay([street("Pine Street", 60)], [{ ...marker, z: 60 }]);
    expect(far.left).toBe(200 + look.signs.gap);
  });

  test("never cover each other, run off the canvas or name streets off the map", () => {
    const crowded = lay([street("Near Street", 60), street("Hidden Street", 70), street("Far Street", 120), street("Gone Street", 400)]);
    expect(crowded.map(({ text }) => text)).toEqual(["Near St", "Far St"]);
    const [long] = lay([street("The Longest Street Name That Anybody Ever Put On A Sign", 60)]);
    expect(long.text.endsWith("…")).toBe(true);
    expect(long.left + long.width).toBeLessThanOrEqual(WIDTH);
  });
});

test("street names are shortened the way signs do it", () => {
  expect(shortenStreet("Hyde Street")).toBe("Hyde St");
  expect(shortenStreet("East 76th Street")).toBe("E 76th St");
  expect(shortenStreet("Park Avenue South")).toBe("Park Ave S");
  expect(shortenStreet("North Point Street")).toBe("North Point St");
  expect(shortenStreet("Avenue de la Costa")).toBe("Avenue de la Costa");
  expect(shortenStreet("Broadway")).toBe("Broadway");
});

test("the map shows more road at speed, and changes smoothly", () => {
  let shown: number = look.range.nearM;
  expect(easeRange(shown, 0, 1)).toBe(shown);
  const first = easeRange(shown, look.range.farSpeed, 1 / 60);
  expect(first - shown).toBeLessThan(10);
  for (let i = 0; i < 600; i++) shown = easeRange(shown, look.range.farSpeed * 2, 1 / 60);
  expect(shown).toBeCloseTo(look.range.farM, 0);
});

describe("the street guide", () => {
  const city = flatCity(crossroads().elements as OsmWay[], []);

  test("follows the way the car points in a junction", () => {
    const spots = city.roads.hitsNear({ x: 0.5, z: 0.5 }, 5);
    expect(placeFacing(spots, 0)?.edge.name).toBe("North Street");
    expect(placeFacing(spots, Math.PI / 2)?.edge.name).toBe("West Street");
  });

  test("names the street and what crosses it, and remembers both off the road", () => {
    const guide = new StreetGuide(city, new Set());
    const y = city.ground.heightAt(0, 200, Infinity);
    guide.update({ x: 0, y, z: 200, heading: 0 });
    expect(guide.street).toBe("North Street");
    expect(guide.ahead.map(({ name, side }) => [name, side])).toEqual([["West Street", "both"]]);
    guide.update({ x: 90, y, z: 150, heading: 0 });
    expect(guide.street).toBe("North Street");
    expect(guide.ahead).toHaveLength(1);
  });
});

describe("the destination on the map", () => {
  test("sits on its street when near and at the rim, in its direction, when far", () => {
    expect(targetMarker({ x: 40, z: -60 }, car, frame)).toMatchObject({ x: 240, z: 200, isTarget: true });
    const far = targetMarker({ x: 5000, z: 0 }, car, frame);
    expect(Math.hypot(far.x - frame.centre.x, far.z - frame.centre.z)).toBeCloseTo(frame.radius - far.radius - 3, 5);
    expect(far.x).toBeGreaterThan(300);
  });
});
