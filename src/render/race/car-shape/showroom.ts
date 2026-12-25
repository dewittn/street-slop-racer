import { BufferGeometry } from "three";
import bodies from "../../../../config/car-bodies.json";
import { cars } from "../../../sim/cars";
import type { TrafficKind } from "../../../sim/types";
import { bodySpecFor } from "./body-spec";
import { buildCarModel, type CarModel } from "./car-geometry";

export type Detail = keyof typeof bodies.sliceM;

export const TRAFFIC_KINDS: readonly TrafficKind[] = ["sedan", "suv", "van", "taxi"];

const models = new Map<string, CarModel>();
const everyModel: readonly { bodyId: string; detail: Detail }[] = [
  ...TRAFFIC_KINDS.map((bodyId) => ({ bodyId, detail: "traffic" as const })),
  ...cars.map(({ id }) => ({ bodyId: id, detail: "racer" as const })),
];

export function carModelOf(bodyId: string, detail: Detail): CarModel {
  const { body, parts } = keptModelOf(bodyId, detail);
  return { body: twinOf(body), parts: new Map([...parts].map(([name, part]) => [name, { ...part, geometry: twinOf(part.geometry) }])) };
}

export function stockShowroom(): boolean {
  const missing = everyModel.find(({ bodyId, detail }) => !models.has(keyOf(bodyId, detail)));
  if (missing) keptModelOf(missing.bodyId, missing.detail);
  return !missing;
}

function keptModelOf(bodyId: string, detail: Detail): CarModel {
  const key = keyOf(bodyId, detail);
  const model = models.get(key) ?? buildCarModel(bodySpecFor(bodyId), bodies.sliceM[detail]);
  models.set(key, model);
  return model;
}

function keyOf(bodyId: string, detail: Detail): string {
  return `${bodyId} ${detail}`;
}

function twinOf(geometry: BufferGeometry): BufferGeometry {
  const twin = new BufferGeometry();
  twin.setIndex(geometry.index);
  for (const [name, attribute] of Object.entries(geometry.attributes)) twin.setAttribute(name, attribute);
  twin.boundingBox = geometry.boundingBox?.clone() ?? null;
  twin.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  return twin;
}
