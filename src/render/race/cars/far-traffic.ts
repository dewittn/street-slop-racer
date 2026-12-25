import * as THREE from "three";
import type { TrafficCar } from "../../../sim/types";
import { bodySpecFor } from "../car-shape/body-spec";
import { buildFarCar } from "../car-shape/far-car";
import { CarBatch, type CarMaterials } from "./car-batch";
import { carPaint, carSeed, type CarPose } from "./car-rig";

type Standing = Omit<TrafficCar, "speed" | "isBraking" | "isWrecked">;

const ONE = new THREE.Vector3(1, 1, 1);

export class FarTraffic {
  readonly group = new THREE.Group();
  readonly #batches = new Map<string, CarBatch>();
  readonly #matrix = new THREE.Matrix4();
  readonly #pose: CarPose = { body: this.#matrix, chassis: this.#matrix, brake: 0 };
  readonly #place = new THREE.Vector3();
  readonly #turn = new THREE.Quaternion();
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");

  constructor(kinds: readonly TrafficCar["kind"][], materials: CarMaterials, capacity: number) {
    for (const kind of kinds) {
      const batch = new CarBatch(buildFarCar(bodySpecFor(kind)), materials, capacity, `far-${kind}`);
      this.#batches.set(kind, batch);
      this.group.add(batch.mesh);
    }
  }

  begin(): void {
    for (const batch of this.#batches.values()) batch.begin();
  }

  add({ id, x, y, z, heading, pitch, roll, kind, paint }: Standing, brake = 0): CarPose {
    this.#turn.setFromEuler(this.#euler.set(pitch, -heading, -roll));
    this.#matrix.compose(this.#place.set(x, y, z), this.#turn, ONE);
    this.#pose.brake = brake;
    this.#batches.get(kind)?.add(this.#matrix, carPaint(paint), brake, carSeed(id));
    return this.#pose;
  }

  commit(): void {
    for (const batch of this.#batches.values()) batch.commit();
  }

  dispose(): void {
    for (const batch of this.#batches.values()) batch.dispose();
  }
}
