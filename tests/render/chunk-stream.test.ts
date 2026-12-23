import { beforeEach, describe, expect, test } from "bun:test";
import raceLook from "../../config/race-look.json";
import worldLook from "../../config/world-look.json";
import { ChunkLayout } from "../../src/render/world/chunk-layout";
import { ChunkStream } from "../../src/render/world/chunk-stream";

const REACH = { loadM: 600, keepM: 900 };
const STEP_MS = 3;
const NEAR_M = 200;
const layout = new ChunkLayout(5000);
const centre = { x: 0, z: 0 };

let clock: number;
let built: number[];
let dropped: number[];
let planted: number[];
let stream: ChunkStream;

beforeEach(() => {
  clock = 0;
  built = [];
  dropped = [];
  planted = [];
  const open = (key: number) => {
    const work = () => {
      clock += STEP_MS;
      built.push(key);
    };
    const layers = [
      { reachM: Infinity, steps: [work, work] },
      { reachM: NEAR_M, steps: [() => void planted.push(key)] },
    ];
    return { layers, dispose: () => dropped.push(key) };
  };
  stream = new ChunkStream(layout, REACH, open, () => clock);
});

describe("ChunkLayout", () => {
  test("lists the chunks in reach, nearest first", () => {
    const point = { x: 1234, z: -871 };
    const keys = layout.keysWithin(point, 600);
    expect(keys[0]).toBe(layout.keyAt(point));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain(layout.keyAt({ x: 1234 + 599, z: -871 }));
    expect(keys).not.toContain(layout.keyAt({ x: 1234 + 960, z: -871 }));
  });

  test("cuts the square into chunks without gaps or overlaps", () => {
    const { borders } = layout;
    expect([borders[0], borders.at(-1)]).toEqual([-5000, 5000]);
    const boxes = layout.keysWithin(centre, Infinity).map((key) => layout.boxOf(key));
    expect(boxes).toHaveLength((borders.length - 1) ** 2);
    const area = boxes.reduce((sum, { minX, maxX, minZ, maxZ }) => sum + (maxX - minX) * (maxZ - minZ), 0);
    expect(area).toBeCloseTo(10000 ** 2, 0);
  });

  test("stays inside the square at its corner", () => {
    const keys = layout.keysWithin({ x: -5000, z: -5000 }, 400);
    expect(keys).toContain(0);
    expect(Math.min(...keys)).toBe(0);
  });
});

describe("ChunkStream", () => {
  test("has everything in reach ready after filling", () => {
    stream.fill(centre);
    const wanted = layout.keysWithin(centre, REACH.loadM);
    expect(built).toEqual(wanted.flatMap((key) => [key, key]));
  });

  test("builds a layer only in the chunks within its reach, and once", () => {
    stream.fill(centre);
    expect(planted).toEqual(layout.keysWithin(centre, NEAR_M));
    const ahead = { x: 400, z: 0 };
    stream.fill(ahead);
    stream.fill(ahead);
    expect(planted).toEqual(expect.arrayContaining(layout.keysWithin(ahead, NEAR_M)));
    expect(new Set(planted).size).toBe(planted.length);
  });

  test("stops when the frame's time is used up and continues next frame", () => {
    stream.advance(centre, 4);
    expect(built).toHaveLength(2);
    stream.advance(centre, 4);
    expect(built).toHaveLength(4);
  });

  test("turns to the nearest chunk when the car outruns the loading", () => {
    stream.advance(centre, 1);
    const ahead = { x: 700, z: 0 };
    stream.advance(ahead, 1);
    expect(built.at(-1)).toBe(layout.keyAt(ahead));
  });

  test("keeps chunks near the border and builds nothing twice", () => {
    stream.fill(centre);
    const before = built.length;
    stream.fill({ x: 160, z: 0 });
    expect(dropped).toHaveLength(0);
    stream.fill(centre);
    const rebuilt = built.slice(before).filter((key) => built.slice(0, before).includes(key));
    expect(rebuilt).toHaveLength(0);
  });

  test("frees what is far behind, finished or not", () => {
    stream.advance(centre, 4);
    const opened = stream.openKeys;
    stream.fill({ x: 4000, z: 4000 });
    expect(dropped.sort()).toEqual(opened.sort());
    stream.dispose();
    expect(stream.openKeys).toHaveLength(0);
  });

  test("the city reaches as far as the haze lets you see", () => {
    expect(worldLook.stream.loadM).toBeGreaterThanOrEqual(raceLook.haze.closedAt);
    expect(worldLook.stream.keepM).toBeGreaterThan(worldLook.stream.loadM);
  });
});
