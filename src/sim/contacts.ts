import wear from "../../config/damage.json";
import duels from "../../config/duels.json";
import horns from "../../config/horns.json";
import physics from "../../config/physics.json";
import rules from "../../config/scoring.json";
import traffic from "../../config/traffic.json";
import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { SpatialGrid } from "../geo/spatial-grid";
import type { City, Wall } from "../world/city";
import { collideBodies, collideWithWalls, firstRams, type Body, type Heft, type Impact, type WallImpact } from "./collision";
import { damageFromHit, damageFromProp } from "./damage";
import type { Driver } from "./driver";
import type { News } from "./news";
import { touchParked, type ParkedContact } from "./parked-contact";
import type { Seat } from "./seat";
import { TakedownWatch } from "./takedowns";
import type { Traffic } from "./traffic";
import type { TrafficDriver } from "./traffic-driver";
import type { VehicleState } from "./types";

export type CrashRules = { canWreck: boolean; bouncesOffCars: boolean; takesDamage: boolean };
type Weighting = { weight: number; steadiness: number };
type Scene = {
  city: City;
  closures: SpatialGrid<Wall>;
  racers: readonly Driver[];
  seats: readonly Seat[];
  traffic: Traffic;
  brokenProps: Set<number>;
  news: News;
  rules: CrashRules;
};

const CAR_REACH_M = 2.3;
const COLLISION_REACH_M = 6;
const PROP_HEIGHT_M = 2.5;
const WRECK_SPEED = 3.5;
const UNSTOPPABLE: Heft = { mass: Infinity, steadiness: 1 };
const { ram } = physics.collision;
const { takedown } = duels;

export class Contacts {
  readonly #scene: Scene;
  readonly #takedowns = new TakedownWatch();

  constructor(scene: Scene) {
    this.#scene = scene;
  }

  tick(dt: number): void {
    this.#takedowns.tick(dt);
  }

  canWreck(racer: Driver): boolean {
    const { canWreck } = this.#scene.rules;
    if (racer.isWrecked || racer.finishTime !== undefined) return false;
    if (racer.isPlayer) return canWreck && !this.#takedowns.isSafe(racer);
    return canWreck || this.#takedowns.isKnocked(racer);
  }

  wreckInPlace(racer: Driver): void {
    this.#wreck(racer, { ...racer.vehicle, speed: racer.car.speed }, velocityOf(racer.vehicle));
  }

  creditTakedown(victim: Driver): void {
    const credit = this.#takedowns.claim(victim);
    if (!credit) return;
    const { news, racers } = this.#scene;
    news.tell(credit);
    if (credit.isByPlayer) racers[credit.byId].car.addBoost(takedown.boost);
  }

  hitWalls(racer: Driver): void {
    const { city, closures } = this.#scene;
    for (const walls of [city.walls, closures]) {
      const velocity = velocityOf(racer.vehicle);
      this.#hitWall(racer, collideWithWalls(racer.vehicle, walls), velocity);
    }
  }

  breakProps(racer: Driver): void {
    const { city, brokenProps, news } = this.#scene;
    const { state } = racer.car;
    city.props.forEachNear(state.x, state.z, CAR_REACH_M, (prop) => {
      if (brokenProps.has(prop.id) || state.y > prop.y + PROP_HEIGHT_M) return;
      const dx = prop.x - state.x;
      const dz = prop.z - state.z;
      const ahead = dx * Math.sin(state.heading) - dz * Math.cos(state.heading);
      const side = dx * Math.cos(state.heading) + dz * Math.sin(state.heading);
      if (Math.abs(ahead) > CAR_REACH_M || Math.abs(side) > physics.collision.bodyRadius + prop.radius) return;
      const { speed } = racer.car;
      const at = { x: prop.x, y: prop.y + 0.5, z: prop.z };
      brokenProps.add(prop.id);
      news.tell({ type: "prop", propId: prop.id, at, speed });
      this.#hurt(racer, { ...at, speed }, velocityOf(state), damageFromProp(speed, prop.kind));
      state.vx *= physics.collision.propSpeedKept;
      state.vz *= physics.collision.propSpeedKept;
    });
  }

  collideCars(): void {
    const { racers, traffic: street } = this.#scene;
    racers.forEach((racer, i) => {
      for (const other of racers.slice(i + 1)) this.#collideRacers(racer, other);
      this.#collideWithParked(racer);
      for (const car of street.near(racer.vehicle, COLLISION_REACH_M)) this.#collideWithTraffic(racer, car);
    });
    const thrown = street.wrecks.filter(({ speed }) => speed > traffic.wreck.pileUpSpeed);
    for (const car of [...thrown, ...street.frightened]) this.#touchParked(car, { mass: car.mass, steadiness: 0 });
    for (const car of thrown) this.#pileUp(car);
    for (const car of street.overrunning) this.#runInto(car);
    for (const car of street.frightened) this.#bumpInto(car);
  }

  #wreck(racer: Driver, impact: Impact, velocity: Point): void {
    racer.wreck(impact.speed);
    this.#reportWreck(racer, impact, velocity);
  }

  #reportWreck(racer: Driver, impact: Impact, velocity: Point): void {
    this.#scene.news.tell({ type: "crash", severity: 1, isWreck: true, velocity, ...describeImpact(racer, impact) });
    this.creditTakedown(racer);
  }

  #hitWall(racer: Driver, impact: WallImpact | undefined, velocity: Point): void {
    if (!impact || impact.speed < rules.scrapeMinSpeed) return;
    const { minSpeed, minDirectness } = this.#takedowns.isKnocked(racer) ? takedown.knockedWall : physics.wreck;
    const isHardHit = impact.speed >= minSpeed && impact.directness >= minDirectness;
    if (isHardHit && this.canWreck(racer)) return this.#wreck(racer, impact, velocity);
    const damage = this.#scene.rules.canWreck ? damageFromHit(impact.speed, "wall") : 0;
    if (!this.#hurt(racer, impact, velocity, damage)) this.#reportImpact(racer, impact, velocity);
  }

  #hurt(racer: Driver, impact: Impact, velocity: Point, amount: number): boolean {
    if (amount <= 0 || !this.#canBeHurt(racer)) return false;
    const total = racer.takeDamage(amount);
    this.#scene.news.tell({ type: "damage", severity: amount, total, velocity, ...describeImpact(racer, impact) });
    if (total < 1) return false;
    racer.flip(impact.speed);
    this.#reportWreck(racer, impact, velocity);
    return true;
  }

  #canBeHurt(racer: Driver): boolean {
    if (!this.#scene.rules.takesDamage || !racer.isPlayer || racer.isWrecked || racer.finishTime !== undefined) return false;
    return racer.sinceRespawn >= wear.graceSeconds && !this.#takedowns.isSafe(racer);
  }

  #reportImpact(racer: Driver, impact: Impact, velocity: Point): void {
    const { news } = this.#scene;
    const { speed } = impact;
    const shared = describeImpact(racer, impact);
    if (speed < physics.collision.crashSpeed) {
      news.tell({ type: "scrape", ...shared });
      return;
    }
    racer.loseDrift();
    if (racer.sinceCrash < rules.crashQuietSeconds) return;
    racer.sinceCrash = 0;
    news.tell({ type: "crash", severity: Math.min(1, speed / rules.crashFullSpeed), isWreck: false, velocity, ...shared });
  }

  #collideRacers(first: Driver, second: Driver): void {
    if (distance(first.vehicle, second.vehicle) > COLLISION_REACH_M) return;
    if (first.isWrecked || second.isWrecked) {
      if (first.isWrecked) this.#clipWreck(second, first);
      else this.#clipWreck(first, second);
      return;
    }
    const isFirst = firstRams(first.vehicle, second.vehicle, second.progress.roadDirection(second.vehicle));
    const [rammer, rammed] = isFirst ? [first, second] : [second, first];
    const [rammerBefore, rammedBefore] = [velocityOf(rammer.vehicle), velocityOf(rammed.vehicle)];
    const canTakeDown = this.#takedowns.canTakeDown(rammer, rammed);
    const heft = this.#ramHeft(rammer, canTakeDown ? ram.traffic : ram.rival);
    const impact = collideBodies(rammer.vehicle, heft, rammed.vehicle, { mass: rammed.car.spec.massKg, steadiness: 0 });
    if (!impact || impact.speed < rules.scrapeMinSpeed) return;
    this.#takedowns.touch(rammer, rammed, impact.speed);
    if (canTakeDown && impact.speed >= takedown.boosted.minSpeed) {
      rammed.flip(impact.speed);
      this.#reportWreck(rammed, impact, rammedBefore);
      this.#reportImpact(rammer, impact, rammerBefore);
      return;
    }
    this.#knock(rammer, rammed, impact.speed, rammedBefore);
    const damage = damageFromHit(impact.speed, "car");
    this.#hurt(rammer, impact, rammerBefore, damage);
    this.#hurt(rammed, impact, rammedBefore, damage);
    if (!first.isWrecked) this.#reportImpact(first, impact, first === rammer ? rammerBefore : rammedBefore);
  }

  #knock(rammer: Driver, rammed: Driver, impactSpeed: number, before: Point): void {
    if (!rammer.isPlayer || impactSpeed < takedown.knockSpeed) {
      rammed.car.shake(impactSpeed);
      return;
    }
    rammed.car.shake(impactSpeed, takedown.daze);
    rammed.car.shoveAside(before, takedown.shove);
  }

  #clipWreck(racer: Driver, wreck: Driver): void {
    const velocity = velocityOf(racer.vehicle);
    const impact = collideBodies(racer.vehicle, this.#ramHeft(racer, ram.traffic), wreck.vehicle, { mass: wreck.car.spec.massKg, steadiness: 0 });
    if (!impact || impact.speed <= rules.scrapeMinSpeed) return;
    if (!this.#hurt(racer, impact, velocity, damageFromHit(impact.speed, "car"))) this.#reportImpact(racer, impact, velocity);
  }

  #collideWithParked(racer: Driver): void {
    const velocity = velocityOf(racer.vehicle);
    this.#touchParked(racer.vehicle, this.#ramHeft(racer, ram.traffic), (contact) => {
      if (contact.speed > rules.scrapeMinSpeed) this.#reportImpact(racer, contact, velocity);
    });
  }

  #touchParked(body: Body, heft: Heft, onHeld: (contact: ParkedContact) => void = () => undefined): void {
    const { city, brokenProps, traffic: street, news } = this.#scene;
    city.parked.forEachNear(body.x, body.z, COLLISION_REACH_M, (parked) => {
      if (brokenProps.has(parked.id)) return;
      const contact = touchParked(body, heft, parked);
      if (contact && !contact.knocksLoose) onHeld(contact);
      if (!contact?.knocksLoose) return;
      brokenProps.add(parked.id);
      news.tell({ type: "unpark", propId: parked.id });
      street.knockLoose(parked);
    });
  }

  #collideWithTraffic(racer: Driver, car: TrafficDriver): void {
    const velocity = velocityOf(racer.vehicle);
    const impact = collideBodies(racer.vehicle, this.#ramHeft(racer, ram.traffic), car, { mass: car.mass, steadiness: 0 });
    if (!impact) return;
    this.#scene.seats[racer.id]?.nearMisses.touch(car.id);
    if (this.#throwTraffic(car, impact, racer)) this.#creditWreck(car, racer.id, false);
    const isKnockedIn = impact.speed >= takedown.knockedTrafficSpeed && this.#takedowns.isKnocked(racer);
    if (isKnockedIn && this.canWreck(racer)) return this.#wreck(racer, impact, velocity);
    const isBroken = this.#hurt(racer, impact, velocity, damageFromHit(impact.speed, "car"));
    if (!isBroken && impact.speed > rules.scrapeMinSpeed) this.#reportImpact(racer, impact, velocity);
  }

  #pileUp(wreck: TrafficDriver): void {
    for (const car of this.#scene.traffic.near(wreck, COLLISION_REACH_M)) {
      if (car === wreck) continue;
      const impact = collideBodies(wreck, { mass: wreck.mass, steadiness: 0 }, car, { mass: car.mass, steadiness: 0 });
      if (impact) this.#throwInto(wreck, car, impact);
    }
  }

  #runInto(car: TrafficDriver): void {
    for (const wreck of this.#scene.traffic.near(car, COLLISION_REACH_M)) {
      if (!wreck.isWrecked || car.isWrecked) continue;
      const impact = collideBodies(car, { mass: car.mass, steadiness: 0 }, wreck, { mass: wreck.mass, steadiness: 0 });
      if (!impact) continue;
      this.#throwInto(wreck, car, impact);
      this.#throwTraffic(wreck, impact);
    }
  }

  #bumpInto(car: TrafficDriver): void {
    if (car.reaction?.mood === "freeze") return;
    for (const other of this.#scene.traffic.near(car, COLLISION_REACH_M)) {
      if (other === car || car.isWrecked) continue;
      const impact = collideBodies(car, { mass: car.mass, steadiness: 0 }, other, { mass: other.mass, steadiness: 0 });
      if (!impact) continue;
      const hit = { ...impact, speed: Math.max(impact.speed, horns.panic.hitSpeed) };
      this.#throwInto(other, car, hit);
      this.#throwTraffic(other, hit);
    }
  }

  #throwInto(wreck: TrafficDriver, car: TrafficDriver, impact: Impact): void {
    const isNew = !car.isWrecked;
    if (this.#throwTraffic(car, impact) && isNew && wreck.wreckedBy !== undefined) this.#creditWreck(car, wreck.wreckedBy, true);
  }

  #throwTraffic(car: TrafficDriver, impact: Impact, racer?: Driver): boolean {
    if (impact.speed <= WRECK_SPEED || !car.wreck(impact.speed)) return false;
    const { news } = this.#scene;
    news.tell({
      type: "traffic-hit",
      carId: car.id,
      racerId: racer?.id,
      at: { x: impact.x, y: impact.y, z: impact.z },
      velocity: velocityOf(car),
      severity: Math.min(1, impact.speed / rules.crashFullSpeed),
      isPlayer: racer?.isPlayer ?? false,
    });
    return true;
  }

  #creditWreck(car: TrafficDriver, racerId: number, isPileUp: boolean): void {
    car.wreckedBy = racerId;
    const { news, seats } = this.#scene;
    const ramming = car.wasParked ? undefined : seats[racerId]?.ram(car.id, isPileUp);
    if (ramming) news.tell(ramming, racerId);
  }

  #ramHeft({ car, isPlayer }: Driver, { weight, steadiness }: Weighting): Heft {
    if (isPlayer && !this.#scene.rules.bouncesOffCars) return UNSTOPPABLE;
    return { mass: car.spec.massKg * weight, steadiness };
  }
}

function describeImpact({ id, isPlayer }: Driver, { x, y, z }: Impact) {
  return { racerId: id, at: { x, y, z }, isPlayer };
}

function velocityOf({ vx, vz }: Pick<VehicleState, "vx" | "vz">): Point {
  return { x: vx, z: vz };
}
