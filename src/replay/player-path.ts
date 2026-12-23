import settings from "../../config/replay.json";
import type { Film, FilmedPoint } from "./film";

export type Span = { from: number; to: number };
export type Heading = { x: number; z: number };

const { otherCar } = settings.sight;
const AVERAGED = 7;
const STANDSTILL_M = 0.4;

export class PlayerPath {
  readonly film: Film;

  constructor(film: Film) {
    this.film = film;
  }

  at(time: number): FilmedPoint {
    const { frame, share } = this.#place(time);
    return this.#point(frame, share);
  }

  speedAt(time: number): number {
    const { frame } = this.#place(time);
    return Math.hypot(this.film.racerValue(frame, "vx"), this.film.racerValue(frame, "vz"));
  }

  poseAt(time: number): FilmedPoint & { heading: number; pitch: number; roll: number } {
    const { frame, share } = this.#place(time);
    const turn = (name: "heading" | "pitch" | "roll") => {
      const from = this.film.racerValue(frame, name);
      const change = this.film.racerValue(frame + 1, name) - from;
      return from + (change - Math.PI * 2 * Math.round(change / (Math.PI * 2))) * share;
    };
    return { ...this.#point(frame, share), heading: turn("heading"), pitch: turn("pitch"), roll: turn("roll") };
  }

  averageAt(time: number, seconds: number, span: Span): FilmedPoint {
    const total = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < AVERAGED; i++) {
      const { x, y, z } = this.at(clampTo(span, time + (i / (AVERAGED - 1) - 0.5) * seconds));
      total.x += x / AVERAGED;
      total.y += y / AVERAGED;
      total.z += z / AVERAGED;
    }
    return total;
  }

  forwardAt(time: number, seconds: number, span: Span): Heading {
    const from = this.at(clampTo(span, time - seconds / 2));
    const to = this.at(clampTo(span, time + seconds / 2));
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const { heading } = this.poseAt(time);
    const facing = { x: Math.sin(heading), z: -Math.cos(heading) };
    const trust = Math.min(1, length / (STANDSTILL_M * 10));
    const x = facing.x * (1 - trust) + ((to.x - from.x) / (length || 1)) * trust;
    const z = facing.z * (1 - trust) + ((to.z - from.z) / (length || 1)) * trust;
    const size = Math.hypot(x, z) || 1;
    return { x: x / size, z: z / size };
  }

  alongFrom(time: number, metres: number, span: Span): FilmedPoint {
    const { travelled } = this.film;
    const { frame, share } = this.#place(time);
    const [first, last] = [Math.ceil(this.film.positionOf(span.from)), Math.floor(this.film.positionOf(span.to))];
    const target = travelled[frame] + (travelled[Math.min(last, frame + 1)] - travelled[frame]) * share + metres;
    if (target <= travelled[first]) return this.#beyond(first, target - travelled[first]);
    if (target >= travelled[last]) return this.#beyond(last, target - travelled[last]);
    let low = first;
    let high = last;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (travelled[middle] <= target) low = middle;
      else high = middle;
    }
    return this.#point(low, (target - travelled[low]) / (travelled[high] - travelled[low] || 1));
  }

  timeToTravel(from: number, metres: number, limit: number): number {
    const { film } = this;
    const start = Math.floor(film.positionOf(from));
    const end = Math.floor(film.positionOf(limit));
    let frame = start;
    while (frame < end && film.travelled[frame] - film.travelled[start] < metres) frame++;
    return film.timeOf(frame) - from;
  }

  isHiddenByCar(eye: FilmedPoint, target: FilmedPoint, time: number): boolean {
    return this.#someOther(time, (car) => standsBetween(eye, target, car));
  }

  gapToOthers(spot: FilmedPoint, time: number): number {
    let nearest = Infinity;
    this.#someOther(time, ({ x, y, z }) => {
      nearest = Math.min(nearest, Math.hypot(spot.x - x, spot.y - y, spot.z - z));
      return false;
    });
    return nearest;
  }

  #someOther(time: number, isMatch: (car: FilmedPoint) => boolean): boolean {
    const { film } = this;
    const frame = Math.round(film.positionOf(time));
    for (let i = 1; i < film.cast.length; i++) {
      if (isMatch({ x: film.racerValue(frame, "x", i), y: film.racerValue(frame, "y", i), z: film.racerValue(frame, "z", i) })) return true;
    }
    const { traffic } = film;
    const shot = film.trafficFrameAt(frame);
    for (let i = 0; i < traffic.count(shot); i++) {
      if (isMatch({ x: traffic.value(shot, i, "x"), y: traffic.value(shot, i, "y"), z: traffic.value(shot, i, "z") })) return true;
    }
    return false;
  }

  #place(time: number): { frame: number; share: number } {
    const position = this.film.positionOf(time);
    const frame = Math.max(0, Math.min(this.film.frames - 2, Math.floor(position)));
    const share = position - frame;
    return { frame, share: this.film.isCut(frame) ? Math.floor(share) : share };
  }

  #point(frame: number, share: number): FilmedPoint {
    const { film } = this;
    const next = Math.min(film.frames - 1, frame + 1);
    const value = (name: "x" | "y" | "z") => film.racerValue(frame, name) + (film.racerValue(next, name) - film.racerValue(frame, name)) * share;
    return { x: value("x"), y: value("y"), z: value("z") };
  }

  #beyond(frame: number, metres: number): FilmedPoint {
    const { x, y, z } = this.#point(frame, 0);
    const heading = this.film.racerValue(frame, "heading");
    return { x: x + Math.sin(heading) * metres, y, z: z - Math.cos(heading) * metres };
  }
}

function clampTo({ from, to }: Span, time: number): number {
  return Math.min(to, Math.max(from, time));
}

function standsBetween(eye: FilmedPoint, target: FilmedPoint, car: FilmedPoint): boolean {
  const [dx, dy, dz] = [target.x - eye.x, target.y - eye.y, target.z - eye.z];
  const reach = Math.hypot(dx, dz) || 1;
  const along = ((car.x - eye.x) * dx + (car.z - eye.z) * dz) / reach;
  if (along < 0 || along > reach - otherCar.radiusM * 2) return false;
  const aside = Math.abs((car.x - eye.x) * dz - (car.z - eye.z) * dx) / reach;
  const height = eye.y + (dy * along) / reach - car.y;
  return aside < otherCar.radiusM && height > 0 && height < otherCar.heightM;
}
