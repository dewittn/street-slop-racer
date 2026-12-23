import type { City } from "../src/world/city";
import type { OsmWay, Tags } from "../src/world/osm";
import { flatCity, way } from "./flat-world";

const BLOCK_M = 100;
const SIZE = 5;
const reach = (SIZE - 1) / 2;
const nodeAt = (column: number, row: number) => 1000 + row * SIZE + column;
const steps = Array.from({ length: SIZE }, (_, i) => i);

export type StreetTags = (name: string) => Tags | undefined;

export function cityOfBlocks(tagsOf: StreetTags = () => undefined, extra: OsmWay[] = []): City {
  const across = steps.map((row) => street(`Row ${row}`, row, tagsOf, steps.map((column) => ({ column, row }))));
  const down = steps.map((column) => street(`Column ${column}`, SIZE + column, tagsOf, steps.map((row) => ({ column, row }))));
  return flatCity([...across, ...down, ...extra], []);
}

function street(name: string, id: number, tagsOf: StreetTags, corners: { column: number; row: number }[]): OsmWay {
  const points = corners.map(({ column, row }) => ({ x: (column - reach) * BLOCK_M, z: (row - reach) * BLOCK_M, node: nodeAt(column, row) }));
  return way(id + 1, { highway: "residential", name, ...tagsOf(name) }, points);
}
