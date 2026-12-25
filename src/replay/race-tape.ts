import physics from "../../config/physics.json";
import settings from "../../config/replay.json";
import type { Race } from "../sim/race";
import type { DriveInput, RaceEvent } from "../sim/types";

const { stepSeconds } = physics;
const { longestSeconds, afterFinishSeconds } = settings.tape;
const FIRST_CAPACITY = 4096;
const FLAG = { eBrake: 1, boost: 2, canWreck: 4, respawn: 8, stop: 16, horn: 32, bouncesOffCars: 64, takesDamage: 128 } as const;

type Reels = { dts: Float64Array; steps: Uint8Array; flags: Uint8Array; pedals: Float32Array };

type CrashRules = Pick<Race, "canWreck" | "bouncesOffCars" | "takesDamage">;
export type TapedFrame = { dt: number; steps: number; input: DriveInput; hasRespawned: boolean; isStopped: boolean } & CrashRules;

export class RaceTape {
  readonly isDemo: boolean;
  steps = 0;
  length = 0;
  isCutShort = false;
  #reels: Reels = emptyReels(FIRST_CAPACITY);
  #respawns = false;
  #stops = false;
  #finishedFor = 0;
  readonly #longestSeconds: number;

  constructor(isDemo = false, mostSeconds = longestSeconds) {
    this.isDemo = isDemo;
    this.#longestSeconds = mostSeconds;
  }

  get seconds(): number {
    return this.steps * stepSeconds;
  }

  drive(race: Race, dt: number, wanted: DriveInput): RaceEvent[] {
    const input = this.isDemo ? { ...race.demoInput(dt), horn: wanted.horn } : wanted;
    const exact = { ...input, throttle: Math.fround(input.throttle), brake: Math.fround(input.brake), steer: Math.fround(input.steer) };
    const before = race.worldTime;
    const events = race.update(dt, exact);
    this.#record(dt, Math.round((race.worldTime - before) / stepSeconds), exact, race);
    return events;
  }

  respawn(race: Race): void {
    race.respawnPlayer();
    this.#respawns = true;
  }

  stop(race: Race): void {
    if (race.phase === "finished") return;
    race.stopPlayer();
    this.#stops = true;
  }

  frameAt(index: number): TapedFrame {
    const { dts, steps, flags, pedals } = this.#reels;
    const [throttle, brake, steer] = pedals.subarray(index * 3, index * 3 + 3);
    const has = (flag: number) => (flags[index] & flag) !== 0;
    const input = { throttle, brake, steer, eBrake: has(FLAG.eBrake), boost: has(FLAG.boost), horn: has(FLAG.horn) };
    const rules = { canWreck: has(FLAG.canWreck), bouncesOffCars: has(FLAG.bouncesOffCars), takesDamage: has(FLAG.takesDamage) };
    const marks = { hasRespawned: has(FLAG.respawn), isStopped: has(FLAG.stop) };
    return { dt: dts[index], steps: steps[index], input, ...rules, ...marks };
  }

  #record(dt: number, steps: number, input: DriveInput, { canWreck, bouncesOffCars, takesDamage, phase }: Race): void {
    if (this.#finishedFor > afterFinishSeconds || this.isCutShort) return;
    if (phase === "finished") this.#finishedFor += dt;
    if (this.seconds > this.#longestSeconds) this.isCutShort = true;
    if (this.length === this.#reels.steps.length) this.#reels = grown(this.#reels);
    const { dts, steps: counts, flags, pedals } = this.#reels;
    const index = this.length++;
    dts[index] = dt;
    counts[index] = steps;
    pedals.set([input.throttle, input.brake, input.steer], index * 3);
    const { eBrake, boost, horn } = input;
    flags[index] = flagsOf({ eBrake, boost, horn, canWreck, bouncesOffCars, takesDamage, respawn: this.#respawns, stop: this.#stops });
    this.#respawns = false;
    this.#stops = false;
    this.steps += steps;
  }
}

export class TapeDeck {
  readonly race: Race;
  readonly #tape: RaceTape;
  readonly #length: number;
  #index = 0;
  #frame?: TapedFrame;
  #stepsLeft = 0;

  constructor(tape: RaceTape, race: Race) {
    this.#tape = tape;
    this.#length = tape.length;
    this.race = race;
  }

  step(): RaceEvent[] | undefined {
    while (this.#stepsLeft === 0) {
      if (this.#index >= this.#length) return undefined;
      this.#frame = this.#tape.frameAt(this.#index++);
      this.#stepsLeft = this.#frame.steps;
      if (this.#frame.hasRespawned) this.race.respawnPlayer();
      if (this.#frame.isStopped) this.race.stopPlayer();
      if (this.#tape.isDemo) this.race.demoInput(this.#frame.dt);
      this.race.canWreck = this.#frame.canWreck;
      this.race.bouncesOffCars = this.#frame.bouncesOffCars;
      this.race.takesDamage = this.#frame.takesDamage;
    }
    this.#stepsLeft--;
    return this.race.update(stepSeconds, (this.#frame as TapedFrame).input);
  }
}

function flagsOf(marks: Record<keyof typeof FLAG, boolean>): number {
  const names = Object.keys(FLAG) as (keyof typeof FLAG)[];
  return names.reduce((flags, name) => (marks[name] ? flags | FLAG[name] : flags), 0);
}

function emptyReels(capacity: number): Reels {
  return { dts: new Float64Array(capacity), steps: new Uint8Array(capacity), flags: new Uint8Array(capacity), pedals: new Float32Array(capacity * 3) };
}

function grown(old: Reels): Reels {
  const reels = emptyReels(old.steps.length * 2);
  reels.dts.set(old.dts);
  reels.steps.set(old.steps);
  reels.flags.set(old.flags);
  reels.pedals.set(old.pedals);
  return reels;
}
