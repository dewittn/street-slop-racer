import { expect, test } from "bun:test";
import { ChunkLayout } from "../../src/render/world/chunk-layout";
import { look } from "../../src/render/world/look";
import { isBrickLane } from "../../src/render/world/street-mesh";
import { StreetPlan } from "../../src/render/world/street-plan";
import { loadRussianHill } from "../russian-hill";

const city = await loadRussianHill();
const layout = new ChunkLayout(city.ground.terrain.shape.half);
const plan = new StreetPlan(city, layout);
const keys = layout.keysWithin({ x: 0, z: 0 }, Infinity);

test("every metre of street belongs to exactly one chunk", () => {
  const spans = keys.flatMap((key) => plan.spansAt(key));
  for (const { id, line } of city.network.edges) {
    const own = spans.filter(({ frame }) => frame.edge.id === id).sort((a, b) => a.from - b.from);
    expect(own[0].from).toBe(0);
    expect(own.at(-1)?.to).toBe(line.length);
    own.slice(1).forEach((span, i) => expect(span.from).toBe(own[i].to));
  }
});

test("no piece of street reaches far out of its chunk", () => {
  for (const key of keys) {
    const { minX, maxX, minZ, maxZ } = layout.boxOf(key);
    for (const { frame, from, to } of plan.spansAt(key)) {
      for (const { x, z } of [frame.edge.line.at(from), frame.edge.line.at(to)]) {
        const reach = Math.max(minX - x, x - maxX, minZ - z, z - maxZ);
        expect(reach).toBeLessThan(look.streets.spanM);
      }
    }
  }
});

test("every junction belongs to exactly one chunk", () => {
  const junctions = keys.flatMap((key) => plan.junctionsAt(key)).map(({ id }) => id);
  expect(new Set(junctions).size).toBe(junctions.length);
  expect(junctions).toHaveLength(city.network.nodes.filter(({ edges }) => edges.length > 1).length);
});

test("only the crooked block of Lombard Street is paved with brick", () => {
  const names = city.network.edges.filter(isBrickLane).map(({ name }) => name);
  expect(new Set(names)).toEqual(new Set(["Lombard Street"]));
});
