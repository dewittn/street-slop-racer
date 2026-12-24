import { beforeAll, describe, expect, test } from "bun:test";
import { RoadHold } from "../../src/sim/road-hold";
import { RoadLocator } from "../../src/sim/road-locator";
import type { City } from "../../src/world/city";
import type { OsmWay } from "../../src/world/osm";
import { crossroads, flatCity, way } from "../flat-world";

const SOUTH = Math.PI;
const degrees = (angle: number) => (angle * Math.PI) / 180;
const at = (x: number, z: number, heading: number, speed = 20) => ({ x, y: 0, z, heading, vx: Math.sin(heading) * speed, vz: -Math.cos(heading) * speed });
let crossing: City;

function holdOn(city: City): RoadHold {
  return new RoadHold(new RoadLocator(city));
}

beforeAll(() => {
  crossing = flatCity(crossroads().elements as OsmWay[], []);
});

describe("the direction of the street under the car", () => {
  test("runs the way the car is already going", () => {
    const hold = holdOn(crossing);
    expect(hold.headingFor(at(0, 200, degrees(12)))).toBeCloseTo(0);
    expect(Math.abs(hold.headingFor(at(0, 200, SOUTH - 0.2))!)).toBeCloseTo(SOUTH);
  });

  test("is the street the car follows when two of them cross", () => {
    expect(holdOn(crossing).headingFor(at(0, 0, degrees(20)))).toBeCloseTo(0);
    expect(holdOn(crossing).headingFor(at(0, 0, degrees(75)))).toBeCloseTo(Math.PI / 2);
  });

  test("is unknown off the road", () => {
    expect(holdOn(crossing).headingFor(at(150, 150, 0))).toBeUndefined();
  });

  test("looks further into a bend the faster the car goes", () => {
    const bend = Array.from({ length: 21 }, (_, i) => ({ x: 200 - 200 * Math.cos(i * 0.06), z: 100 - 200 * Math.sin(i * 0.06), node: 10 + i }));
    const city = flatCity([way(1, { highway: "primary", name: "Bend" }, [{ x: 0, z: 400, node: 1 }, ...bend])], []);
    const [slow, fast] = [5, 60].map((speed) => holdOn(city).headingFor(at(0, 98, 0, speed))!);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow + 0.03);
  });
});
