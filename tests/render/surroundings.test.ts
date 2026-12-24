import { expect, test } from "bun:test";
import { Group, Scene, WebGLCoordinateSystem, type WebGLRenderer } from "three";
import { Surroundings } from "../../src/render/race/stage/surroundings";

test("reflections leave out the parts of the race, and put each back as it was", () => {
  const [cars, ghost, city] = [new Group(), new Group(), new Group()];
  ghost.visible = false;
  const scene = new Scene().add(cars, ghost, city);
  const seen: boolean[][] = [];
  const renderer = {
    coordinateSystem: WebGLCoordinateSystem,
    shadowMap: { autoUpdate: true },
    setRenderTarget: () => undefined,
    render: () => seen.push([cars.visible, ghost.visible, city.visible]),
  };
  new Surroundings(renderer as unknown as WebGLRenderer, scene, [cars, ghost]).look(0, 0, 0);
  expect(seen).toEqual([[false, false, true]]);
  expect([cars.visible, ghost.visible, city.visible]).toEqual([true, false, true]);
});
