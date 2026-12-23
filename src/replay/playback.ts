import settings from "../../config/replay.json";

const { speeds, skipSeconds } = settings.playback;
const NORMAL_SPEED = speeds.indexOf(1);

export type Reel = { startsAt: number; endsAt: number };

export class Playback {
  readonly startsAt: number;
  readonly endsAt: number;
  time: number;
  isPaused = false;
  #speed = NORMAL_SPEED;
  #hasJumped = true;

  constructor({ startsAt, endsAt }: Reel) {
    this.startsAt = startsAt;
    this.endsAt = endsAt;
    this.time = startsAt;
  }

  get speed(): number {
    return speeds[this.#speed];
  }

  get isNormalSpeed(): boolean {
    return this.#speed === NORMAL_SPEED;
  }

  get share(): number {
    return (this.time - this.startsAt) / (this.endsAt - this.startsAt || 1);
  }

  advance(dt: number): number {
    if (this.isPaused) return 0;
    const before = this.time;
    this.time = Math.min(this.endsAt, before + dt * this.speed);
    if (this.time >= this.endsAt) this.isPaused = true;
    return this.time - before;
  }

  togglePause(): void {
    if (this.isPaused && this.time >= this.endsAt) this.#jumpTo(this.startsAt);
    this.isPaused = !this.isPaused;
  }

  changeSpeed(step: 1 | -1): void {
    this.#speed = Math.min(speeds.length - 1, Math.max(0, this.#speed + step));
  }

  skip(direction: 1 | -1): void {
    this.#jumpTo(this.time + direction * skipSeconds);
  }

  seek(share: number): void {
    this.#jumpTo(this.startsAt + share * (this.endsAt - this.startsAt));
  }

  takeJump(): boolean {
    const hasJumped = this.#hasJumped;
    this.#hasJumped = false;
    return hasJumped;
  }

  #jumpTo(time: number): void {
    this.time = Math.min(this.endsAt, Math.max(this.startsAt, time));
    this.#hasJumped = true;
  }
}
