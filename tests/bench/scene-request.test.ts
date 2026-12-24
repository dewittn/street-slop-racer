import { expect, test } from "bun:test";
import bench from "../../config/bench.json";
import area from "../../fixtures/russian-hill/area.json";
import { requestScene, type Scene } from "../../src/bench/scene-request";
import { loadRussianHillNetwork } from "../russian-hill";

const network = await loadRussianHillNetwork();
const sceneNamed = (name: string) => bench.scenes.find((scene) => scene.name === name) as Scene;

test("every scene has a place to start on Russian Hill", () => {
  for (const scene of bench.scenes) expect(requestScene(scene, area, network).route.gates.length).toBeGreaterThan(0);
});

test("a race scene follows a marked route with its rivals", () => {
  const { route, setup } = requestScene(sceneNamed("wet-night"), area, network);
  expect(route.isOpen).toBe(false);
  expect(setup).toMatchObject({ rivals: 5, traffic: "heavy", timeOfDay: "night" });
});

test("a derby scene is a derby", () => {
  expect(requestScene(sceneNamed("derby-pile-up"), area, network).route.isDerby).toBe(true);
});

test("a scene without streets says which one it is", () => {
  const empty = { ...network, nodes: [], edges: [] };
  expect(() => requestScene(sceneNamed("derby-pile-up"), area, empty)).toThrow("derby-pile-up");
});
