import settings from "../../config/replay.json";
import type { FilmedPoint } from "./film";
import type { HighlightKind } from "./highlights";
import type { Heading, PlayerPath, Span } from "./player-path";

export type ShotKind = keyof typeof settings.shots;
export type Subject = HighlightKind | "plain";
export type Shot = Span & {
  kind: ShotKind;
  subject: Subject;
  scene: Span;
  at?: number;
  height: number;
  spot?: FilmedPoint;
  mount?: number;
  side?: 1 | -1;
};
export type CameraPose = { eye: FilmedPoint; aim: FilmedPoint; up: FilmedPoint; fov: number };
type GroundAt = (point: FilmedPoint) => number;
type PoseMaker = (shot: Shot, path: PlayerPath, time: number, groundAt: GroundAt) => CameraPose;

const UPRIGHT: FilmedPoint = { x: 0, y: 1, z: 0 };
const PAN_SECONDS = 0.1;
const CAR_MIDDLE_M = 0.6;
const FLOOR_GAP_M = 0.4;
const DEGREES = 180 / Math.PI;

const MAKERS: Record<ShotKind, PoseMaker> = { trackside, chase, lead, helicopter, closeup };

export function poseFor(shot: Shot, path: PlayerPath, time: number, groundAt: GroundAt): CameraPose {
  return MAKERS[shot.kind](shot, path, time, groundAt);
}

function trackside({ spot, scene }: Shot, path: PlayerPath, time: number): CameraPose {
  const { fov, frameM } = settings.trackside;
  const eye = spot ?? path.at(time);
  const aim = raised(path.averageAt(time, PAN_SECONDS, scene), CAR_MIDDLE_M);
  return { eye, aim, up: UPRIGHT, fov: fovToFrame(eye, aim, frameM, fov) };
}

function chase({ height, scene }: Shot, path: PlayerPath, time: number, groundAt: GroundAt): CameraPose {
  const { distance, distancePerSpeed, aimHeight, aimAheadM, fov } = settings.chase;
  const car = path.at(time);
  const eye = aboveGround(raised(path.alongFrom(time, -distance - path.speedAt(time) * distancePerSpeed, scene), height), groundAt);
  const ahead = towards(eye, car, aimAheadM);
  return { eye, aim: { x: car.x + ahead.x, y: car.y + aimHeight, z: car.z + ahead.z }, up: UPRIGHT, fov };
}

function lead({ height, scene }: Shot, path: PlayerPath, time: number, groundAt: GroundAt): CameraPose {
  const { distance, distancePerSpeed, aimHeight, fov } = settings.lead;
  const eye = raised(path.alongFrom(time, distance + path.speedAt(time) * distancePerSpeed, scene), height);
  return { eye: aboveGround(eye, groundAt), aim: raised(path.at(time), aimHeight), up: UPRIGHT, fov };
}

function helicopter({ from, to, height, side = 1, scene, subject }: Shot, path: PlayerPath, time: number): CameraPose {
  const { distance, sweep, aimAheadM, fov, smoothSeconds, closeFrameM, closestFov } = settings.helicopter;
  const isClose = subject !== "plain" && subject !== "start";
  const lookAheadM = isClose ? 0 : aimAheadM;
  const middle = path.averageAt(time, smoothSeconds, scene);
  const forward = path.forwardAt(time, smoothSeconds * 1.5, scene);
  const angle = side * (sweep[0] + (sweep[1] - sweep[0]) * ((time - from) / Math.max(0.1, to - from)));
  const back = turned(forward, angle);
  const car = path.at(time);
  const eye = { x: middle.x - back.x * distance, y: middle.y + height, z: middle.z - back.z * distance };
  const aim = { x: (car.x + middle.x) / 2 + forward.x * lookAheadM, y: (car.y + middle.y) / 2, z: (car.z + middle.z) / 2 + forward.z * lookAheadM };
  return { eye, aim, up: UPRIGHT, fov: isClose ? fovToFrame(eye, aim, closeFrameM, [closestFov, fov]) : fov };
}

function closeup({ mount = 0 }: Shot, path: PlayerPath, time: number): CameraPose {
  const { mounts, fov } = settings.closeup;
  const { heading, pitch, roll, ...car } = path.poseAt(time);
  const forward = { x: Math.sin(heading) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(heading) * Math.cos(pitch) };
  const right = { x: Math.cos(heading) * Math.cos(roll), y: -Math.sin(roll), z: Math.sin(heading) * Math.cos(roll) };
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  const onCar = ([x, y, z]: readonly number[]): FilmedPoint => ({
    x: car.x + right.x * x + up.x * y - forward.x * z,
    y: car.y + right.y * x + up.y * y - forward.y * z,
    z: car.z + right.z * x + up.z * y - forward.z * z,
  });
  return { eye: onCar(mounts[mount].at), aim: onCar(mounts[mount].aim), up, fov };
}

function fovToFrame(eye: FilmedPoint, aim: FilmedPoint, metres: number, [narrowest, widest]: readonly number[]): number {
  const distance = Math.max(1, Math.hypot(aim.x - eye.x, aim.y - eye.y, aim.z - eye.z));
  return Math.min(widest, Math.max(narrowest, 2 * Math.atan(metres / 2 / distance) * DEGREES));
}

function raised({ x, y, z }: FilmedPoint, height: number): FilmedPoint {
  return { x, y: y + height, z };
}

function aboveGround(eye: FilmedPoint, groundAt: GroundAt): FilmedPoint {
  return { ...eye, y: Math.max(eye.y, groundAt(eye) + FLOOR_GAP_M) };
}

function towards(from: FilmedPoint, to: FilmedPoint, metres: number): Heading {
  const [x, z] = [to.x - from.x, to.z - from.z];
  const length = Math.hypot(x, z) || 1;
  return { x: (x / length) * metres, z: (z / length) * metres };
}

function turned({ x, z }: Heading, angle: number): Heading {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  return { x: x * cos - z * sin, z: x * sin + z * cos };
}
