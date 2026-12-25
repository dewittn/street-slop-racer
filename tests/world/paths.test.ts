import { describe, expect, test } from "bun:test";
import { DrawnLand } from "../../src/render/world/drawn-land";
import { MeshBuilder } from "../../src/render/world/mesh-builder";
import { PathMesher, spansOf } from "../../src/render/world/path-mesher";
import type { Tags } from "../../src/world/osm";
import { pathKind, readPaths } from "../../src/world/paths";
import { RoadIndex } from "../../src/world/road-index";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, flatCity, square, way } from "../flat-world";

const street = way(1, { highway: "residential", name: "Elm Street" }, [{ x: -480, z: 0, node: 1 }, { x: 480, z: 0, node: 2 }]);
const roads = new RoadIndex(buildRoadNetwork({ elements: [street] }, AREA));
const pathAt = (z: number, tags: Tags, to = { x: 100, z }) => way(9, tags, [{ x: 0, z, node: 3 }, { ...to, node: 4 }]);
const read = (...elements: ReturnType<typeof way>[]) => readPaths(elements, AREA, roads);

describe("paths beside the streets", () => {
  test("have the width and surface that the map gives, or the usual ones", () => {
    const [plain, wide] = read(pathAt(60, { highway: "footway" }), pathAt(80, { highway: "path", width: "3.5", surface: "asphalt" }));
    expect(plain).toMatchObject({ kind: "footway", widthM: 2.2, surface: "slabs" });
    expect(wide).toMatchObject({ kind: "path", widthM: 3.5, surface: "asphalt" });
  });

  test("leave out what the street already shows and what nobody can see", () => {
    expect(pathKind({ highway: "footway", footway: "sidewalk" })).toBeUndefined();
    expect(pathKind({ highway: "footway", tunnel: "yes" })).toBeUndefined();
    expect(pathKind({ highway: "footway", bridge: "yes" })).toBeUndefined();
    expect(pathKind({ highway: "residential" })).toBeUndefined();
    expect(pathKind({ highway: "service", service: "driveway" })).toBe("driveway");
    expect(read(pathAt(6, { highway: "footway" }))).toEqual([]);
    expect(read(pathAt(6, { highway: "footway" }, { x: 0, z: 90 }))).toHaveLength(1);
  });

  test("end at the edge of the area", () => {
    const [path] = read(pathAt(60, { highway: "path" }, { x: 900, z: 60 }));
    expect(path.line.at(path.line.length).x).toBeCloseTo(AREA.size / 2, 3);
  });
});

test("no bush grows on a path", () => {
  const path = pathAt(60, { highway: "track", width: "12" }, { x: 400, z: 60 });
  const park = square(20, { leisure: "park" }, { x: 0, z: 20 }, 400);
  const bushesOn = (streets: ReturnType<typeof way>[]) => {
    const { props } = flatCity(streets, [park]);
    return props.bushCells({ minX: 0, maxX: 400, minZ: 50, maxZ: 70 }).flatMap((cell) => cell()).filter(({ x, z }) => x > 0 && x < 400 && Math.abs(z - 60) < 6);
  };
  expect(bushesOn([street]).length).toBeGreaterThan(0);
  expect(bushesOn([street, path])).toEqual([]);
});

test("paths lie on the ground that is drawn, and car parks have marked bays", () => {
  const elements = [street, pathAt(60, { highway: "footway" }), pathAt(120, { highway: "service", service: "parking_aisle" })];
  const city = flatCity(elements, [], (x, z) => 6 * Math.sin(x / 40) + z / 12);
  const land = new DrawnLand(city.ground.terrain);
  const mesher = new PathMesher(city);
  expect(city.paths).toHaveLength(2);
  for (const path of city.paths) {
    const [ground, paint] = [new MeshBuilder(), new MeshBuilder()];
    for (const span of spansOf(path)) {
      mesher.lay(span, ground);
      mesher.markStalls(span, paint);
    }
    expect(paint.isEmpty).toBe(path.kind === "footway");
    const spots = ground.toGeometry().getAttribute("position");
    for (let i = 0; i < spots.count; i++) expect(spots.getY(i) - land.at({ x: spots.getX(i), z: spots.getZ(i) })).toBeCloseTo(0.035, 3);
  }
});
