import physics from "../../config/physics.json";
import race from "../../config/race.json";
import pace from "../../config/rivals.json";
import rules from "../../config/scoring.json";
import type { RaceSetup, Route } from "../course/types";
import { BuildingIndex } from "../world/building-index";
import type { City, PlacedBuilding } from "../world/city";
import { canDriveUnder } from "../world/walls";
import { closureWalls } from "./closures";
import { travelParts } from "./collision";
import { Contacts } from "./contacts";
import type { Driver } from "./driver";
import { signalFor } from "./horn";
import type { Lean } from "./lean-watch";
import { News } from "./news";
import type { Place } from "./open-course";
import { Seat } from "./seat";
import { StartingGrid, type Entrant } from "./starting-grid";
import type { StyleChain } from "./style-chain";
import { Traffic } from "./traffic";
import type { DriveInput, RaceEvent, RacePhase, ScoredRaceView, TrafficCar, VehicleState } from "./types";
import { NO_INPUT } from "./vehicle";

export type RaceOptions = {
  city: City;
  route: Route;
  rivalRoutes?: readonly Route[];
  setup: RaceSetup;
  closedEdges: ReadonlySet<number>;
  playerName: string;
  guests?: readonly Entrant[];
};
export type SeatInputs = readonly (DriveInput | undefined)[];

const RESPAWN_BACK_M = 4;
const DRAFT_REACH_M = 60;
const NEAR_MISS_REACH_M = 30;
const ROOF_CHECK_STEPS = 12;
const CAR_HEIGHT_M = 1.3;

export class Race implements ScoredRaceView {
  phase: RacePhase = "countdown";
  time = 0;
  worldTime = 0;
  canWreck = true;
  bouncesOffCars = true;
  takesDamage = false;
  readonly racers: Driver[];
  readonly seats: readonly Seat[];
  readonly brokenProps = new Set<number>();
  readonly news = new News();
  readonly #options: RaceOptions;
  readonly #grid: StartingGrid;
  readonly #traffic: Traffic;
  readonly #contacts: Contacts;
  readonly #buildings: BuildingIndex<PlacedBuilding>;
  #countdown = race.countdownSeconds;
  #leftover = 0;
  #steps = 0;

  constructor(options: RaceOptions) {
    const { city, route, setup, closedEdges, playerName, guests = [] } = options;
    this.#options = options;
    this.#buildings = new BuildingIndex(city.buildings);
    this.#grid = new StartingGrid(options, this.#buildings);
    const players = [{ name: playerName, carId: setup.carId, horn: setup.horn }, ...guests];
    this.racers = this.#grid.lineUp(players);
    this.seats = players.map((player, id) => new Seat(this.racers[id], signalFor(player), route.isDerby ?? false));
    this.#traffic = new Traffic(city, setup.traffic, closedEdges, this.#viewers);
    this.#contacts = new Contacts({
      city,
      closures: closureWalls(city, closedEdges),
      racers: this.racers,
      seats: this.seats,
      traffic: this.#traffic,
      brokenProps: this.brokenProps,
      news: this.news,
      rules: this,
    });
    if (route.isFree && !route.isDerby) this.phase = "racing";
    else this.news.tell({ type: "count", secondsLeft: this.#countdown });
    this.rankRacers();
  }

  get player(): Driver {
    return this.racers[0];
  }

  get style(): StyleChain {
    return this.seats[0].style;
  }

  get cleanRun(): number {
    return this.seats[0].cleanRun;
  }

  get traffic(): readonly TrafficCar[] {
    return this.#traffic.cars;
  }

  get secondsToGo(): number {
    return Math.max(0, this.#countdown);
  }

  update(dt: number, input: DriveInput): RaceEvent[] {
    this.#leftover = Math.min(this.#leftover + dt, physics.stepSeconds * physics.maxStepsPerFrame);
    while (this.#leftover >= physics.stepSeconds) {
      this.#leftover -= physics.stepSeconds;
      this.step([input]);
    }
    this.rankRacers();
    const events = this.news.readFor(this.player.id);
    this.news.clear();
    return events;
  }

  step(inputs: SeatInputs, dt = physics.stepSeconds): void {
    this.worldTime += dt;
    for (const seat of this.seats) seat.sound(inputs[seat.driver.id]?.horn ?? false);
    this.#moveTraffic(dt);
    if (this.phase === "countdown") {
      this.#countDown(dt);
      return;
    }
    this.time += dt;
    this.#contacts.tick(dt);
    this.#leanOnPlayers(dt);
    for (const racer of this.racers) {
      const parts = travelParts(racer.car.speed, dt);
      for (let i = 0; i < parts; i++) this.#stepRacer(racer, racer.isPlayer ? inputs[racer.id] : undefined, dt / parts);
    }
    this.#contacts.collideCars();
    this.#draft(dt);
    if (this.#steps++ % ROOF_CHECK_STEPS === 0) this.#removeFromBuildings();
    this.#watchNearMisses(dt);
    this.#rewardPlayers(dt);
  }

  rankRacers(): void {
    const { isRush, isDerby } = this.#options.route;
    if (isRush || isDerby) return this.#rankByScore();
    const order = [...this.racers].sort((a, b) => {
      if (a.finishTime !== undefined || b.finishTime !== undefined) return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity);
      return b.travelled - a.travelled;
    });
    order.forEach((racer, i) => (racer.place = i + 1));
  }

  demoInput(dt: number): DriveInput {
    if (this.phase === "racing") this.#rescueWhenStuck(this.player, dt);
    return this.#autopilotInput(this.player, 1, dt);
  }

  stopPlayer(id = 0): void {
    const { driver, style, isDone } = this.seats[id];
    if (isDone) return;
    driver.finishTime = this.time;
    if (this.#options.route.isDerby) for (const event of style.finish()) this.news.tell(event, id);
    this.#endWhenAllAreDone();
  }

  respawnPlayer(id = 0): void {
    const racer = this.racers[id];
    if (this.phase === "racing" && racer.finishTime === undefined) this.#respawn(racer);
  }

  get #viewers(): VehicleState[] {
    return this.seats.map(({ driver }) => driver.vehicle);
  }

  #moveTraffic(dt: number): void {
    const vehicles = this.racers.map((racer) => racer.vehicle);
    const calls = this.phase === "countdown" ? [] : this.seats.map((seat) => seat.call(this.seats.length)).filter((call) => call !== undefined);
    this.#traffic.update(dt, this.worldTime, this.#viewers, vehicles, calls);
    for (const { id, x, y, z } of this.#traffic.takeAnswers()) this.news.tell({ type: "honk-back", carId: id, at: { x, y, z } });
  }

  #leanOnPlayers(dt: number): void {
    const rivals = this.racers.slice(this.seats.length);
    for (const { leaning, driver } of this.seats) {
      const leaner = leaning.update(driver, rivals, dt);
      if (leaner !== undefined) this.news.tell({ type: "horn", racerId: leaner });
    }
  }

  #rewardPlayers(dt: number): void {
    const latest = this.seats.map(({ driver }) => this.news.latestFor(driver.id));
    this.seats.forEach((seat, i) => seat.payForDriving(latest[i], dt));
    this.seats.forEach((seat, i) => {
      for (const event of seat.keepStyle(latest[i], dt)) this.news.tell(event, seat.driver.id);
    });
    this.news.markHeard();
  }

  #draft(dt: number): void {
    for (const racer of this.racers) {
      if (racer.isWrecked) continue;
      const others = this.racers.filter((other) => other !== racer && !other.isWrecked).map((other) => other.vehicle);
      const leaders = racer.isPlayer ? [...others, ...this.#traffic.near(racer.vehicle, DRAFT_REACH_M)] : others;
      this.#gather(racer, (events) => racer.draft(leaders, dt, events));
    }
  }

  #gather(racer: Driver, act: (events: RaceEvent[]) => void): void {
    const events: RaceEvent[] = [];
    act(events);
    for (const event of events) this.news.tell(event, racer.id);
  }

  #countDown(dt: number): void {
    const before = Math.ceil(this.#countdown);
    this.#countdown -= dt;
    const after = Math.ceil(this.#countdown);
    if (after === before) return;
    if (after > 0) {
      this.news.tell({ type: "count", secondsLeft: after });
      return;
    }
    this.phase = "racing";
    this.news.tell({ type: "go" });
  }

  #stepRacer(racer: Driver, input: DriveInput | undefined, dt: number): void {
    const { city } = this.#options;
    if (racer.isWrecked) this.#tumble(racer, dt);
    else this.#gather(racer, (events) => racer.drive(this.#inputFor(racer, input, dt), city, dt, events));
    this.#contacts.hitWalls(racer);
    this.#contacts.breakProps(racer);
    this.#followCourse(racer, dt);
    const { x, z, y } = racer.vehicle;
    if (city.ground.isWater(x, z, y, city.landscape.hasCoastline)) this.#sink(racer);
    if (input || racer.finishTime !== undefined) return;
    racer.car.addBoost(rules.rivalBoostPerSecond * dt);
    this.#rescueWhenStuck(racer, dt);
  }

  #removeFromBuildings(): void {
    for (const racer of this.racers) {
      if (racer.isWrecked || racer.finishTime !== undefined || !this.#isInBuilding(racer.vehicle)) continue;
      if (this.#contacts.canWreck(racer)) this.#contacts.wreckInPlace(racer);
      else this.#respawn(racer);
    }
  }

  #isInBuilding({ x, y, z }: VehicleState): boolean {
    return this.#buildings.allAt({ x, z }).some((building) => {
      return !canDriveUnder(building) && y < building.topY && y + CAR_HEIGHT_M > building.baseY;
    });
  }

  #sink(racer: Driver): void {
    if (racer.finishTime === undefined) this.#contacts.creditTakedown(racer);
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
    const lean = racer.isPlayer ? undefined : this.#leanOf(racer);
    const around = { routeS: racer.progress.routeS, halfWidth: racer.roadHalfWidth, obstacles, paceFactor, lean };
    return racer.autopilot.decide(racer.car, around, dt);
  }

  #leanOf(racer: Driver): Lean | undefined {
    for (const { leaning, driver } of this.seats) {
      const lean = leaning.leanOf(racer, driver);
      if (lean) return lean;
    }
    return undefined;
  }

  #paceFactor(racer: Driver): number {
    const { fullAtM, gain, ease } = pace.catchUp;
    const gaps = this.seats.map(({ driver }) => driver.travelled - racer.travelled);
    const nearest = gaps.reduce((best, gap) => (Math.abs(gap) < Math.abs(best) ? gap : best));
    const behind = Math.max(-1, Math.min(1, nearest / fullAtM));
    return 1 + behind * (behind > 0 ? gain : ease);
  }

  #followCourse(racer: Driver, dt: number): void {
    const { id, isPlayer } = racer;
    const alertBefore = racer.courseAlert;
    const { gate, lapFinished, raceFinished } = racer.progress.update(racer.vehicle, dt);
    const { courseAlert: alert, nextGate } = racer;
    if (isPlayer && alert && alert !== alertBefore) this.news.tell({ type: "course-alert", alert, nextGate }, id);
    if (gate && isPlayer) {
      racer.car.addBoost(rules.checkpointBoost);
      this.news.tell({ type: "gate", ...gate }, id);
    }
    if (lapFinished) {
      const seconds = this.time - racer.lapTimes.reduce((total, lap) => total + lap, 0);
      racer.lapTimes.push(seconds);
      if (isPlayer && !raceFinished) this.news.tell({ type: "lap", lap: racer.lapTimes.length, seconds }, id);
    }
    if (raceFinished) this.#finish(racer);
  }

  #finish(racer: Driver): void {
    racer.finishTime = this.time;
    this.rankRacers();
    const { id: racerId, place, isPlayer } = racer;
    this.news.tell({ type: "finish", racerId, place, seconds: this.time, isPlayer });
    this.#endWhenAllAreDone();
  }

  #endWhenAllAreDone(): void {
    if (this.seats.every(({ isDone }) => isDone)) this.phase = "finished";
  }

  #rankByScore(): void {
    for (const racer of this.racers) racer.place = 1 + this.racers.filter(({ score }) => score > racer.score).length;
  }

  #watchNearMisses(dt: number): void {
    for (const { nearMisses, driver, isDone } of this.seats) {
      const count = nearMisses.update(driver.car, this.#traffic.near(driver.vehicle, NEAR_MISS_REACH_M), dt);
      if (count > 0 && !isDone) this.news.tell({ type: "near-miss", count }, driver.id);
    }
  }

  #respawn(racer: Driver): void {
    const place = racer.progress.respawnPlace();
    if (place) this.#moveTo(racer, place);
    else this.#moveAlongRoute(racer, 0);
  }

  #moveAlongRoute(racer: Driver, ahead: number): void {
    this.#moveTo(racer, this.#grid.placeOnRoute(racer.route, racer.progress.routeS - RESPAWN_BACK_M + ahead));
  }

  #moveTo(racer: Driver, place: Place): void {
    racer.moveTo(place, this.#options.city);
    this.news.tell({ type: "respawn", racerId: racer.id, isPlayer: racer.isPlayer });
  }
}
