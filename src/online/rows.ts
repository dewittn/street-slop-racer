import settings from "../../config/traffic.json";
import type { Racer, TrafficCar, TrafficKind } from "../sim/types";

export type Row = readonly number[];
export type RacerNews = Omit<Racer, "id" | "name" | "isPlayer" | "carId" | "paint" | "lapTimes" | "isGoingWrongWay" | "courseAlert">;

const MOTION = ["x", "y", "z", "heading", "pitch", "roll", "vx", "vy", "vz", "yawRate", "forwardSpeed", "slipAngle", "steer", "airTime", "slipstream"] as const;
const STANDING = ["driftScore", "sinceRespawn", "place", "score", "lap", "nextGate", "travelled", "distanceLeft"] as const;
const SIGNS = ["isGrounded", "isDrifting", "isBraking", "isBoosting", "isSounding"] as const;
const WRECKED = 2 ** SIGNS.length;
const TUMBLING = WRECKED * 2;
const UNFINISHED = -1;

const TRAFFIC_POSE = ["x", "y", "z", "heading", "pitch", "roll", "speed"] as const;
const KINDS = Object.keys(settings.kinds) as TrafficKind[];
const PAINTS = [...settings.paints, ...Object.values(settings.kinds).flatMap((kind) => ("paint" in kind ? [kind.paint] : []))];
const TRAFFIC_FLAG = { isBraking: 1, isWrecked: 2 } as const;

const GRAIN = 1000;
const LARGEST = 1e6;

export function packRacer(racer: Racer): Row {
  const { vehicle, isWrecked, isTumbling, finishTime = UNFINISHED } = racer;
  const signs = SIGNS.reduce((flags, name, i) => flags + (vehicle[name] ? 2 ** i : 0), 0);
  const flags = signs + (isWrecked ? WRECKED : 0) + (isTumbling ? TUMBLING : 0);
  return [...MOTION.map((name) => tidy(vehicle[name])), ...STANDING.map((name) => tidy(racer[name])), flags, finishTime];
}

export function unpackRacer(row: Row): RacerNews {
  const [flags, finishTime] = row.slice(MOTION.length + STANDING.length);
  const has = (flag: number) => (flags & flag) !== 0;
  const vehicle = {
    ...pick(MOTION, row),
    ...(Object.fromEntries(SIGNS.map((name, i) => [name, has(2 ** i)])) as Record<(typeof SIGNS)[number], boolean>),
    boostCharge: 0,
    damage: 0,
  };
  return {
    vehicle,
    ...pick(STANDING, row.slice(MOTION.length)),
    isWrecked: has(WRECKED),
    isTumbling: has(TUMBLING),
    finishTime: finishTime === UNFINISHED ? undefined : finishTime,
  };
}

export function packTraffic(car: TrafficCar): Row {
  const flags = (car.isBraking ? TRAFFIC_FLAG.isBraking : 0) + (car.isWrecked ? TRAFFIC_FLAG.isWrecked : 0);
  return [car.id, KINDS.indexOf(car.kind), PAINTS.indexOf(car.paint), flags, ...TRAFFIC_POSE.map((name) => tidy(car[name]))];
}

export function unpackTraffic([id, kind, paint, flags, ...pose]: Row): TrafficCar {
  return {
    id,
    kind: KINDS[kind],
    paint: PAINTS[paint],
    isBraking: (flags & TRAFFIC_FLAG.isBraking) !== 0,
    isWrecked: (flags & TRAFFIC_FLAG.isWrecked) !== 0,
    ...pick(TRAFFIC_POSE, pose),
  };
}

function pick<Name extends string>(names: readonly Name[], row: Row): Record<Name, number> {
  return Object.fromEntries(names.map((name, i) => [name, row[i]])) as Record<Name, number>;
}

function tidy(value: number): number {
  return Math.round(Math.min(LARGEST, Math.max(-LARGEST, value)) * GRAIN) / GRAIN;
}
