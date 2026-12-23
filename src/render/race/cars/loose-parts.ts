import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Random } from "../../../geo/random";
import type { CarPart } from "../car-shape/car-geometry";
import { clamp } from "../easing";
import type { CarBatch } from "./car-batch";
import type { CarDamage } from "./car-damage";
import { WallBounce, type Obstacles } from "./wall-bounce";

export type Scrape = { x: number; y: number; z: number; vx: number; vz: number };
export type Origin = { damage: CarDamage; paint: THREE.Color; seed: number; pose: THREE.Matrix4 };
type Floor = { heightAt(x: number, z: number, currentY: number): number };
type Launch = { batch: CarBatch; origin: Origin; at: THREE.Vector3; velocity: THREE.Vector3 };

const { looseParts: tuning } = look;
const MAX_SCRAPES = 24;
const QUARTER_TURN = Math.PI / 2;
const UP = new THREE.Vector3(0, 1, 0);

class LoosePart {
  batch?: CarBatch;
  origin?: Origin;
  version = 0;
  leaving = 0;
  isWheel = false;
  isResting = false;
  lean = 0;
  heading = 0;
  turned = 0;
  readonly dent = new THREE.Vector4(0, 0, 0, 0);
  readonly paint = new THREE.Color();
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly center = new THREE.Vector3();
  readonly half = new THREE.Vector3();
}

export class LooseParts {
  readonly scrapes: Scrape[] = Array.from({ length: MAX_SCRAPES }, () => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0 }));
  scrapeCount = 0;
  readonly #floor: Floor;
  readonly #walls: WallBounce;
  readonly #random: Random;
  readonly #pool = Array.from({ length: tuning.capacity }, () => new LoosePart());
  readonly #matrix = new THREE.Matrix4();
  readonly #offset = new THREE.Matrix4();
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #scale = new THREE.Vector3();
  readonly #axis = new THREE.Vector3();
  readonly #pull = new THREE.Vector3();
  readonly #step = new THREE.Quaternion();
  readonly #harm: { gone: number; glass: number; dent: THREE.Vector4 } = { gone: 0, glass: 1, dent: new THREE.Vector4() };
  #next = 0;

  constructor(floor: Floor, obstacles: Obstacles, random: Random) {
    this.#floor = floor;
    this.#walls = new WallBounce(obstacles);
    this.#random = random;
  }

  get count(): number {
    return this.#pool.reduce((total, { batch }) => total + (batch ? 1 : 0), 0);
  }

  clear(): void {
    for (const item of this.#pool) item.batch = undefined;
    this.scrapeCount = 0;
  }

  throwPanel(launch: Launch, { center, half }: CarPart): void {
    const item = this.#take(launch);
    item.isWheel = false;
    item.center.copy(center);
    item.half.copy(half);
    item.turn.setFromRotationMatrix(launch.origin.pose);
    item.spin.set(this.#spread(tuning.spin), this.#spread(tuning.spin * 0.5), this.#spread(tuning.spin));
  }

  throwWheel(launch: Launch, radius: number, width: number): void {
    const item = this.#take(launch);
    const { elements } = launch.origin.pose;
    item.isWheel = true;
    item.center.set(0, 0, 0);
    item.half.set(width / 2, radius, radius);
    item.lean = this.#spread(0.2);
    item.heading = Math.atan2(-elements[8], elements[10]);
    item.turned = 0;
  }

  update(dt: number): void {
    this.scrapeCount = 0;
    for (const item of this.#pool) {
      if (!item.batch || !item.origin) continue;
      if (item.version !== item.origin.damage.version) item.leaving += dt / tuning.leaveSeconds;
      if (item.leaving >= 1) item.batch = undefined;
      else if (!item.isResting && dt > 0) this.#move(item, dt);
    }
  }

  draw(eye: THREE.Vector3): void {
    for (const item of this.#pool) {
      if (!item.batch || !item.origin) continue;
      const clear = clamp((item.position.distanceTo(eye) - tuning.hiddenWithin) / tuning.hiddenWithin, 0, 1);
      const size = (1 - item.leaving) * clear;
      if (size <= 0) continue;
      if (item.isWheel) this.#scale.set(item.half.x * 2, item.half.y, item.half.z).multiplyScalar(size);
      else this.#scale.setScalar(size);
      this.#matrix.compose(item.position, item.turn, this.#scale);
      this.#matrix.multiply(this.#offset.makeTranslation(-item.center.x, -item.center.y, -item.center.z));
      this.#harm.dent = item.dent;
      item.batch.add(this.#matrix, item.isWheel ? undefined : item.paint, 0, item.origin.seed, item.isWheel ? undefined : this.#harm);
    }
  }

  #take({ batch, origin, at, velocity }: Launch): LoosePart {
    const item = this.#pool[this.#next];
    this.#next = (this.#next + 1) % this.#pool.length;
    const { pose, damage, paint } = origin;
    Object.assign(item, { batch, origin, version: damage.version, leaving: 0, isResting: false });
    item.dent.copy(damage.dent);
    item.paint.copy(paint);
    item.position.copy(at);
    item.velocity.copy(velocity);
    this.#walls.keepOnSide(pose.elements[12], pose.elements[14], item.position);
    return item;
  }

  #move(item: LoosePart, dt: number): void {
    item.velocity.y -= tuning.gravity * dt;
    this.#walls.advance(item.position, item.velocity, tuning.wallBounce, dt);
    if (item.isWheel) this.#roll(item, dt);
    else this.#tumble(item, dt);
    const floorY = this.#floor.heightAt(item.position.x, item.position.z, item.position.y) + this.#reachBelow(item);
    if (item.position.y > floorY) return;
    item.position.y = floorY;
    this.#touchDown(item, floorY, dt);
  }

  #touchDown(item: LoosePart, floorY: number, dt: number): void {
    const { velocity } = item;
    const fall = -velocity.y;
    const isBouncing = fall > tuning.bounceFrom;
    velocity.y = isBouncing ? fall * (item.isWheel ? tuning.wheelBounce : tuning.bounce) : 0;
    const speed = Math.hypot(velocity.x, velocity.z);
    const slowing = item.isWheel && item.lean < 1 ? tuning.rolling : tuning.friction;
    const kept = speed > 0 ? Math.max(0, speed - slowing * dt) / speed : 0;
    velocity.x *= kept;
    velocity.z *= kept;
    if (!item.isWheel) this.#layDown(item, dt);
    const isSparking = isBouncing || (!item.isWheel && this.#random() < tuning.scrapesPerSecond * dt);
    if (isSparking && speed > tuning.sparkSpeed) this.#noteScrape(item, floorY);
    const isLying = item.isWheel ? Math.abs(item.lean) >= QUARTER_TURN : item.spin.lengthSq() < 0.02;
    item.isResting = isLying && !isBouncing && speed < 0.15;
  }

  #tumble(item: LoosePart, dt: number): void {
    const { spin, turn } = item;
    const rate = spin.length();
    if (rate < 1e-4) return;
    this.#step.setFromAxisAngle(this.#axis.copy(spin).divideScalar(rate), rate * dt);
    turn.premultiply(this.#step).normalize();
  }

  #layDown({ half, spin, turn }: LoosePart, dt: number): void {
    const thinnest = Math.min(half.x, half.y, half.z);
    this.#axis.set(half.x === thinnest ? 1 : 0, half.x !== thinnest && half.y === thinnest ? 1 : 0, 0);
    if (this.#axis.lengthSq() === 0) this.#axis.z = 1;
    this.#axis.applyQuaternion(turn);
    this.#pull.copy(UP).multiplyScalar(Math.sign(this.#axis.y) || 1);
    this.#axis.cross(this.#pull);
    spin.multiplyScalar(Math.exp(-tuning.spinLoss * dt)).addScaledVector(this.#axis, tuning.layDown * dt);
  }

  #roll(item: LoosePart, dt: number): void {
    const { velocity, half } = item;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 0.5) {
      const course = Math.atan2(velocity.x, -velocity.z);
      const off = Math.atan2(Math.sin(course - item.heading), Math.cos(course - item.heading));
      item.heading += off * Math.min(1, tuning.wheelSteer * dt);
    }
    item.turned = (item.turned + (speed / half.y) * dt) % (Math.PI * 2);
    const wobble = clamp(1 - speed / tuning.wheelFallBelow, 0, 1);
    const side = Math.sign(item.lean) || 1;
    item.lean = clamp(item.lean + side * wobble * tuning.wheelFall * (0.1 + Math.abs(item.lean)) * dt, -QUARTER_TURN, QUARTER_TURN);
    item.turn.setFromEuler(this.#euler.set(0, -item.heading, item.lean, "YXZ"));
    item.turn.multiply(this.#step.setFromAxisAngle(this.#axis.set(1, 0, 0), -item.turned));
  }

  #reachBelow({ half, turn, isWheel, lean }: LoosePart): number {
    if (isWheel) return half.y * Math.cos(lean) + half.x * Math.abs(Math.sin(lean));
    const { x, y, z, w } = turn;
    return Math.abs(2 * (x * y + z * w)) * half.x + Math.abs(1 - 2 * (x * x + z * z)) * half.y + Math.abs(2 * (y * z - x * w)) * half.z;
  }

  #noteScrape({ position, velocity }: LoosePart, floorY: number): void {
    if (this.scrapeCount >= MAX_SCRAPES) return;
    const scrape = this.scrapes[this.scrapeCount++];
    scrape.x = position.x;
    scrape.y = floorY;
    scrape.z = position.z;
    scrape.vx = velocity.x;
    scrape.vz = velocity.z;
  }

  #spread(amount: number): number {
    return (this.#random() * 2 - 1) * amount;
  }
}
