import derby from "../../config/derby.json";
import duels from "../../config/duels.json";
import horns from "../../config/horns.json";
import physics from "../../config/physics.json";
import race from "../../config/race.json";
import pace from "../../config/rivals.json";
import rules from "../../config/scoring.json";
import traffic from "../../config/traffic.json";
import { wrapRouteS } from "../course/planner";
import type { RaceSetup, Route } from "../course/types";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { BuildingIndex } from "../world/building-index";
import type { City, PlacedBuilding, Wall } from "../world/city";
import { canDriveUnder } from "../world/walls";
import { Autopilot, planSpeeds, type SpeedPlan } from "./autopilot";
import { findCar, rivals, tuneCar } from "./cars";
import { CleanRun } from "./clean-run";
import { closureWalls } from "./closures";
import { collideBodies, collideWithWalls, firstRams, type Heft, type Impact, type WallImpact } from "./collision";
import { Driver } from "./driver";
import { Horn, signalFor } from "./horn";
import { LeanWatch } from "./lean-watch";
import { NearMissWatch } from "./near-miss";
import { OpenCourse, type Place } from "./open-course";
import { FreeProgress, OpenProgress } from "./open-progress";
import { Progress, type CourseProgress } from "./progress";
import { RoadHold } from "./road-hold";
import { RoadLocator } from "./road-locator";
import { Roaming } from "./roaming";
import { StyleChain } from "./style-chain";
import { TakedownWatch } from "./takedowns";
import { Traffic } from "./traffic";
import type { TrafficDriver } from "./traffic-driver";
import type { Call } from "./traffic-manners";
import type { DriveInput, RaceEvent, RacePhase, ScoredRaceView, TrafficCar, VehicleState } from "./types";
import { NO_INPUT } from "./vehicle";

export type RaceOptions = {
  city: City;
  route: Route;
  rivalRoutes?: readonly Route[];
  setup: RaceSetup;
  closedEdges: ReadonlySet<number>;
  playerName: string;
};

type Weighting = { weight: number; steadiness: number };

const GRID_ROW_M = 7.5;
const GRID_FRONT_M = 5;
const RESPAWN_BACK_M = 4;
const CAR_REACH_M = 2.3;
const COLLISION_REACH_M = 6;
const DRAFT_REACH_M = 60;
const NEAR_MISS_REACH_M = 30;
const WRECK_SPEED = 3.5;
const PLAYER_SKILL = 0.95;
const UNSTOPPABLE: Heft = { mass: Infinity, steadiness: 1 };
const { ram } = physics.collision;
const { takedown } = duels;
const ROOF_CHECK_STEPS = 12;
const CAR_HEIGHT_M = 1.3;

export class Race implements ScoredRaceView {
  phase: RacePhase = "countdown";
  time = 0;
  worldTime = 0;
  canWreck = true;
  bouncesOffCars = true;
  readonly racers: Driver[];
  readonly brokenProps = new Set<number>();
  readonly style: StyleChain;
  readonly #options: RaceOptions;
  readonly #plans = new Map<Route, SpeedPlan>();
  readonly #locator: RoadLocator;
  readonly #openCourse?: OpenCourse;
  readonly #traffic: Traffic;
  readonly #closures: SpatialGrid<Wall>;
  readonly #buildings: BuildingIndex<PlacedBuilding>;
  readonly #nearMisses = new NearMissWatch();
  readonly #takedowns = new TakedownWatch();
  readonly #leaning = new LeanWatch();
  readonly #horn: Horn;
  readonly #cleanRun = new CleanRun();
  readonly #rammed = new Set<number>();
  #events: RaceEvent[] = [];
  #heard = 0;
  #countdown = race.countdownSeconds;
  #leftover = 0;
  #steps = 0;

  constructor(options: RaceOptions) {
    this.#options = options;
    this.#locator = new RoadLocator(options.city);
    const { isOpen, isFree, isDerby } = options.route;
    if (isOpen && !isFree) this.#openCourse = new OpenCourse(options.city, options.route, options.closedEdges);
    this.style = new StyleChain(isDerby);
    this.#closures = closureWalls(options.city, options.closedEdges);
    this.#buildings = new BuildingIndex(options.city.buildings);
    this.racers = this.#lineUp();
    this.#horn = new Horn(signalFor(options.setup));
    this.#traffic = new Traffic(options.city, options.setup.traffic, options.closedEdges, this.player.vehicle);
    if (isFree && !isDerby) this.phase = "racing";
    else this.#events.push({ type: "count", secondsLeft: this.#countdown });
    this.#rankRacers();
  }

  get player(): Driver {
    return this.racers[0];
  }

  get cleanRun(): number {
    return this.#cleanRun.share;
  }

  get traffic(): readonly TrafficCar[] {
    return this.#traffic.cars;
  }

  update(dt: number, input: DriveInput): RaceEvent[] {
    this.#leftover = Math.min(this.#leftover + dt, physics.stepSeconds * physics.maxStepsPerFrame);
    while (this.#leftover >= physics.stepSeconds) {
      this.#leftover -= physics.stepSeconds;
      this.#step(physics.stepSeconds, input);
    }
    this.#rankRacers();
    const events = this.#events;
    this.#events = [];
    this.#heard = 0;
    return events;
  }

  demoInput(dt: number): DriveInput {
    if (this.phase === "racing") this.#rescueWhenStuck(this.player, dt);
    return this.#autopilotInput(this.player, 1, dt);
  }

  stopPlayer(): void {
    if (this.phase === "finished") return;
    this.player.finishTime = this.time;
    this.phase = "finished";
    if (this.#options.route.isDerby) this.#events.push(...this.style.finish());
  }

  respawnPlayer(): void {
    if (this.phase === "racing") this.#respawn(this.player);
  }

  #step(dt: number, input: DriveInput): void {
    this.worldTime += dt;
    this.#sound(input);
    this.#traffic.update(dt, this.worldTime, this.player.vehicle, this.racers.map((racer) => racer.vehicle), this.#call);
    for (const { id, x, y, z } of this.#traffic.takeAnswers()) this.#events.push({ type: "honk-back", carId: id, at: { x, y, z } });
    if (this.phase === "countdown") {
      this.#countDown(dt);
      return;
    }
    this.time += dt;
    this.#takedowns.tick(dt);
    const leaner = this.#leaning.update(this.player, this.racers.slice(1), dt);
    if (leaner !== undefined) this.#events.push({ type: "horn", racerId: leaner });
    for (const racer of this.racers) {
      const parts = Math.max(1, Math.ceil((racer.car.speed * dt) / physics.collision.maxTravelM));
      for (let i = 0; i < parts; i++) this.#stepRacer(racer, racer.isPlayer ? input : undefined, dt / parts);
    }
    this.#collideCars();
    this.#draft(dt);
    if (this.#steps++ % ROOF_CHECK_STEPS === 0) this.#removeFromBuildings();
    this.#watchNearMisses(dt);
    this.#payForDriving(dt);
    this.#keepStyle(dt);
  }

  get #call(): Call | undefined {
    const { isSounding, rules, blasts } = this.#horn;
    return isSounding && this.phase !== "countdown" ? { from: this.player.vehicle, rules, blast: blasts } : undefined;
  }

  #sound({ horn }: DriveInput): void {
    this.#horn.press(horn && this.phase !== "finished" && !this.player.isWrecked);
    this.player.vehicle.isSounding = this.#horn.isSounding && this.phase !== "finished";
  }

  #payForDriving(dt: number): void {
    const { car, courseAlert, isWrecked } = this.player;
    this.#cleanRun.hear(this.#events.slice(this.#heard));
    if (this.phase !== "racing" || isWrecked || this.#options.route.isDerby) return;
    car.addBoost(courseAlert ? -this.#cleanRun.forfeit(dt) : this.#cleanRun.earn(car.speed, dt));
  }

  #keepStyle(dt: number): void {
    const { slipstream, airTime } = this.player.vehicle;
    const isBusy = this.player.driftScore > rules.minDriftScore || airTime > rules.minAirSeconds || slipstream > 0;
    const news = [...this.style.hear(this.#events.slice(this.#heard)), ...this.style.tick(dt, isBusy)];
    for (const event of news) if (event.type === "chain-end") this.player.car.addBoost(event.boost);
    this.#events.push(...news);
    this.#heard = this.#events.length;
  }

  #draft(dt: number): void {
    for (const racer of this.racers) {
      if (racer.isWrecked) continue;
      const rivals = this.racers.filter((other) => other !== racer && !other.isWrecked).map((other) => other.vehicle);
      racer.draft(racer.isPlayer ? [...rivals, ...this.#traffic.near(racer.vehicle, DRAFT_REACH_M)] : rivals, dt, this.#events);
    }
  }

  #countDown(dt: number): void {
    const before = Math.ceil(this.#countdown);
    this.#countdown -= dt;
    const after = Math.ceil(this.#countdown);
    if (after === before) return;
    if (after > 0) {
      this.#events.push({ type: "count", secondsLeft: after });
      return;
    }
    this.phase = "racing";
    this.#events.push({ type: "go" });
  }

  #stepRacer(racer: Driver, input: DriveInput | undefined, dt: number): void {
    const { city } = this.#options;
    if (racer.isWrecked) this.#tumble(racer, dt);
    else racer.drive(this.#inputFor(racer, input, dt), city, dt, this.#events);
    for (const walls of [city.walls, this.#closures]) {
      const velocity = velocityOf(racer.vehicle);
      this.#hitWall(racer, collideWithWalls(racer.vehicle, walls), velocity);
    }
    this.#breakProps(racer);
    this.#followCourse(racer, dt);
    const { x, z, y } = racer.vehicle;
    if (city.ground.isWater(x, z, y, city.landscape.hasCoastline)) this.#sink(racer);
    if (racer.isPlayer || racer.finishTime !== undefined) return;
    racer.car.addBoost(rules.rivalBoostPerSecond * dt);
    this.#rescueWhenStuck(racer, dt);
  }

  #removeFromBuildings(): void {
    for (const racer of this.racers) {
      if (racer.isWrecked || racer.finishTime !== undefined || !this.#isInBuilding(racer.vehicle)) continue;
      if (this.#canWreck(racer)) this.#wreck(racer, { ...racer.vehicle, speed: racer.car.speed }, velocityOf(racer.vehicle));
      else this.#respawn(racer);
    }
  }

  #isInBuilding({ x, y, z }: VehicleState): boolean {
    return this.#buildings.allAt({ x, z }).some((building) => {
      return !canDriveUnder(building) && y < building.topY && y + CAR_HEIGHT_M > building.baseY;
    });
  }

  #wreck(racer: Driver, impact: Impact, velocity: Point): void {
    racer.wreck(impact.speed);
    this.#reportWreck(racer, impact, velocity);
  }

  #reportWreck(racer: Driver, impact: Impact, velocity: Point): void {
    this.#events.push({ type: "crash", severity: 1, isWreck: true, velocity, ...describeImpact(racer, impact) });
    this.#creditTakedown(racer);
  }

  #creditTakedown(victim: Driver): void {
    const credit = this.#takedowns.claim(victim);
    if (!credit) return;
    this.#events.push(credit);
    if (credit.isByPlayer) this.player.car.addBoost(takedown.boost);
  }

  #canWreck(racer: Driver): boolean {
    if (racer.isWrecked || racer.finishTime !== undefined) return false;
    if (racer.isPlayer) return this.canWreck && !this.#takedowns.isPlayerSafe;
    return this.canWreck || this.#takedowns.isKnocked(racer);
  }

  #sink(racer: Driver): void {
    if (racer.finishTime === undefined) this.#creditTakedown(racer);
    this.#respawn(racer);
  }

  #tumble(racer: Driver, dt: number): void {
    const isOver = racer.tumble(this.#options.city, dt);
    if (isOver && racer.finishTime === undefined) this.#respawn(racer);
  }

  #rescueWhenStuck(racer: Driver, dt: number): void {
    racer.noteStuck(racer.progress.distanceFromRoute > pace.lostDistanceM, dt);
    if (racer.stuckFor > pace.stuckSeconds) this.#moveAlongRoute(racer, racer.rescueDistance());
  }

  #inputFor(racer: Driver, input: DriveInput | undefined, dt: number): DriveInput {
    if (racer.finishTime !== undefined) return this.#coastToStop(racer, dt);
    if (input) return input;
    return this.#autopilotInput(racer, this.#paceFactor(racer), dt);
  }

  #coastToStop(racer: Driver, dt: number): DriveInput {
    if (racer.car.speed < 1) return NO_INPUT;
    const { steer } = this.#autopilotInput(racer, 1, dt);
    return { ...NO_INPUT, steer: this.#options.route.isCircuit ? steer : 0, brake: 0.45 };
  }

  #autopilotInput(racer: Driver, paceFactor: number, dt: number): DriveInput {
    const others = this.racers.filter((other) => other !== racer).map((other) => other.vehicle);
    const obstacles = [...others, ...this.#traffic.near(racer.vehicle, racer.autopilot.scanRange(racer.car))];
    const lean = racer.isPlayer ? undefined : this.#leaning.leanOf(racer, this.player);
    const around = { routeS: racer.progress.routeS, halfWidth: racer.roadHalfWidth, obstacles, paceFactor, lean };
    return racer.autopilot.decide(racer.car, around, dt);
  }

  #paceFactor(racer: Driver): number {
    const { fullAtM, gain, ease } = pace.catchUp;
    const behind = Math.max(-1, Math.min(1, (this.player.travelled - racer.travelled) / fullAtM));
    return 1 + behind * (behind > 0 ? gain : ease);
  }

  #followCourse(racer: Driver, dt: number): void {
    const alertBefore = racer.courseAlert;
    const { gate, lapFinished, raceFinished } = racer.progress.update(racer.vehicle, dt);
    const { courseAlert: alert, nextGate } = racer;
    if (racer.isPlayer && alert && alert !== alertBefore) this.#events.push({ type: "course-alert", alert, nextGate });
    if (gate && racer.isPlayer) {
      racer.car.addBoost(rules.checkpointBoost);
      this.#events.push({ type: "gate", ...gate });
    }
    if (lapFinished) {
      const seconds = this.time - racer.lapTimes.reduce((total, lap) => total + lap, 0);
      racer.lapTimes.push(seconds);
      if (racer.isPlayer && !raceFinished) this.#events.push({ type: "lap", lap: racer.lapTimes.length, seconds });
    }
    if (!raceFinished) return;
    racer.finishTime = this.time;
    this.#rankRacers();
    const { id: racerId, place, isPlayer } = racer;
    this.#events.push({ type: "finish", racerId, place, seconds: this.time, isPlayer });
    if (isPlayer) this.phase = "finished";
  }

  #hitWall(racer: Driver, impact: WallImpact | undefined, velocity: Point): void {
    if (!impact || impact.speed < rules.scrapeMinSpeed) return;
    const { minSpeed, minDirectness } = this.#takedowns.isKnocked(racer) ? takedown.knockedWall : physics.wreck;
    const isHardHit = impact.speed >= minSpeed && impact.directness >= minDirectness;
    if (isHardHit && this.#canWreck(racer)) this.#wreck(racer, impact, velocity);
    else this.#reportImpact(racer, impact, velocity);
  }

  #reportImpact(racer: Driver, impact: Impact, velocity: Point): void {
    const { speed } = impact;
    const shared = describeImpact(racer, impact);
    if (speed < physics.collision.crashSpeed) {
      this.#events.push({ type: "scrape", ...shared });
      return;
    }
    racer.loseDrift();
    if (racer.sinceCrash < rules.crashQuietSeconds) return;
    racer.sinceCrash = 0;
    this.#events.push({ type: "crash", severity: Math.min(1, speed / rules.crashFullSpeed), isWreck: false, velocity, ...shared });
  }

  #breakProps(racer: Driver): void {
    const { state } = racer.car;
    this.#options.city.props.forEachNear(state.x, state.z, CAR_REACH_M, (prop) => {
      if (this.brokenProps.has(prop.id) || state.y > prop.y + 2.5) return;
      const dx = prop.x - state.x;
      const dz = prop.z - state.z;
      const ahead = dx * Math.sin(state.heading) - dz * Math.cos(state.heading);
      const side = dx * Math.cos(state.heading) + dz * Math.sin(state.heading);
      if (Math.abs(ahead) > CAR_REACH_M || Math.abs(side) > physics.collision.bodyRadius + prop.radius) return;
      this.brokenProps.add(prop.id);
      this.#events.push({ type: "prop", propId: prop.id, at: { x: prop.x, y: prop.y + 0.5, z: prop.z }, speed: racer.car.speed });
      state.vx *= physics.collision.propSpeedKept;
      state.vz *= physics.collision.propSpeedKept;
    });
  }

  #collideCars(): void {
    this.racers.forEach((racer, i) => {
      for (const other of this.racers.slice(i + 1)) this.#collideRacers(racer, other);
      for (const car of this.#traffic.near(racer.vehicle, COLLISION_REACH_M)) this.#collideWithTraffic(racer, car);
    });
    for (const car of this.#traffic.wrecks) if (car.speed > traffic.wreck.pileUpSpeed) this.#pileUp(car);
    for (const car of this.#traffic.frightened) this.#bumpInto(car);
  }

  #collideRacers(first: Driver, second: Driver): void {
    if (first.isWrecked || second.isWrecked) {
      if (first.isWrecked) this.#clipWreck(second, first);
      else this.#clipWreck(first, second);
      return;
    }
    const { dirX, dirZ } = second.route.line.at(wrapRouteS(second.route, second.progress.routeS));
    const isFirst = firstRams(first.vehicle, second.vehicle, { x: dirX, z: dirZ });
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
    this.#reportImpact(first, impact, first === rammer ? rammerBefore : rammedBefore);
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
    if (impact && impact.speed > rules.scrapeMinSpeed) this.#reportImpact(racer, impact, velocity);
  }

  #collideWithTraffic(racer: Driver, car: TrafficDriver): void {
    const velocity = velocityOf(racer.vehicle);
    const impact = collideBodies(racer.vehicle, this.#ramHeft(racer, ram.traffic), car, { mass: car.mass, steadiness: 0 });
    if (!impact) return;
    if (racer.isPlayer) this.#nearMisses.touch(car.id);
    this.#throwTraffic(car, impact, racer);
    const isKnockedIn = impact.speed >= takedown.knockedTrafficSpeed && this.#takedowns.isKnocked(racer);
    if (isKnockedIn && this.#canWreck(racer)) this.#wreck(racer, impact, velocity);
    else if (impact.speed > rules.scrapeMinSpeed) this.#reportImpact(racer, impact, velocity);
  }

  #pileUp(wreck: TrafficDriver): void {
    for (const car of this.#traffic.near(wreck, COLLISION_REACH_M)) {
      if (car === wreck) continue;
      const impact = collideBodies(wreck, { mass: wreck.mass, steadiness: 0 }, car, { mass: car.mass, steadiness: 0 });
      if (impact) this.#throwTraffic(car, impact);
    }
  }

  #bumpInto(car: TrafficDriver): void {
    if (car.reaction?.mood === "freeze") return;
    for (const other of this.#traffic.near(car, COLLISION_REACH_M)) {
      if (other === car || car.isWrecked) continue;
      const impact = collideBodies(car, { mass: car.mass, steadiness: 0 }, other, { mass: other.mass, steadiness: 0 });
      if (!impact) continue;
      const hit = { ...impact, speed: Math.max(impact.speed, horns.panic.hitSpeed) };
      for (const each of [car, other]) this.#throwTraffic(each, hit);
    }
  }

  #throwTraffic(car: TrafficDriver, impact: Impact, racer?: Driver): void {
    if (impact.speed <= WRECK_SPEED || !car.wreck(impact.speed)) return;
    this.#events.push({
      type: "traffic-hit",
      carId: car.id,
      racerId: racer?.id,
      at: { x: impact.x, y: impact.y, z: impact.z },
      velocity: velocityOf(car),
      severity: Math.min(1, impact.speed / rules.crashFullSpeed),
      isPlayer: racer?.isPlayer ?? false,
    });
    if (racer?.isPlayer && this.#options.route.isDerby) this.#countRam(car);
  }

  #countRam({ id }: TrafficDriver): void {
    if (this.phase !== "racing" || this.#rammed.has(id)) return;
    this.#rammed.add(id);
    this.player.car.addBoost(derby.ram.boost);
    this.#events.push({ type: "ram", count: this.#rammed.size });
  }

  #ramHeft({ car, isPlayer }: Driver, { weight, steadiness }: Weighting): Heft {
    if (isPlayer && !this.bouncesOffCars) return UNSTOPPABLE;
    return { mass: car.spec.massKg * weight, steadiness };
  }

  #watchNearMisses(dt: number): void {
    const count = this.#nearMisses.update(this.player.car, this.#traffic.near(this.player.vehicle, NEAR_MISS_REACH_M), dt);
    if (count > 0 && this.phase === "racing") this.#events.push({ type: "near-miss", count });
  }

  #respawn(racer: Driver): void {
    const place = racer.progress.respawnPlace();
    if (place) this.#moveTo(racer, place);
    else this.#moveAlongRoute(racer, 0);
  }

  #moveAlongRoute(racer: Driver, ahead: number): void {
    this.#moveTo(racer, this.#placeOnRoute(racer.route, racer.progress.routeS - RESPAWN_BACK_M + ahead, 0));
  }

  #moveTo(racer: Driver, place: Place): void {
    racer.moveTo(place, this.#options.city);
    this.#events.push({ type: "respawn", racerId: racer.id, isPlayer: racer.isPlayer });
  }

  #placeOnRoute(route: Route, s: number, side: number): Place {
    const { x, z, dirX, dirZ } = route.line.offsetAt(wrapRouteS(route, s), side);
    return { x, z, y: this.#locator.heightOnRoute({ x, z }, route.edgeIds) ?? Infinity, heading: Math.atan2(dirX, -dirZ) };
  }

  #planFor(route: Route): SpeedPlan {
    const known = this.#plans.get(route);
    if (known) return known;
    const plan = planSpeeds(route, (point) => this.#locator.heightOnRoute(point, route.edgeIds) ?? 0, race.speedClasses[this.#options.setup.speed]);
    this.#plans.set(route, plan);
    return plan;
  }

  #trackProgress(route: Route, s: number, isPlayer: boolean, start: VehicleState): CourseProgress {
    const { city, closedEdges } = this.#options;
    if (route.isFree) return new Roaming({ network: city.network, locator: this.#locator, closedEdges }, wrapRouteS(route, s), start);
    const guide = new Progress(route.isRush ? withoutCorners(route) : route, s);
    if (!this.#openCourse) return guide;
    if (isPlayer) return new FreeProgress(this.#openCourse, guide, start);
    return new OpenProgress(this.#openCourse, guide, start, new Set(route.edgeIds));
  }

  #lineUp(): Driver[] {
    const { setup, playerName, route: main, rivalRoutes = [] } = this.#options;
    const player = findCar(setup.carId);
    const field = [
      { name: playerName, carId: player.id, paint: player.paint, skill: PLAYER_SKILL, leans: false },
      ...rivals.slice(0, main.isFree ? 0 : setup.rivals),
    ];
    const laneOffset = Math.min(2.4, Math.max(1.2, main.gates[0].halfWidth / 2 - 0.6));
    return field.map(({ name, carId, paint, skill, leans }, id) => {
      const slot = id === 0 ? field.length - 1 : id - 1;
      const side = field.length === 1 ? 0 : slot % 2 === 0 ? -laneOffset : laneOffset;
      const route = (id > 0 && rivalRoutes[id - 1]) || main;
      const s = route.startS - GRID_FRONT_M - Math.floor(slot / 2) * GRID_ROW_M - (slot % 2) * 2;
      const isPlayer = id === 0;
      const place = this.#startPlace(route, s, side);
      const autopilot = new Autopilot(route, this.#planFor(route), skill, side * 0.6);
      const trackProgress = (start: VehicleState) => this.#trackProgress(route, s, isPlayer, start);
      const roadHold = isPlayer ? new RoadHold(this.#locator) : undefined;
      const spec = tuneCar(findCar(carId), setup.speed);
      return new Driver({ id, name, isPlayer, leans, spec, paint, place, route, autopilot, trackProgress, roadHold }, this.#options.city);
    });
  }

  #startPlace(route: Route, s: number, side: number): Place {
    const beside = this.#placeOnRoute(route, s, side);
    const isClear = this.#buildings.gapFrom(beside, CAR_REACH_M) >= CAR_REACH_M && !this.#buildings.at(beside);
    return isClear ? beside : this.#placeOnRoute(route, s, 0);
  }

  #rankRacers(): void {
    const order = [...this.racers].sort((a, b) => {
      if (a.finishTime !== undefined || b.finishTime !== undefined) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
      return b.travelled - a.travelled;
    });
    order.forEach((racer, i) => (racer.place = i + 1));
  }
}

function withoutCorners(route: Route): Route {
  return { ...route, gates: [route.gates[0], route.gates[route.gates.length - 1]] };
}

function describeImpact({ id, isPlayer }: Driver, { x, y, z }: Impact) {
  return { racerId: id, at: { x, y, z }, isPlayer };
}

function velocityOf({ vx, vz }: Pick<VehicleState, "vx" | "vz">): Point {
  return { x: vx, z: vz };
}
