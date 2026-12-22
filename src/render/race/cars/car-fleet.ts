import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { RaceView, Racer, TrafficCar } from "../../../sim/types";
import type { Ground } from "../../../world/ground";
import bodies from "../../../../config/car-bodies.json";
import { bodySpecFor, type WheelStyle } from "../car-shape/body-spec";
import { buildCarGeometry } from "../car-shape/car-geometry";
import { buildWheelGeometry } from "../car-shape/wheel-geometry";
import { CarBatch } from "./car-batch";
import { createCarMaterial } from "./car-material";
import { CarRig, type CarSample } from "./car-rig";
import { clamp } from "../easing";
import { ContactShadows } from "./contact-shadows";
import { createPlateGlyphs } from "./plate-glyphs";

const WHEELS_PER_CAR = 4;
const HAZARD_RATE = 5;
const SMALLEST_SHARE = 0.02;
const SHADOW_LIFT_M = 0.04;
const SHADOW_FADE_HEIGHT_M = 2.5;
const { shadowHalfWidth, shadowHalfLength } = look.cars;
const TRAFFIC_KINDS: readonly TrafficCar["kind"][] = ["sedan", "suv", "van", "taxi"];

export class CarFleet {
  readonly group = new THREE.Group();
  readonly #ground: Ground;
  readonly #glyphs = createPlateGlyphs();
  readonly #surroundings: THREE.IUniform<THREE.Texture | null> = { value: null };
  readonly #material = createCarMaterial(this.#glyphs, this.#surroundings);
  readonly #bodies = new Map<string, CarBatch>();
  readonly #wheels = new Map<WheelStyle, CarBatch>();
  readonly #shadows: ContactShadows;
  readonly #racerRigs = new Map<number, CarRig>();
  readonly #trafficRigs = new Map<number, CarRig>();
  readonly #capacity: number;
  readonly #sample: CarSample = {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isGrounded: true, isBraking: false, size: 1,
  };
  readonly #matrix = new THREE.Matrix4();
  readonly #turn = new THREE.Quaternion();
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #place = new THREE.Vector3();
  readonly #scale = new THREE.Vector3();

  constructor(race: RaceView, ground: Ground) {
    this.#ground = ground;
    this.#capacity = race.racers.length + look.cars.maxTraffic;
    this.#shadows = new ContactShadows(this.#capacity);
    this.group.add(this.#shadows.mesh);
    for (const racer of race.racers) this.rigFor(racer);
    for (const kind of TRAFFIC_KINDS) this.#prepareBody(kind, bodies.sliceM.traffic);
  }

  reflect(surroundings: THREE.Texture): void {
    this.#surroundings.value = surroundings;
  }

  rigFor({ id, carId, paint }: Racer): CarRig {
    const known = this.#racerRigs.get(id);
    if (known) return known;
    this.#prepareBody(carId, bodies.sliceM.racer);
    const rig = new CarRig(bodySpecFor(carId), paint, id);
    this.#racerRigs.set(id, rig);
    return rig;
  }

  update(race: RaceView, dt: number): void {
    for (const batch of this.#bodies.values()) batch.begin();
    for (const batch of this.#wheels.values()) batch.begin();
    this.#shadows.begin();
    for (const racer of race.racers) this.#drawRacer(racer, dt);
    const trafficCount = Math.min(race.traffic.length, look.cars.maxTraffic);
    for (let i = 0; i < trafficCount; i++) this.#drawTraffic(race.traffic[i], race.worldTime, dt);
    if (this.#trafficRigs.size > trafficCount) this.#forgetAbsent(race.traffic);
    for (const batch of this.#bodies.values()) batch.commit();
    for (const batch of this.#wheels.values()) batch.commit();
    this.#shadows.commit();
  }

  dispose(): void {
    for (const batch of this.#bodies.values()) batch.dispose();
    for (const batch of this.#wheels.values()) batch.dispose();
    this.#shadows.dispose();
    this.#material.dispose();
    this.#glyphs.dispose();
  }

  #trafficRigFor({ id, kind, paint }: TrafficCar): CarRig {
    const known = this.#trafficRigs.get(id);
    if (known) return known;
    const rig = new CarRig(bodySpecFor(kind), paint, id);
    this.#trafficRigs.set(id, rig);
    return rig;
  }

  #forgetAbsent(traffic: readonly TrafficCar[]): void {
    const present = new Set(traffic.map(({ id }) => id));
    for (const id of this.#trafficRigs.keys()) if (!present.has(id)) this.#trafficRigs.delete(id);
  }

  #prepareBody(bodyId: string, sliceM: number): void {
    const spec = bodySpecFor(bodyId);
    if (!this.#bodies.has(bodyId)) {
      const batch = new CarBatch(buildCarGeometry(spec, sliceM), this.#material, this.#capacity);
      this.#bodies.set(bodyId, batch);
      this.group.add(batch.mesh);
    }
    const { style } = spec.wheel;
    if (!this.#wheels.has(style)) {
      const batch = new CarBatch(buildWheelGeometry(style), this.#material, this.#capacity * WHEELS_PER_CAR);
      this.#wheels.set(style, batch);
      this.group.add(batch.mesh);
    }
  }

  #drawRacer(racer: Racer, dt: number): void {
    const { vehicle } = racer;
    const sample = this.#samplePlace(vehicle);
    sample.speed = vehicle.forwardSpeed;
    sample.vy = vehicle.vy;
    sample.steer = vehicle.steer;
    sample.isGrounded = vehicle.isGrounded;
    sample.isBraking = vehicle.isBraking;
    sample.size = returnSize(racer.sinceRespawn);
    const rig = this.rigFor(racer);
    rig.update(sample, dt);
    this.#draw(rig, racer.carId, vehicle.isGrounded ? vehicle.y : this.#ground.heightAt(vehicle.x, vehicle.z, vehicle.y), vehicle.y);
  }

  #drawTraffic(car: TrafficCar, worldTime: number, dt: number): void {
    const sample = this.#samplePlace(car);
    sample.speed = car.speed;
    sample.size = 1;
    sample.vy = 0;
    sample.steer = 0;
    sample.isGrounded = true;
    sample.isBraking = car.isWrecked ? Math.sin(worldTime * HAZARD_RATE) > 0 : car.isBraking;
    const rig = this.#trafficRigFor(car);
    rig.update(sample, dt);
    this.#draw(rig, car.kind, car.y, car.y);
  }

  #samplePlace({ x, y, z, heading, pitch, roll }: Pick<CarSample, "x" | "y" | "z" | "heading" | "pitch" | "roll">): CarSample {
    const sample = this.#sample;
    sample.x = x;
    sample.y = y;
    sample.z = z;
    sample.heading = heading;
    sample.pitch = pitch;
    sample.roll = roll;
    return sample;
  }

  #draw(rig: CarRig, bodyId: string, groundY: number, carY: number): void {
    this.#bodies.get(bodyId)?.add(rig.body, rig.paint, rig.brake, rig.seed);
    this.#drawWheels(rig);
    const { pitch, roll } = rig.motion;
    const height = Math.max(0, carY - groundY);
    this.#turn.setFromRotationMatrix(rig.chassis);
    this.#place.set(rig.chassis.elements[12], groundY + SHADOW_LIFT_M, rig.chassis.elements[14]);
    this.#scale.set(shadowHalfWidth, 1, shadowHalfLength * Math.cos(pitch) * Math.cos(roll));
    this.#matrix.compose(this.#place, this.#turn, this.#scale);
    this.#shadows.add(this.#matrix, Math.max(0, 1 - height / SHADOW_FADE_HEIGHT_M));
  }

  #drawWheels(rig: CarRig): void {
    const { radius, width, trackX, frontZ, rearZ, style } = rig.spec.wheel;
    const batch = this.#wheels.get(style);
    if (!batch) return;
    this.#scale.set(width, radius, radius);
    for (let i = 0; i < WHEELS_PER_CAR; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const isFront = i < 2;
      const outwards = side === 1 ? 0 : Math.PI;
      this.#euler.set(-rig.spin * side, outwards - (isFront ? rig.steer : 0), 0);
      this.#place.set(side * trackX, radius, isFront ? frontZ : rearZ);
      this.#matrix.compose(this.#place, this.#turn.setFromEuler(this.#euler), this.#scale);
      batch.add(this.#matrix.premultiply(rig.chassis));
    }
  }
}

function returnSize(sinceRespawn: number): number {
  const share = clamp(sinceRespawn / look.wreck.returnSeconds, SMALLEST_SHARE, 1);
  return share * (2 - share);
}
