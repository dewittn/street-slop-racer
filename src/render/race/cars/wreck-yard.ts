import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { createRandom } from "../../../geo/random";
import type { Point } from "../../../geo/projection";
import type { CrashEvent, DamageEvent, TrafficHitEvent, VehicleState } from "../../../sim/types";
import type { City } from "../../../world/city";
import type { CarPart } from "../car-shape/car-geometry";
import type { PanelName } from "../car-shape/panels";
import { CarBatch, type CarMaterials } from "./car-batch";
import { lossesFor, type Blow } from "./car-damage";
import type { CarRig } from "./car-rig";
import { LooseParts, type Origin } from "./loose-parts";
import { wheelPlace } from "./wheels";

type Shelf = Map<PanelName, CarPart & { batch: CarBatch }>;

const SEED = 4021;
const CLEAR_PUSH = 1;
const { looseParts: tuning } = look;

export class WreckYard {
  readonly group = new THREE.Group();
  readonly loose: LooseParts;
  readonly #random = createRandom(SEED);
  readonly #shelves = new Map<string, Shelf>();
  readonly #wheels: ReadonlyMap<string, CarBatch>;
  readonly #at = new THREE.Vector3();
  readonly #velocity = new THREE.Vector3();
  readonly #outwards = new THREE.Vector3();

  constructor({ ground, walls }: Pick<City, "ground" | "walls">, wheels: ReadonlyMap<string, CarBatch>) {
    this.loose = new LooseParts(ground, walls, this.#random);
    this.#wheels = wheels;
  }

  stock(bodyId: string, parts: ReadonlyMap<PanelName, CarPart>, materials: CarMaterials): void {
    const shelf: Shelf = new Map();
    for (const [name, part] of parts) {
      const batch = new CarBatch(part.geometry, materials, tuning.perKind, `loose-${name}-${bodyId}`);
      shelf.set(name, { ...part, batch });
      this.group.add(batch.mesh);
    }
    this.#shelves.set(bodyId, shelf);
  }

  hurtRacer(event: CrashEvent | DamageEvent, vehicle: VehicleState, bodyId: string, rig: CarRig): void {
    const { velocity, at, severity } = event;
    const wear = event.type === "damage" ? event.total : undefined;
    const thrown = { x: velocity.x * tuning.carried + vehicle.vx * (1 - tuning.carried), z: velocity.z * tuning.carried + vehicle.vz * (1 - tuning.carried) };
    const impulse = { x: vehicle.vx - velocity.x, z: vehicle.vz - velocity.z };
    this.#strike(rig, bodyId, { ...blowOn(rig, at, impulse, severity), isWreck: wear === undefined, wear }, thrown);
  }

  hitTraffic({ at, velocity, severity }: TrafficHitEvent, bodyId: string, rig: CarRig): void {
    this.#strike(rig, bodyId, { ...blowOn(rig, at, { x: 0, z: 0 }, severity), isWreck: false }, velocity);
  }

  begin(): void {
    for (const shelf of this.#shelves.values()) for (const { batch } of shelf.values()) batch.begin();
  }

  draw(eye: THREE.Vector3, dt: number): void {
    this.loose.update(dt);
    this.loose.draw(eye);
    for (const shelf of this.#shelves.values()) for (const { batch } of shelf.values()) batch.commit();
  }

  dispose(): void {
    for (const shelf of this.#shelves.values()) for (const { batch } of shelf.values()) batch.dispose();
  }

  #strike(rig: CarRig, bodyId: string, blow: Blow, thrown: Point): void {
    const shelf = this.#shelves.get(bodyId);
    if (!shelf) return;
    const { damage, spec, paint, seed } = rig;
    const losses = lossesFor(blow, damage, shelf, spec.wheel, this.#random);
    damage.dentBy(blow, rig.outline);
    const origin: Origin = { damage, paint, seed, pose: rig.body.clone() };
    for (const name of losses.panels) {
      const part = shelf.get(name);
      if (!part) continue;
      this.#launch(rig, part.center, thrown);
      this.loose.throwPanel({ batch: part.batch, origin, at: this.#at, velocity: this.#velocity }, part);
    }
    for (const index of losses.wheels) this.#throwWheel(rig, index, origin, thrown);
    damage.lose(losses);
  }

  #throwWheel(rig: CarRig, index: number, origin: Origin, thrown: Point): void {
    const { radius, width, style } = rig.spec.wheel;
    const batch = this.#wheels.get(style);
    if (!batch) return;
    const { x, z } = wheelPlace(rig.spec.wheel, index);
    this.#launch(rig, { x, y: radius, z }, thrown);
    this.loose.throwWheel({ batch, origin, at: this.#at, velocity: this.#velocity }, radius, width);
  }

  #launch(rig: CarRig, local: { x: number; y: number; z: number }, { x, z }: Point): void {
    const { outwards, rise, scatter } = tuning;
    this.#at.set(local.x, local.y, local.z).applyMatrix4(rig.body);
    this.#outwards.set(local.x, 0, local.z).transformDirection(rig.body);
    const push = outwards * (0.6 + this.#random() * 0.8);
    this.#velocity.set(
      x + this.#outwards.x * push + this.#spread(scatter),
      rise[0] + (rise[1] - rise[0]) * this.#random(),
      z + this.#outwards.z * push + this.#spread(scatter),
    );
  }

  #spread(amount: number): number {
    return (this.#random() * 2 - 1) * amount;
  }
}

function blowOn(rig: CarRig, at: Point, impulse: Point, severity: number): Omit<Blow, "isWreck"> {
  const local = rig.toBody(at);
  const isClear = Math.hypot(impulse.x, impulse.z) > CLEAR_PUSH;
  const push = isClear ? rig.turnToBody(impulse) : { x: -local.x, z: -local.z };
  const size = Math.hypot(push.x, push.z) || 1;
  return { at: local, push: { x: push.x / size, z: push.z / size }, severity };
}
