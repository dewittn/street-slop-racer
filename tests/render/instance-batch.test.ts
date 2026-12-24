import { describe, expect, test } from "bun:test";
import { BoxGeometry, Color, Matrix4, MeshBasicMaterial, Vector3, type InstancedMesh } from "three";
import { moodFor } from "../../src/render/mood";
import { BeamPools } from "../../src/render/race/cars/beam-pools";
import { CarBatch } from "../../src/render/race/cars/car-batch";
import { ContactShadows } from "../../src/render/race/cars/contact-shadows";
import { BoostFlames } from "../../src/render/race/effects/boost-flames";

type Batch = { mesh: InstancedMesh; begin(): void; add(at: Matrix4): void; commit(): void };

const CAPACITY = 3;
const material = new MeshBasicMaterial();
const lamps = { head: new Vector3(0, 0, -2), tail: new Vector3(0, 0, 2) };
const { lights } = moodFor("night");
if (!lights) throw new Error("Night has no lights.");

function carBatch(): Batch {
  const batch = new CarBatch(new BoxGeometry(), { surface: material, shadow: material }, CAPACITY);
  return { mesh: batch.mesh, begin: () => batch.begin(), add: (at) => batch.add(at, new Color("red"), 1), commit: () => batch.commit() };
}

function shadows(): Batch {
  const batch = new ContactShadows(CAPACITY);
  return { mesh: batch.mesh, begin: () => batch.begin(), add: (at) => batch.addFar(at), commit: () => batch.commit() };
}

function pools(): Batch {
  const batch = new BeamPools(CAPACITY, lights!.cars);
  return { mesh: batch.mesh, begin: () => batch.begin(), add: (at) => batch.add(at, lamps, 1, 1), commit: () => batch.commit() };
}

function flames(): Batch {
  const batch = new BoostFlames(CAPACITY);
  return { mesh: batch.mesh, begin: () => batch.begin(0), add: (at) => batch.add(at, [0, 0, 0], 1), commit: () => batch.commit() };
}

const placeOf = ({ mesh }: Batch, index: number) => mesh.instanceMatrix.array[index * 16 + 12];

describe.each([["cars", carBatch], ["contact shadows", shadows], ["pools of light", pools], ["boost flames", flames]] as const)("a batch of %s", (_name, create) => {
  test("shows what was added in this frame, and sends it to the graphics chip", () => {
    const batch = create();
    const { version } = batch.mesh.instanceMatrix;
    batch.begin();
    batch.add(new Matrix4().makeTranslation(5, 0, 0));
    batch.add(new Matrix4().makeTranslation(7, 0, 0));
    batch.commit();
    expect(batch.mesh.count).toBe(2);
    expect([placeOf(batch, 0), placeOf(batch, 1)]).toEqual([5, 7]);
    expect(batch.mesh.instanceMatrix.version).toBeGreaterThan(version);
    batch.begin();
    batch.commit();
    expect(batch.mesh.count).toBe(0);
  });

  test("is never culled, because its copies are all over the city", () => {
    expect(create().mesh.frustumCulled).toBe(false);
  });

  test("leaves out the rest when it's full", () => {
    const batch = create();
    batch.begin();
    for (let i = 0; i <= CAPACITY; i++) batch.add(new Matrix4());
    expect(batch.mesh.count).toBe(CAPACITY);
  });
});
