import type { Point } from "../geo/projection";

export type DriveInput = {
  throttle: number;
  brake: number;
  steer: number;
  eBrake: boolean;
  boost: boolean;
  horn: boolean;
};

export type VehicleState = {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  vx: number;
  vy: number;
  vz: number;
  yawRate: number;
  forwardSpeed: number;
  slipAngle: number;
  steer: number;
  isGrounded: boolean;
  isDrifting: boolean;
  isBraking: boolean;
  isBoosting: boolean;
  isSounding: boolean;
  boostCharge: number;
  damage: number;
  slipstream: number;
  airTime: number;
};

export type CourseAlert = "missed-gate" | "off-course";

export type Racer = {
  id: number;
  name: string;
  isPlayer: boolean;
  carId: string;
  paint: string;
  vehicle: VehicleState;
  travelled: number;
  distanceLeft: number;
  nextGate: number;
  lap: number;
  place: number;
  score: number;
  lapTimes: number[];
  finishTime?: number;
  isGoingWrongWay: boolean;
  isWrecked: boolean;
  isTumbling: boolean;
  sinceRespawn: number;
  courseAlert?: CourseAlert;
  driftScore: number;
};

export type TrafficKind = "sedan" | "suv" | "van" | "taxi";
export type TrafficCar = {
  id: number;
  kind: TrafficKind;
  paint: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  isBraking: boolean;
  isWrecked: boolean;
};

export type CrashEvent = {
  type: "crash";
  racerId: number;
  at: Point & { y: number };
  velocity: Point;
  severity: number;
  isWreck: boolean;
  isPlayer: boolean;
};
export type DamageEvent = Omit<CrashEvent, "type" | "isWreck"> & { type: "damage"; total: number };
export type TrafficHitEvent = {
  type: "traffic-hit";
  carId: number;
  racerId?: number;
  at: Point & { y: number };
  velocity: Point;
  severity: number;
  isPlayer: boolean;
};

export type CornerEvent = { type: "corner"; number: number; seconds: number; points: number; multiplier: number; isFlatOut: boolean };
export type TakedownEvent = {
  type: "takedown";
  byId: number;
  by: string;
  victimId: number;
  victim: string;
  isByPlayer: boolean;
  isOfPlayer: boolean;
};

export type StyleMove = "drift" | "nearMiss" | "air" | "bigAir" | "slingshot" | "takedown" | "ram" | "pileUp";
export type StyleView = {
  readonly score: number;
  readonly bestChain: number;
  readonly bestChainScore: number;
  readonly takedowns: number;
  readonly moves: number;
  readonly multiplier: number;
  readonly points: number;
  readonly timeLeft: number;
  readonly lastMove?: { move: StyleMove; points: number };
};
export type ChainEndEvent = { type: "chain-end"; isBanked: boolean; moves: number; multiplier: number; score: number; boost: number };

export type RaceEvent =
  | { type: "count"; secondsLeft: number }
  | { type: "go" }
  | CrashEvent
  | DamageEvent
  | TrafficHitEvent
  | TakedownEvent
  | { type: "scrape"; racerId: number; at: Point & { y: number }; isPlayer: boolean }
  | { type: "landing"; racerId: number; airTime: number; isPlayer: boolean }
  | { type: "near-miss"; count: number }
  | { type: "ram"; count: number; isPileUp?: boolean }
  | { type: "horn"; racerId: number }
  | { type: "honk-back"; carId: number; at: Point & { y: number } }
  | { type: "style-move"; move: StyleMove; points: number; multiplier: number }
  | ChainEndEvent
  | { type: "slingshot"; racerId: number; seconds: number; isPlayer: boolean }
  | { type: "drift-end"; score: number; seconds: number }
  | { type: "prop"; propId: number; at: Point & { y: number }; speed: number }
  | { type: "unpark"; propId: number }
  | { type: "gate"; index: number; total: number }
  | { type: "course-alert"; alert: CourseAlert; nextGate: number }
  | { type: "lap"; lap: number; seconds: number }
  | { type: "respawn"; racerId: number; isPlayer: boolean }
  | CornerEvent
  | { type: "clock-low"; secondsLeft: number }
  | { type: "time-up"; isCleared: boolean }
  | { type: "finish"; racerId: number; place: number; seconds: number; isPlayer: boolean };

export type RacePhase = "countdown" | "racing" | "finished";

export type RaceView = {
  readonly phase: RacePhase;
  readonly time: number;
  readonly worldTime: number;
  readonly racers: readonly Racer[];
  readonly player: Racer;
  readonly traffic: readonly TrafficCar[];
  readonly brokenProps: ReadonlySet<number>;
};

export type ScoredRaceView = RaceView & { readonly style: StyleView; readonly cleanRun: number; readonly takesDamage: boolean };
