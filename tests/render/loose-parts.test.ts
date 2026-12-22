import { beforeEach, describe, expect, test } from "bun:test";
import * as THREE from "three";
import look from "../../config/race-look.json";
import { createRandom } from "../../src/geo/random";
import { CarBatch } from "../../src/render/race/cars/car-batch";
import { CarDamage } from "../../src/render/race/cars/car-damage";
import { LooseParts } from "../../src/render/race/cars/loose-parts";
import type { Obstacles } from "../../src/render/race/cars/wall-bounce";
import type { Wall } from "../../src/world/city";

const FRAME = 1 / 60;
const RADIUS = 0.34;
const FAR_EYE = new THREE.Vector3(0, 30, 40);
const floor = { heightAt: () => 0 };
const wall: Wall = { a: { x: -50, z: -4 }, b: { x: 50, z: -4 }, minY: -5, maxY: 9, kind: "building" };
const openRoad: Obstacles = { forEachNear: () => undefined };
const walled: Obstacles = { forEachNear: (_x, _z, _radius, visit) => visit(wall) };

const material = new THREE.MeshBasicMaterial();
const place = new THREE.Vector3();
const batch = new CarBatch(new THREE.BoxGeometry(), { surface: material, shadow: material }, 16);
const bonnet = { geometry: new THREE.BufferGeometry(), center: new THREE.Vector3(0, 0.8, -1.4), half: new THREE.Vector3(0.7, 0.05, 0.5) };
let origin = { damage: new CarDamage(), paint: new THREE.Color("red"), seed: 0.4, pose: new THREE.Matrix4() };

beforeEach(() => {
  origin = { ...origin, damage: new CarDamage() };
  origin.damage.lose({ panels: ["bonnet"], wheels: [0] });
});

function run(parts: LooseParts, seconds: number, eachFrame: () => void = () => undefined): void {
  for (let time = 0; time < seconds; time += FRAME) {
    parts.update(FRAME);
    batch.begin();
    parts.draw(FAR_EYE);
    eachFrame();
  }
}

function placeOf(index: number): THREE.Vector3 {
  return place.fromArray(batch.mesh.instanceMatrix.array, index * 16 + 12);
}

function throwBonnet(parts: LooseParts, velocity: THREE.Vector3, at = new THREE.Vector3(0, 0.8, 0)): void {
  parts.throwPanel({ batch, origin, at, velocity }, { ...bonnet, center: new THREE.Vector3() });
}

describe("loose parts", () => {
  test("a panel flies, lands flat and stays on the road", () => {
    const parts = new LooseParts(floor, openRoad, createRandom(2));
    throwBonnet(parts, new THREE.Vector3(3, 5, -14));
    let highest = 0;
    run(parts, 5, () => (highest = Math.max(highest, placeOf(0).y)));
    const rest = placeOf(0).clone();
    expect(highest).toBeGreaterThan(1.2);
    expect(rest.y).toBeLessThan(0.15);
    expect(rest.z).toBeLessThan(-8);
    run(parts, 1);
    expect(placeOf(0).distanceTo(rest)).toBeLessThan(0.02);
  });

  test("a wheel keeps rolling after a panel would have stopped, then falls over", () => {
    const parts = new LooseParts(floor, openRoad, createRandom(2));
    parts.throwWheel({ batch, origin, at: new THREE.Vector3(1, RADIUS, 0), velocity: new THREE.Vector3(0, 1, -12) }, RADIUS, 0.24);
    run(parts, 2);
    expect(placeOf(0).z).toBeLessThan(-18);
    expect(placeOf(0).y).toBeGreaterThan(RADIUS * 0.8);
    run(parts, 14);
    expect(placeOf(0).y).toBeLessThan(0.16);
  });

  test("nothing passes through a wall, not even a part torn off inside it", () => {
    const parts = new LooseParts(floor, walled, createRandom(7));
    throwBonnet(parts, new THREE.Vector3(4, 3, -30));
    throwBonnet(parts, new THREE.Vector3(0, 3, -10), new THREE.Vector3(0, 0.8, -5));
    run(parts, 3, () => {
      for (let i = 0; i < batch.mesh.count; i++) expect(placeOf(i).z).toBeGreaterThan(-4);
    });
    expect(batch.mesh.count).toBe(2);
  });

  test("they vanish as soon as their car is whole again", () => {
    const parts = new LooseParts(floor, openRoad, createRandom(2));
    throwBonnet(parts, new THREE.Vector3(3, 5, -14));
    run(parts, 1);
    expect(parts.count).toBe(1);
    origin.damage.repair();
    run(parts, look.looseParts.leaveSeconds + 2 * FRAME);
    expect(parts.count).toBe(0);
    expect(batch.mesh.count).toBe(0);
  });

  test("a sliding panel reports where it scrapes", () => {
    const parts = new LooseParts(floor, openRoad, createRandom(2));
    throwBonnet(parts, new THREE.Vector3(0, -2, -25), new THREE.Vector3(0, 0.2, 0));
    let scrapes = 0;
    run(parts, 1, () => (scrapes += parts.scrapeCount));
    expect(scrapes).toBeGreaterThan(3);
  });

  test("more parts than the pool holds replace the oldest", () => {
    const parts = new LooseParts(floor, openRoad, createRandom(2));
    for (let i = 0; i < look.looseParts.capacity + 5; i++) throwBonnet(parts, new THREE.Vector3(0, 1, 0));
    expect(parts.count).toBe(look.looseParts.capacity);
  });
});
