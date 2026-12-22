import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { createRandom } from "../../../geo/random";
import type { RaceEvent, RaceView, Racer, VehicleState } from "../../../sim/types";
import type { City, PropKind } from "../../../world/city";
import type { Ground } from "../../../world/ground";
import type { CarFleet } from "../cars/car-fleet";
import type { CarRig } from "../cars/car-rig";
import { blend, clamp } from "../easing";
import { sunDirection } from "../stage/haze";
import { BoostFlames } from "./boost-flames";
import { Debris } from "./debris";
import { SMOKE_FRAGMENT, SPARK_FRAGMENT } from "./particle-shaders";
import { ParticlePool, type ParticleStyle } from "./particle-pool";
import { SkidMarks, type SkidTrail } from "./skid-marks";

type PropEvent = Extract<RaceEvent, { type: "prop" }>;
type Wake = { trails: SkidTrail[]; smokeDebt: number; wreckDebt: number; boost: number; flameDebt: number };

const SEED = 7331;
const FLAMES_PER_CAR = 2;
const { tyreSmoke, sparks, particles } = look;

export class RaceEffects {
  readonly group = new THREE.Group();
  readonly #ground: Ground;
  readonly #random = createRandom(SEED);
  readonly #smoke: ParticlePool;
  readonly #sparks: ParticlePool;
  readonly #skids = new SkidMarks();
  readonly #flames: BoostFlames;
  readonly #debris = new Debris(this.#random);
  readonly #wakes = new Map<number, Wake>();
  readonly #propKinds: Map<number, PropKind>;
  readonly #sunInView = new THREE.Vector3();
  readonly #point = new THREE.Vector3();

  constructor(city: City, race: RaceView) {
    this.#ground = city.ground;
    this.#propKinds = new Map(city.props.map(({ id, kind }) => [id, kind]));
    const smokeUniforms = {
      sunInView: { value: this.#sunInView },
      shade: { value: new THREE.Color(tyreSmoke.shade) },
      brightness: { value: tyreSmoke.brightness },
    };
    this.#smoke = new ParticlePool(tyreSmoke.capacity, SMOKE_FRAGMENT, smokeUniforms, this.#random);
    this.#sparks = new ParticlePool(sparks.capacity, SPARK_FRAGMENT, {}, this.#random);
    this.#flames = new BoostFlames(race.racers.length * FLAMES_PER_CAR);
    this.#smoke.mesh.renderOrder = 5;
    this.#sparks.mesh.renderOrder = 7;
    this.group.add(this.#skids.mesh, this.#smoke.mesh, this.#sparks.mesh, this.#flames.mesh, this.#debris.mesh);
  }

  update(race: RaceView, events: readonly RaceEvent[], fleet: CarFleet, camera: THREE.Camera, dt: number): void {
    this.#sunInView.copy(sunDirection).transformDirection(camera.matrixWorldInverse);
    this.#skids.tick(dt);
    this.#flames.begin(dt);
    for (const racer of race.racers) this.#trackRacer(racer, fleet.rigFor(racer), dt);
    for (const event of events) this.#react(event, race, fleet);
    this.#flames.commit();
    this.#smoke.update(dt);
    this.#sparks.update(dt);
    this.#debris.update(camera.position, dt);
  }

  dispose(): void {
    for (const part of [this.#smoke, this.#sparks, this.#skids, this.#flames, this.#debris]) part.dispose();
  }

  #trackRacer(racer: Racer, rig: CarRig, dt: number): void {
    const { vehicle } = racer;
    const wake = this.#wakeOf(racer.id);
    const speed = Math.hypot(vehicle.vx, vehicle.vz);
    const slide = clamp((Math.abs(vehicle.slipAngle) - tyreSmoke.startSlip) / tyreSmoke.fullSlip, 0, 1);
    const isSliding = vehicle.isGrounded && speed > tyreSmoke.minSpeed && (vehicle.isDrifting || slide > 0.35);
    const amount = isSliding ? Math.max(slide, vehicle.isDrifting ? 0.3 : 0) : 0;
    const isLockedUp = vehicle.isGrounded && vehicle.isBraking && speed > look.skidMarks.brakeSpeed;
    const darkness = Math.max(amount > 0 ? 0.45 + amount * 0.55 : 0, isLockedUp ? look.skidMarks.brakeDarkness : 0);
    for (let i = 0; i < wake.trails.length; i++) {
      rig.rearTyreContact(i === 0 ? -1 : 1, this.#point);
      if (darkness > 0) this.#point.y = this.#ground.heightAt(this.#point.x, this.#point.z, vehicle.y);
      this.#skids.extend(wake.trails[i], this.#point, darkness);
    }
    this.#smokeTyres(racer, rig, wake, amount, dt);
    this.#burnBoost(racer, rig, wake, dt);
    this.#smokeEngine(racer, rig, wake, dt);
  }

  #smokeTyres({ vehicle }: Racer, rig: CarRig, wake: Wake, amount: number, dt: number): void {
    wake.smokeDebt = amount > 0 ? wake.smokeDebt + amount * tyreSmoke.perSecond * dt : 0;
    for (; wake.smokeDebt >= 1; wake.smokeDebt--) {
      const side = this.#random() < 0.5 ? -1 : 1;
      rig.rearTyreContact(side, this.#point);
      const back = this.#random() * dt;
      this.#point.x -= vehicle.vx * back;
      this.#point.z -= vehicle.vz * back;
      const floorY = this.#point.y;
      this.#point.y += tyreSmoke.lift;
      const { carried, scatter, rise } = tyreSmoke;
      const vx = vehicle.vx * carried + this.#spread(scatter);
      const vz = vehicle.vz * carried + this.#spread(scatter);
      this.#smoke.emit(particles.tyreSmoke, this.#point, vx, rise * (0.5 + this.#random()), vz, 0.7 + amount * 0.5, floorY);
    }
  }

  #smokeEngine({ isWrecked }: Racer, rig: CarRig, wake: Wake, dt: number): void {
    const { smokePerSecond, smokeRise, smokeScatter, engineY, engineZ } = look.wreck;
    wake.wreckDebt = isWrecked ? wake.wreckDebt + smokePerSecond * dt : 0;
    for (; wake.wreckDebt >= 1; wake.wreckDebt--) {
      rig.bodyPoint([this.#spread(smokeScatter / 2), engineY, engineZ], this.#point);
      this.#smoke.emit(particles.wreckSmoke, this.#point, this.#spread(smokeScatter), smokeRise * (0.6 + this.#random()), this.#spread(smokeScatter));
    }
  }

  #burnBoost({ vehicle }: Racer, rig: CarRig, wake: Wake, dt: number): void {
    wake.boost += ((vehicle.isBoosting ? 1 : 0) - wake.boost) * blend(look.boostFlames.response, dt);
    if (wake.boost < 0.03) return;
    for (const exhaust of rig.spec.exhausts) this.#flames.add(rig.body, exhaust, wake.boost);
    wake.flameDebt += look.boostFlames.embersPerSecond * wake.boost * dt;
    for (; wake.flameDebt >= 1; wake.flameDebt--) {
      const exhaust = rig.spec.exhausts[Math.floor(this.#random() * rig.spec.exhausts.length)];
      rig.bodyPoint(exhaust, this.#point);
      this.#sparks.emit(particles.ember, this.#point, vehicle.vx * 0.55 + this.#spread(1.4), this.#random() * 1.2, vehicle.vz * 0.55 + this.#spread(1.4));
    }
  }

  #react(event: RaceEvent, race: RaceView, fleet: CarFleet): void {
    if (event.type === "prop") this.#shatterProp(event, race.player.vehicle);
    if (event.type !== "crash" && event.type !== "scrape") return;
    const racer = race.racers.find(({ id }) => id === event.racerId);
    if (!racer) return;
    const { vx, vz } = racer.vehicle;
    const { x, y, z } = event.at;
    const floorY = this.#ground.heightAt(x, z, y);
    if (event.type === "scrape") {
      this.#throwSparks(x, floorY, z, vx * 0.5, vz * 0.5, sparks.perScrape);
      return;
    }
    const force = clamp(event.severity, 0.2, 1);
    this.#throwSparks(x, floorY, z, vx * 0.3, vz * 0.3, Math.round(sparks.perCrash * force));
    this.#puff(particles.dust, x, floorY, z, Math.round(sparks.dustPerCrash * force));
    if (force > look.debris.minSeverity) this.#debris.burst("car", x, floorY, z, vx * 0.35, vz * 0.35, fleet.rigFor(racer).paint);
  }

  #shatterProp({ propId, at, speed }: PropEvent, { vx, vz }: VehicleState): void {
    const kind = this.#propKinds.get(propId) ?? "lamp";
    const floorY = this.#ground.heightAt(at.x, at.z, at.y);
    const share = Math.min(0.5, (speed * 0.5) / Math.max(1, Math.hypot(vx, vz)));
    this.#debris.burst(kind, at.x, floorY, at.z, vx * share, vz * share);
    if (kind !== "tree") this.#throwSparks(at.x, floorY, at.z, vx * 0.3, vz * 0.3, sparks.perProp);
  }

  #throwSparks(x: number, floorY: number, z: number, vx: number, vz: number, count: number): void {
    const { height, spread, rise } = sparks;
    for (let i = 0; i < count; i++) {
      this.#point.set(x + this.#spread(0.25), floorY + height + this.#spread(0.25), z + this.#spread(0.25));
      const lift = this.#random() * rise;
      this.#sparks.emit(particles.spark, this.#point, vx + this.#spread(spread), lift, vz + this.#spread(spread), 1, floorY + 0.04);
    }
  }

  #puff(style: ParticleStyle, x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.#point.set(x + this.#spread(0.5), y + 0.4 + this.#random() * 0.6, z + this.#spread(0.5));
      this.#smoke.emit(style, this.#point, this.#spread(2.5), 0.6 + this.#random(), this.#spread(2.5), 1, y);
    }
  }

  #wakeOf(id: number): Wake {
    const known = this.#wakes.get(id);
    if (known) return known;
    const wake = { trails: [SkidMarks.createTrail(), SkidMarks.createTrail()], smokeDebt: 0, wreckDebt: 0, boost: 0, flameDebt: 0 };
    this.#wakes.set(id, wake);
    return wake;
  }

  #spread(amount: number): number {
    return (this.#random() * 2 - 1) * amount;
  }
}
