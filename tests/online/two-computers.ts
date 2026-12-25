import { RaceHost } from "../../server/online/race-host";
import type { RaceOrder, Tick, ToServer } from "../../src/online/protocol";
import { RemoteRace } from "../../src/online/remote-race";
import { stageOf } from "../../src/replay/saved-replay";
import type { CrashRules } from "../../src/sim/contacts";
import { timedRunFor, type TimedRun } from "../../src/sim/timed-run";
import type { DriveInput, RaceEvent, VehicleState } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { HillCourse } from "../hill-race";
import type { RaceSetup } from "../../src/course/types";

type Drive = Extract<ToServer, { type: "drive" }>;
type Parcel = { at: number; open: () => void };
type Shown = { step: number; cars: Map<number, VehicleState>; events: RaceEvent[] };

const FRAME_MS = 17;
const SERVER_MS = 16;
const STEPS_PER_SECOND = 120;
export const RULES: CrashRules = { canWreck: true, bouncesOffCars: true, takesDamage: false };

export class TwoComputers {
  readonly race;
  readonly runs: readonly TimedRun[];
  readonly shown: Shown[] = [];
  readonly truth = new Map<number, VehicleState[]>();
  readonly host: RaceHost;
  client?: RemoteRace;
  pilot: (client: RemoteRace) => DriveInput = () => ({ ...NO_INPUT, throttle: 1 });
  readonly #course: HillCourse;
  readonly #order: RaceOrder;
  readonly #delayMs: number;
  readonly #rules: CrashRules;
  #parcels: Parcel[] = [];
  #now = 0;

  constructor(course: HillCourse, delayMs: number, changes: Partial<RaceSetup> = {}, rules = RULES) {
    this.#course = course;
    this.#delayMs = delayMs;
    const setup: RaceSetup = { traffic: "none", rivals: 1, carId: "comet", speed: "street", ...changes };
    this.race = course.makeRace(setup, [{ name: "Ben", carId: "arrow", horn: "classic" }]);
    Object.assign(this.race, rules);
    this.#rules = rules;
    this.runs = this.race.seats.flatMap(() => timedRunFor({ ...course, setup }) ?? []);
    this.host = new RaceHost(1, this.race, { runs: this.runs, onOver: () => undefined, now: () => this.#now });
    this.#order = this.#makeOrder(setup);
    this.host.seat(0, 0, (tick) => {
      const words = JSON.stringify(tick);
      return this.#post(() => this.#receive(JSON.parse(words) as Tick));
    });
    this.host.seat(1, 1, () => true);
    this.host.ready(0);
    this.#watch();
  }

  run(seconds: number, each: () => void = () => undefined): void {
    for (const end = this.#now + seconds * 1000; this.#now < end; this.#now++) {
      const due = this.#parcels.filter(({ at }) => at <= this.#now);
      this.#parcels = this.#parcels.filter(({ at }) => at > this.#now);
      for (const { open } of due) open();
      if (this.#now % SERVER_MS === 0) this.host.advance();
      if (this.#now % FRAME_MS === 0) this.#frame();
      each();
    }
  }

  errorsOf(id: number, fromStep = 0): number[] {
    const errors = this.shown.flatMap(({ step, cars }) => {
      const [real, seen] = [this.truth.get(step)?.[id], cars.get(id)];
      return real && seen && step >= fromStep ? [Math.hypot(real.x - seen.x, real.z - seen.z)] : [];
    });
    return errors.sort((a, b) => a - b);
  }

  #frame(): void {
    const { client } = this;
    if (!client) return;
    const events = client.frame(FRAME_MS / 1000, this.pilot(client));
    const cars = new Map(client.racers.map(({ id, vehicle }) => [id, { ...vehicle }]));
    this.shown.push({ step: Math.round(client.worldTime * STEPS_PER_SECOND), cars, events });
  }

  #receive(tick: Tick): void {
    if (this.client) return this.client.receive(tick);
    this.client = new RemoteRace(this.#order, tick, this.#course.city, (message) => {
      if (message.type === "drive") this.#post(() => this.host.drive(0, message as Drive));
      if (message.type === "respawn") this.#post(() => this.host.respawn(0));
    });
  }

  #post(open: () => void): boolean {
    this.#parcels.push({ at: this.#now + this.#delayMs, open });
    return true;
  }

  #watch(): void {
    const step = this.race.step.bind(this.race);
    let count = 0;
    this.race.step = (inputs, dt) => {
      step(inputs, dt);
      this.truth.set(++count, this.race.racers.map(({ vehicle }) => ({ ...vehicle })));
    };
  }

  #makeOrder(setup: RaceSetup): RaceOrder {
    const { city, route } = this.#course;
    const cast = this.race.racers.map(({ id, name, carId, paint }) => ({ id, name, carId, paint, horn: id < 2 ? ("classic" as const) : undefined }));
    return { race: 1, seat: 0, name: "Hill", area: city.area, stage: stageOf({ route, draft: { closedEdges: new Set<number>() } as never }, city.surveyed), setup, cast, rules: this.#rules };
  }
}
