import { expect, test } from "bun:test";
import text from "../../config/text/map.json";
import { compassName, describeStart } from "../../src/ui/map/start-line";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads } from "../flat-world";

test("a heading is named after the nearest compass point, in any turn", () => {
  const degrees = [0, 20, 30, 90, 180, 270, 350, -90, 450];
  expect(degrees.map((angle) => compassName((angle * Math.PI) / 180))).toEqual(["north", "north", "northeast", "east", "south", "west", "north", "west", "east"]);
});

test("the start is described by its street and direction", () => {
  const network = buildRoadNetwork(crossroads(), AREA);
  const edgeId = network.edges.find(({ name }) => name === "West Street")!.id;
  expect(describeStart(text.build.carLabel, { x: 0, z: 0, edgeId, heading: 1, facing: Math.PI / 2 }, network)).toBe("Your car on West St, heading east. Press Enter to turn it around.");
});
