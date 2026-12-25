import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { createRandom } from "../../../geo/random";
import type { CrashEvent, RaceEvent, RaceView, Racer, TrafficHitEvent, VehicleState } from "../../../sim/types";
import type { City } from "../../../world/city";
import type { Ground } from "../../../world/ground";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import type { CarFleet } from "../cars/car-fleet";
import type { CarRig } from "../cars/car-rig";
import { blend, clamp } from "../easing";
import { prefersCalm } from "../prefers-calm";
import type { CityLights } from "../../lights/city-lights";
import type { RaceLook } from "../../mood";
import { toSunDirection } from "../stage/haze";
import { BoostFlames } from "./boost-flames";
import { Debris, type Spot } from "./debris";
import { SMOKE_FRAGMENT, SPARK_FRAGMENT } from "./particle-shaders";
import { ParticlePool, type ParticleStyle } from "./particle-pool";
import { SkidMarks, type SkidTrail } from "./skid-marks";
import { WindStreaks } from "./wind-streaks";

type PropEvent = Extract<RaceEvent, { type: "prop" }>;
type Wake = { trails: SkidTrail[]; smokeDebt: number; wreckDebt: number; boost: number; flameDebt: number };

const SEED = 7331;
const FLAMES_PER_CAR = 2;
const SPARK_FLOOR_M = 0.04;
const DUST_AHEAD = 0.25;
const { tyreSmoke, sparks, particles, impact } = look;

export class RaceEffects {
  readonly group = new THREE.Group();
  readonly #ground: Ground;
  readonly #random = createRandom(SEED);
  readonly #smoke: ParticlePool;
  readonly #sparks: ParticlePool;
  readonly #skids = new SkidMarks();
  readonly #flames: BoostFlames;
  readonly #wind = new WindStreaks();
  readonly #debris: Debris;
  readonly #wakes = new Map<number, Wake>();
  readonly #props: City["props"];
  readonly #sun: THREE.Vector3;
  readonly #sunInView = new THREE.Vector3();
  readonly #point = new THREE.Vector3();
  readonly #prefersCalm = prefersCalm();
  readonly #spot: Spot = { x: 0, y: 0, z: 0, floorY: 0 };

  constructor(city: City, race: RaceView, { sun, tyreSmoke: smoke }: Pick<RaceLook, "sun" | "tyreSmoke">, lights: CityLights) {
    this.#debris = new Debris(this.#random, lights);
    this.#sun = toSunDirection(sun);
    this.#ground = city.ground;
    this.#props = city.props;
    const smokeUniforms = {
      sunInView: { value: this.#sunInView },
      shade: { value: new THREE.Color(smoke.shade) },
      brightness: { value: smoke.brightness },
    };
    this.#smoke = new ParticlePool(tyreSmoke.capacity, { fragmentShader: SMOKE_FRAGMENT, clearance: tyreSmoke.clearance, uniforms: smokeUniforms }, this.#random);
    this.#sparks = new ParticlePool(sparks.capacity, { fragmentShader: SPARK_FRAGMENT, clearance: sparks.clearance }, this.#random);
    this.#flames = new BoostFlames(race.racers.length * FLAMES_PER_CAR);
    this.#smoke.mesh.name = "smoke";
    this.#sparks.mesh.name = "sparks";
    this.#smoke.mesh.renderOrder = SEE_THROUGH_ORDER.smoke;
    this.#sparks.mesh.renderOrder = SEE_THROUGH_ORDER.sparks;
    this.group.add(this.#skids.mesh, this.#smoke.mesh, this.#sparks.mesh, this.#flames.mesh, this.#debris.mesh, this.#wind.mesh);
  }

  update(race: RaceView, events: readonly RaceEvent[], fleet: CarFleet, camera: THREE.Camera, dt: number): void {
    this.#sunInView.copy(this.#sun).transformDirection(camera.matrixWorldInverse);
    this.#skids.tick(dt);
    this.#flames.begin(dt);
    for (const racer of race.racers) this.#trackRacer(racer, fleet.rigFor(racer), dt);
    for (const event of events) this.#react(event, race, fleet);
    this.#sparkScrapes(fleet);
    this.#flames.commit();
    this.#wind.update(race.player.vehicle.slipstream, fleet.rigFor(race.player).body, dt);
    this.#smoke.update(dt);
    this.#sparks.update(dt);
    this.#debris.update(camera.position, dt);
  }

  clear(): void {
    for (const part of [this.#smoke, this.#sparks, this.#skids, this.#debris]) part.clear();
    this.#wakes.clear();
  }

  dispose(): void {
    for (const part of [this.#smoke, this.#sparks, this.#skids, this.#flames, this.#debris, this.#wind]) part.dispose();
  }

  #trackRacer(racer: Racer, rig: CarRig, dt: number): void {
    const { vehicle } = racer;
    const wake = this.#wakeOf(racer.id);
    const speed = Math.hypot(vehicle.vx, vehicle.vz);
    const slide = clamp((Math.abs(vehicle.slipAngle) - tyreSmoke.startSlip) / tyreSmoke.fullSlip, 0, 1);
    const isSliding = vehicle.isGrounded && !racer.isWrecked && speed > tyreSmoke.minSpeed && (vehicle.isDrifting || slide > 0.35);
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

  #smokeEngine({ isWrecked, vehicle }: Racer, rig: CarRig, wake: Wake, dt: number): void {
    const { smokesFrom, smokeScatter, engineY, engineZ, worn } = look.wreck;
    const { smokePerSecond, smokeRise } = isWrecked ? look.wreck : worn;
    const perSecond = smokePerSecond * (isWrecked ? 1 : Math.max(0, (rig.damage.wear - smokesFrom) / (1 - smokesFrom)));
    const carried = isWrecked ? 0 : worn.carried;
    wake.wreckDebt = perSecond > 0 ? wake.wreckDebt + perSecond * dt : 0;
    for (; wake.wreckDebt >= 1; wake.wreckDebt--) {
      rig.bodyPoint([this.#spread(smokeScatter / 2), engineY, engineZ], this.#point);
      const vx = vehicle.vx * carried + this.#spread(smokeScatter);
      const vz = vehicle.vz * carried + this.#spread(smokeScatter);
      const climb = Math.tan(vehicle.pitch) * vehicle.forwardSpeed * carried;
      this.#smoke.emit(isWrecked ? particles.wreckSmoke : particles.wornSmoke, this.#point, vx, climb + smokeRise * (0.6 + this.#random()), vz);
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
    if (event.type === "traffic-hit") this.#burstTraffic(event, race, fleet);
    if (event.type !== "crash" && event.type !== "scrape") return;
    const racer = race.racers.find(({ id }) => id === event.racerId);
    if (!racer) return;
    const { vx, vz } = racer.vehicle;
    const spot = this.#spotAt(event.at);
    if (event.type === "scrape") {
      this.#throwSparks(spot, vx * 0.5, vz * 0.5, sparks.perScrape);
      return;
    }
    if (event.isWreck) {
      this.#burstWreck(event, racer.vehicle, fleet.rigFor(racer));
      return;
    }
    const force = clamp(event.severity, 0.2, 1);
    this.#throwSparks(spot, vx * 0.3, vz * 0.3, Math.round(sparks.perCrash * force));
    this.#puff(particles.dust, spot, Math.round(sparks.dustPerCrash * force));
    if (force > look.debris.minSeverity) this.#debris.burst("car", spot, vx * 0.35, vz * 0.35, fleet.rigFor(racer).paint);
  }

  #burstWreck({ at, velocity }: CrashEvent, { vx, vz }: VehicleState, rig: CarRig): void {
    const spot = this.#spotAt(at);
    const away = impact.awayFromWall / (Math.hypot(vx - velocity.x, vz - velocity.z) || 1);
    const driftX = (vx + velocity.x * 0.4) * 0.5 + (vx - velocity.x) * away;
    const driftZ = (vz + velocity.z * 0.4) * 0.5 + (vz - velocity.z) * away;
    this.#throwSparks(spot, driftX, driftZ, impact.wreckSparks, impact.wreckSpread);
    this.#debris.burst("wreck", spot, driftX, driftZ, rig.paint);
    spot.x += (vx - velocity.x) * away * DUST_AHEAD;
    spot.z += (vz - velocity.z) * away * DUST_AHEAD;
    this.#puff(particles.dust, spot, impact.wreckDust);
    rig.bodyPoint([0, sparks.height, 0], this.#point);
    this.#breakGlass(this.#spotAt(this.#point), driftX, driftZ, 1);
    if (this.#prefersCalm) return;
    this.#point.set(at.x, this.#spotAt(at).y + impact.flashY, at.z);
    for (let i = 0; i < impact.flashes; i++) this.#sparks.emit(particles.flash, this.#point, vx, 0.4, vz, 1 - i * 0.3);
  }

  #burstTraffic({ at, velocity, severity, carId }: TrafficHitEvent, race: RaceView, fleet: CarFleet): void {
    if (severity < impact.fromSeverity) return;
    const car = race.traffic.find(({ id }) => id === carId);
    if (!car) return;
    const spot = this.#spotAt(at);
    const driftX = velocity.x * 0.6;
    const driftZ = velocity.z * 0.6;
    this.#throwSparks(spot, driftX, driftZ, Math.round(impact.hitSparks * severity));
    this.#puff(particles.dust, spot, Math.round(impact.hitDust * severity));
    this.#debris.burst("car", spot, driftX, driftZ, fleet.rigForTraffic(car).paint);
    this.#breakGlass(spot, driftX, driftZ, severity);
  }

  #breakGlass(spot: Spot, vx: number, vz: number, share: number): void {
    const { x, y, z, floorY } = spot;
    this.#debris.burst("glass", spot, vx, vz, undefined, share);
    const { spread, rise, glints, glassY } = impact;
    for (let i = 0; i < glints * share; i++) {
      this.#point.set(x + this.#spread(0.7), y + glassY + this.#spread(0.3), z + this.#spread(0.7));
      this.#sparks.emit(particles.glint, this.#point, vx + this.#spread(spread), this.#random() * rise, vz + this.#spread(spread), 1, floorY + 0.03);
    }
  }

  #sparkScrapes(fleet: CarFleet): void {
    const { scrapes, scrapeCount } = fleet.looseParts;
    for (let i = 0; i < scrapeCount; i++) {
      const { x, y, z, vx, vz } = scrapes[i];
      const spot = this.#spot;
      spot.x = x;
      spot.y = y - sparks.height;
      spot.z = z;
      spot.floorY = y;
      this.#throwSparks(spot, vx * 0.6, vz * 0.6, impact.scrapeSparks, impact.scrapeSpread);
    }
  }

  #shatterProp({ propId, at, speed }: PropEvent, { vx, vz }: VehicleState): void {
    const kind = this.#props.kindOf(propId);
    const spot = this.#spotAt(at);
    spot.y = spot.floorY;
    const share = Math.min(0.5, (speed * 0.5) / Math.max(1, Math.hypot(vx, vz)));
    this.#debris.burst(kind, spot, vx * share, vz * share);
    if (kind !== "tree") this.#throwSparks(spot, vx * 0.3, vz * 0.3, sparks.perProp);
  }

  #spotAt({ x, y, z }: { x: number; y: number; z: number }): Spot {
    const floorY = this.#ground.heightAt(x, z, y);
    return Object.assign(this.#spot, { x, y: Math.max(y - sparks.height, floorY), z, floorY });
  }

  #throwSparks({ x, y, z, floorY }: Spot, vx: number, vz: number, count: number, share = 1): void {
    const { height } = sparks;
    const spread = sparks.spread * share;
    const rise = sparks.rise * share;
    for (let i = 0; i < count; i++) {
      this.#point.set(x + this.#spread(0.25), y + height + this.#spread(0.25), z + this.#spread(0.25));
      const lift = this.#random() * rise;
      this.#sparks.emit(particles.spark, this.#point, vx + this.#spread(spread), lift, vz + this.#spread(spread), 1, floorY + SPARK_FLOOR_M);
    }
  }

  #puff(style: ParticleStyle, { x, y, z, floorY }: Spot, count: number): void {
    for (let i = 0; i < count; i++) {
      this.#point.set(x + this.#spread(0.5), y + 0.4 + this.#random() * 0.6, z + this.#spread(0.5));
      this.#smoke.emit(style, this.#point, this.#spread(2.5), 0.6 + this.#random(), this.#spread(2.5), 1, floorY);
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
