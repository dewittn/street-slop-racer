import * as THREE from "three";
import look from "../../../../config/race-look.json";
import trafficSettings from "../../../../config/traffic.json";
import type { CityLights } from "../../lights/city-lights";
import type { RaceLook } from "../../mood";
import type { RaceEvent, RaceView, Racer, TrafficCar } from "../../../sim/types";
import type { City } from "../../../world/city";
import type { Ground } from "../../../world/ground";
import bodies from "../../../../config/car-bodies.json";
import { bodySpecFor, type WheelStyle } from "../car-shape/body-spec";
import { buildCarModel } from "../car-shape/car-geometry";
import { buildWheelGeometry } from "../car-shape/wheel-geometry";
import { beaconAt } from "./beacon";
import { CarBatch, type CarMaterials } from "./car-batch";
import { CarLights, findLampPlaces, type LampPlaces } from "./car-lights";
import { createCarMaterial, createCarShadowMaterial } from "./car-material";
import { CarRig, type CarPose, type CarSample } from "./car-rig";
import { FarTraffic } from "./far-traffic";
import { Sight } from "./sight";
import { clamp } from "../easing";
import { ContactShadows } from "./contact-shadows";
import type { LooseParts } from "./loose-parts";
import { createPlateGlyphs } from "./plate-glyphs";
import { WreckYard } from "./wreck-yard";

const WHEELS_PER_CAR = 4;
const HAZARD_RATE = 5;
const SMALLEST_SHARE = 0.02;
const SHADOW_LIFT_M = 0.04;
const SHADOW_FADE_HEIGHT_M = 2.5;
const UPRIGHT = 0.8;
const { shadowHalfWidth, shadowHalfLength, traffic: limits } = look.cars;
const SPARE_RIGS = 60;
const TRAFFIC_KINDS: readonly TrafficCar["kind"][] = ["sedan", "suv", "van", "taxi"];

export class CarFleet {
  readonly group = new THREE.Group();
  readonly #ground: Ground;
  readonly #glyphs = createPlateGlyphs();
  readonly #surroundings: THREE.IUniform<THREE.Texture | null> = { value: null };
  readonly #beacon = { value: new THREE.Vector2() };
  readonly #materials: CarMaterials;
  readonly #lamps = new Map<string, LampPlaces>();
  readonly #cityLights: CityLights;
  readonly #lights?: CarLights;
  readonly #bodies = new Map<string, CarBatch>();
  readonly #wheels = new Map<WheelStyle, CarBatch>();
  readonly #shadows: ContactShadows;
  readonly #yard: WreckYard;
  readonly #racerRigs = new Map<number, CarRig>();
  readonly #trafficRigs = new Map<number, CarRig>();
  readonly #capacity: number;
  #mostRigs = SPARE_RIGS;
  readonly #far: FarTraffic;
  readonly #sight = new Sight();
  readonly #sample: CarSample = {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isGrounded: true, isBraking: false, size: 1, isTumbling: false,
  };
  readonly #matrix = new THREE.Matrix4();
  readonly #turn = new THREE.Quaternion();
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #place = new THREE.Vector3();
  readonly #scale = new THREE.Vector3();

  constructor(race: RaceView, city: Pick<City, "ground" | "walls">, raceLook: RaceLook, lights: CityLights) {
    const textures = { glyphs: this.#glyphs, surroundings: this.#surroundings, beacon: this.#beacon };
    this.#materials = { surface: createCarMaterial(textures, raceLook, lights), shadow: createCarShadowMaterial() };
    this.#cityLights = lights;
    this.#ground = city.ground;
    this.#yard = new WreckYard(city, this.#wheels);
    this.#capacity = race.racers.length + limits.mostUpClose;
    const everyCar = race.racers.length + limits.most;
    this.#far = new FarTraffic(TRAFFIC_KINDS, this.#materials, limits.most);
    this.#shadows = new ContactShadows(everyCar);
    this.group.add(this.#shadows.mesh, this.#yard.group, this.#far.group);
    if (lights.look) this.#lights = new CarLights(everyCar, lights.look.cars);
    if (this.#lights) this.group.add(this.#lights.group);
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

  rigForTraffic({ id, kind, paint }: TrafficCar): CarRig {
    const known = this.#trafficRigs.get(id);
    if (known) return known;
    const rig = new CarRig(bodySpecFor(kind), paint, id);
    this.#trafficRigs.set(id, rig);
    return rig;
  }

  get looseParts(): LooseParts {
    return this.#yard.loose;
  }

  update(race: RaceView, events: readonly RaceEvent[], camera: THREE.PerspectiveCamera, dt: number): void {
    for (const event of events) this.#react(event, race);
    for (const batch of this.#bodies.values()) batch.begin();
    for (const batch of this.#wheels.values()) batch.begin();
    this.#far.begin();
    this.#yard.begin();
    this.#shadows.begin();
    this.#lights?.begin();
    for (const racer of race.racers) this.#drawRacer(racer, dt);
    this.#flashBeacon(race);
    this.#drawTraffic(race, camera, dt);
    this.#yard.draw(camera.position, dt);
    for (const batch of this.#bodies.values()) batch.commit();
    for (const batch of this.#wheels.values()) batch.commit();
    this.#far.commit();
    this.#shadows.commit();
    this.#lights?.commit();
  }

  clear(): void {
    for (const rig of this.#racerRigs.values()) rig.damage.repair();
    this.#trafficRigs.clear();
    this.#yard.loose.clear();
  }

  dispose(): void {
    for (const batch of this.#bodies.values()) batch.dispose();
    for (const batch of this.#wheels.values()) batch.dispose();
    this.#far.dispose();
    this.#yard.dispose();
    this.#shadows.dispose();
    this.#lights?.dispose();
    this.#materials.surface.dispose();
    this.#materials.shadow.dispose();
    this.#glyphs.dispose();
  }

  #drawTraffic({ traffic, worldTime }: RaceView, camera: THREE.PerspectiveCamera, dt: number): void {
    this.#sight.aim(camera);
    const nearestFirst = traffic.filter((car) => this.#sight.covers(car)).sort((a, b) => this.#sight.rangeTo(a) - this.#sight.rangeTo(b));
    let upClose = 0;
    for (const car of nearestFirst.slice(0, limits.most)) {
      if (upClose < limits.mostUpClose && this.#needsDetail(car)) {
        this.#drawUpClose(car, worldTime, dt);
        upClose++;
      } else this.#drawFar(car, worldTime);
    }
    if (this.#trafficRigs.size > this.#mostRigs) this.#forgetRigs(traffic);
  }

  #needsDetail(car: TrafficCar): boolean {
    const isDamaged = this.#trafficRigs.get(car.id)?.damage.isWhole === false;
    return this.#sight.rangeTo(car) < (isDamaged ? limits.damageWithinM : limits.upCloseWithinM);
  }

  #forgetRigs(traffic: readonly TrafficCar[]): void {
    const present = new Map(traffic.map((car) => [car.id, car]));
    let wrecksAway = 0;
    for (const [id, rig] of [...this.#trafficRigs].reverse()) {
      const car = present.get(id);
      const isDamaged = !rig.damage.isWhole;
      if (car ? isDamaged || this.#needsDetail(car) : isDamaged && ++wrecksAway <= trafficSettings.wreckage.most) continue;
      rig.damage.repair();
      this.#trafficRigs.delete(id);
    }
    this.#mostRigs = this.#trafficRigs.size + SPARE_RIGS;
  }

  #prepareBody(bodyId: string, sliceM: number): void {
    const spec = bodySpecFor(bodyId);
    if (!this.#bodies.has(bodyId)) {
      const { body, parts } = buildCarModel(spec, sliceM);
      const batch = new CarBatch(body, this.#materials, this.#capacity);
      this.#bodies.set(bodyId, batch);
      this.#lamps.set(bodyId, findLampPlaces(body));
      this.group.add(batch.mesh);
      this.#yard.stock(bodyId, parts, this.#materials);
    }
    const { style } = spec.wheel;
    if (!this.#wheels.has(style)) {
      const batch = new CarBatch(buildWheelGeometry(style), this.#materials, this.#capacity * WHEELS_PER_CAR);
      this.#wheels.set(style, batch);
      this.group.add(batch.mesh);
    }
  }

  #react(event: RaceEvent, race: RaceView): void {
    if (event.type === "crash" && event.isWreck) {
      const racer = race.racers.find(({ id }) => id === event.racerId);
      if (!racer) return;
      const rig = this.rigFor(racer);
      rig.update(this.#sampleRacer(racer), 0);
      this.#yard.wreckRacer(event, racer.vehicle, racer.carId, rig);
    }
    if (event.type !== "traffic-hit") return;
    const car = race.traffic.find(({ id }) => id === event.carId);
    if (!car) return;
    const rig = this.rigForTraffic(car);
    rig.update(this.#sampleTraffic(car, race.worldTime), 0);
    this.#yard.hitTraffic(event, car.kind, rig);
  }

  #sampleRacer(racer: Racer): CarSample {
    const { vehicle } = racer;
    const sample = this.#samplePlace(vehicle);
    sample.speed = vehicle.forwardSpeed;
    sample.vy = vehicle.vy;
    sample.steer = vehicle.steer;
    sample.isGrounded = vehicle.isGrounded;
    sample.isBraking = vehicle.isBraking;
    sample.size = returnSize(racer.sinceRespawn);
    sample.isTumbling = racer.isTumbling;
    return sample;
  }

  #drawRacer(racer: Racer, dt: number): void {
    const { vehicle } = racer;
    const rig = this.rigFor(racer);
    if (!racer.isWrecked) rig.damage.repair();
    rig.update(this.#sampleRacer(racer), dt);
    this.#draw(rig, racer.carId, vehicle.isGrounded ? vehicle.y : this.#ground.heightAt(vehicle.x, vehicle.z, vehicle.y), vehicle.y);
    this.#lightUp(rig, racer.carId, racer);
  }

  #flashBeacon({ player, worldTime }: RaceView): void {
    const lamps = this.#lamps.get(player.carId);
    if (!lamps?.beacon) return;
    const power = beaconAt(worldTime, player.vehicle.isSounding);
    const { idle, power: strength } = look.lightBar;
    this.#beacon.value.set(idle + power.red * strength, idle + power.blue * strength);
    this.#lights?.flash(this.rigFor(player), lamps, power);
  }

  #sampleTraffic(car: TrafficCar, worldTime: number): CarSample {
    const sample = this.#samplePlace(car);
    sample.speed = car.speed;
    sample.size = 1;
    sample.vy = 0;
    sample.steer = 0;
    sample.isGrounded = true;
    sample.isBraking = showsBrakes(car, worldTime);
    sample.isTumbling = car.isWrecked;
    return sample;
  }

  #drawFar(car: TrafficCar, worldTime: number): void {
    const pose = this.#far.add(car, showsBrakes(car, worldTime) ? 1 : 0);
    const { elements } = pose.chassis;
    this.#place.set(elements[12], elements[13] + SHADOW_LIFT_M, elements[14]);
    this.#matrix.copy(pose.chassis).scale(this.#scale.set(shadowHalfWidth, 1, shadowHalfLength)).setPosition(this.#place);
    this.#shadows.add(this.#matrix, Math.max(0, elements[5]));
    this.#lightUp(pose, car.kind, { isPlayer: false, isWrecked: car.isWrecked });
  }

  #drawUpClose(car: TrafficCar, worldTime: number, dt: number): void {
    const rig = this.rigForTraffic(car);
    rig.update(this.#sampleTraffic(car, worldTime), dt);
    this.#draw(rig, car.kind, car.isWrecked ? this.#ground.heightAt(car.x, car.z, car.y) : car.y, car.y);
    this.#lightUp(rig, car.kind, { isPlayer: false, isWrecked: car.isWrecked });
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
    this.#bodies.get(bodyId)?.add(rig.body, rig.paint, rig.brake, rig.seed, rig.damage);
    this.#drawWheels(rig);
    this.#drawShadow(rig, groundY, carY);
  }

  #lightUp(rig: CarPose, bodyId: string, { isPlayer, isWrecked }: Pick<Racer, "isPlayer" | "isWrecked">): void {
    const lamps = this.#lamps.get(bodyId);
    if (!this.#lights || !lamps) return;
    this.#lights.add(rig, lamps, isPlayer, isWrecked);
    if (isPlayer) this.#cityLights.aimBeams(rig.body, lamps.head, isWrecked ? 0 : 1);
  }

  #drawShadow(rig: CarRig, groundY: number, carY: number): void {
    const { pitch, roll } = rig.motion;
    const { halfWidth } = rig.outline;
    const { elements } = rig.chassis;
    const onSide = Math.abs(Math.sin(roll));
    const isUpright = Math.cos(roll) > UPRIGHT;
    const resting = isUpright ? 0 : halfWidth * onSide + rig.height * Math.max(0, -Math.cos(roll));
    const height = Math.max(0, carY - groundY - resting);
    const middle = isUpright ? 0 : rig.height / 2;
    if (isUpright) this.#turn.setFromRotationMatrix(rig.chassis);
    else this.#turn.setFromEuler(this.#euler.set(0, Math.atan2(elements[8], elements[10]), 0));
    this.#place.set(elements[12] + elements[4] * middle, groundY + SHADOW_LIFT_M, elements[14] + elements[6] * middle);
    const across = isUpright ? 1 : Math.abs(Math.cos(roll)) + (onSide * rig.height) / (2 * halfWidth);
    this.#scale.set(shadowHalfWidth * across, 1, shadowHalfLength * Math.cos(pitch));
    this.#matrix.compose(this.#place, this.#turn, this.#scale);
    this.#shadows.add(this.#matrix, Math.max(0, 1 - height / SHADOW_FADE_HEIGHT_M));
  }

  #drawWheels(rig: CarRig): void {
    const batch = this.#wheels.get(rig.spec.wheel.style);
    if (!batch) return;
    for (let i = 0; i < WHEELS_PER_CAR; i++) {
      if (rig.damage.hasWheel(i)) batch.add(rig.placeWheel(i, this.#matrix));
    }
  }
}

function showsBrakes({ isWrecked, isBraking }: TrafficCar, worldTime: number): boolean {
  return isWrecked ? Math.sin(worldTime * HAZARD_RATE) > 0 : isBraking;
}

function returnSize(sinceRespawn: number): number {
  const share = clamp(sinceRespawn / look.wreck.returnSeconds, SMALLEST_SHARE, 1);
  return share * (2 - share);
}
