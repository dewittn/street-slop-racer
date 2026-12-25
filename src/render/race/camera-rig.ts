import * as THREE from "three";
import look from "../../../config/race-look.json";
import { projectOnSegment, segmentsCross } from "../../geo/polyline";
import type { CrashEvent, RaceEvent, Racer, RaceView, VehicleState } from "../../sim/types";
import type { City, Prop, Wall } from "../../world/city";
import type { CarRig } from "./cars/car-rig";
import { highestEye } from "./deck-ceiling";
import { blend, clamp, wrapAngle } from "./easing";
import { LOOK_AHEAD, LookAround, type Look } from "./look-around";
import { prefersCalm } from "./prefers-calm";
import { TakedownShot } from "./takedown-shot";
import { WreckShot } from "./wreck-shot";

type ChaseView = { distance: number; height: number; aimHeight: number; aimAhead: number };

const { camera: tuning } = look;
const VIEWS = ["chase", "far", "bonnet"] as const;
const VIEW_KEYS = ["distance", "height", "aimHeight", "aimAhead"] as const;
const WALL_SEARCH_M = 14;
const JUMP_M = 14;
const ABOVE_EVERYTHING_M = 3;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly #city: City;
  readonly #prefersCalm = prefersCalm();
  readonly #shot = new WreckShot();
  readonly #takedown = new TakedownShot();
  readonly #look = new LookAround();
  #wantedLook = LOOK_AHEAD;
  #viewIndex = 0;
  #yaw = 0;
  #slope = 0;
  #height = 0;
  #clearance = 1;
  #shake = 0;
  #fov: number = tuning.fov.resting;
  #boost = 0;
  #duck = 0;
  #time = 0;
  readonly #lastPosition = new THREE.Vector3(Infinity, 0, 0);
  readonly #view: ChaseView = { ...tuning.chase };
  readonly #watchesTakedowns: boolean;
  readonly #pivot = { x: 0, z: 0 };
  readonly #wanted = { x: 0, z: 0 };
  #pivotY = 0;
  #wantedY = 0;
  #openFraction = 1;
  readonly #aim = new THREE.Vector3();
  readonly #eye = [0, tuning.bonnet.height, tuning.bonnet.z];

  constructor(city: City, aspect: number, watchesTakedowns = true) {
    this.#city = city;
    this.#watchesTakedowns = watchesTakedowns;
    this.camera = new THREE.PerspectiveCamera(tuning.fov.resting, aspect, tuning.near, tuning.far);
  }

  get isLookingAside(): boolean {
    return this.#takedown.turn !== 0 || this.#look.turn !== 0;
  }

  lookAround(look: Look): void {
    this.#wantedLook = look;
  }

  cycle(): void {
    this.#viewIndex = (this.#viewIndex + 1) % VIEWS.length;
    this.#lastPosition.x = Infinity;
  }

  react(events: readonly RaceEvent[], { player: { vehicle }, racers }: Pick<RaceView, "player" | "racers">): void {
    for (const event of events) {
      if (event.type === "crash" && event.isPlayer && event.isWreck) this.#watchWreck(event, vehicle);
      if (event.type === "crash" && event.isPlayer) this.#addShake(tuning.shake.crash * clamp(event.severity, 0.25, 1));
      if (event.type === "takedown" && event.isByPlayer) this.#watchVictim(racers.find(({ id }) => id === event.victimId));
      if (event.type === "landing" && event.isPlayer) this.#addShake(tuning.shake.landing * Math.min(1, event.airTime));
      if (event.type === "respawn" && event.isPlayer) this.#lastPosition.x = Infinity;
    }
  }

  update({ vehicle, isWrecked }: Pick<Racer, "vehicle" | "isWrecked">, car: CarRig, dt: number): void {
    if (this.#shot.isOn && !isWrecked) this.#shot.end();
    this.#shot.update(dt);
    const jumped = Math.hypot(vehicle.x - this.#lastPosition.x, vehicle.z - this.#lastPosition.z) > JUMP_M + Math.hypot(vehicle.vx, vehicle.vz) * dt;
    this.#lastPosition.set(vehicle.x, vehicle.y, vehicle.z);
    this.#time += dt;
    this.#boost += ((vehicle.isBoosting ? 1 : 0) - this.#boost) * blend(tuning.boostResponse, dt);
    this.#widen(vehicle, jumped ? 1 : blend(tuning.fov.response, dt));
    if (isWrecked) this.#takedown.end();
    this.#look.update(this.#shot.isOn ? LOOK_AHEAD : this.#wantedLook, dt);
    if (this.#isInside && !isWrecked && !this.#takedown.isOn) this.#rideBonnet(car);
    else this.#chase(vehicle, jumped, dt);
    this.#applyShake(vehicle, dt);
    this.camera.updateMatrixWorld();
  }

  #watchWreck({ velocity }: CrashEvent, vehicle: VehicleState): void {
    const facing = this.#isInside ? Math.atan2(velocity.x, -velocity.z) : this.#yaw;
    if (this.#isInside) this.#lastPosition.x = Infinity;
    if (this.#prefersCalm) {
      this.#shot.hold(facing);
      return;
    }
    this.#shake = tuning.shake.wreck;
    const impulse = { x: vehicle.vx - velocity.x, z: vehicle.vz - velocity.z };
    this.#shot.begin(impulse, facing, (yaw) => this.#roomBehind(vehicle, yaw));
  }

  get #isInside(): boolean {
    return VIEWS[this.#viewIndex] === "bonnet";
  }

  #roomBehind(vehicle: VehicleState, yaw: number): number {
    const { distance, height, aimHeight } = tuning.wreckShot;
    this.#pivot.x = vehicle.x;
    this.#pivot.z = vehicle.z;
    this.#wanted.x = vehicle.x - Math.sin(yaw) * distance;
    this.#wanted.z = vehicle.z + Math.cos(yaw) * distance;
    this.#wantedY = vehicle.y + height;
    this.#measureRoom(vehicle.y + aimHeight);
    this.#findTrees();
    return this.#openFraction;
  }

  #watchVictim(victim: Racer | undefined): void {
    if (!victim || !this.#watchesTakedowns || this.#prefersCalm) return;
    if (this.#isInside) this.#lastPosition.x = Infinity;
    this.#takedown.begin(victim.vehicle);
  }

  #addShake(amount: number): void {
    if (this.#prefersCalm) return;
    this.#shake = Math.max(this.#shake, Math.min(1, this.#shake + amount));
  }

  #widen({ forwardSpeed }: VehicleState, amount: number): void {
    const { resting, atSpeed, boost, fullSpeed, extreme, extremeSpeed } = tuning.fov;
    const speed = Math.abs(forwardSpeed);
    const pace = clamp(speed / fullSpeed, 0, 1);
    const excess = clamp((speed - fullSpeed) / (extremeSpeed - fullSpeed), 0, 1);
    const target = resting + (atSpeed - resting) * pace + extreme * excess + boost * this.#boost;
    this.#fov += (target - this.#fov) * amount;
    this.camera.fov = this.#fov - this.#shot.kick * tuning.wreckShot.punch;
    this.camera.updateProjectionMatrix();
  }

  #rideBonnet(car: CarRig): void {
    const { aimAhead, aimDrop, height, z } = tuning.bonnet;
    const { besideCarM } = tuning.lookAround;
    const [sin, cos] = [Math.sin(this.#look.turn), Math.cos(this.#look.turn)];
    this.#eye[0] = sin * (car.outline.halfWidth + besideCarM);
    this.#eye[2] = cos * (cos > 0 ? z : -car.outline.rear - besideCarM);
    car.bodyPoint(this.#eye, this.camera.position);
    this.#aim.set(this.#eye[0] + sin * aimAhead, height - aimDrop, this.#eye[2] - cos * aimAhead).applyMatrix4(car.body);
    this.camera.up.set(car.body.elements[4], car.body.elements[5], car.body.elements[6]);
    this.camera.lookAt(this.#aim);
  }

  #chase(vehicle: VehicleState, jumped: boolean, dt: number): void {
    const view = mixViews(this.#viewIndex === 1 ? tuning.farChase : tuning.chase, tuning.wreckShot, this.#shot.amount, this.#view);
    mixViews(view, tuning.takedownShot, this.#takedown.amount, view);
    const isReversing = vehicle.forwardSpeed < -1;
    const slide = isReversing ? 0 : clamp(vehicle.slipAngle, -tuning.maxSlide, tuning.maxSlide) * tuning.followVelocity;
    const targetYaw = this.#shot.isOn ? this.#shot.yaw : vehicle.heading + slide;
    const yawResponse = this.#shot.isOn ? tuning.wreckShot.response : tuning.yawResponse;
    const slopeTarget = vehicle.isGrounded ? vehicle.pitch : this.#slope;
    this.#yaw += wrapAngle(targetYaw - this.#yaw) * (jumped ? 1 : blend(yawResponse, dt));
    this.#slope += (slopeTarget - this.#slope) * (jumped ? 1 : blend(tuning.slopeResponse, dt));
    this.#height += (vehicle.y - this.#height) * (jumped ? 1 : blend(tuning.heightResponse, dt));
    this.#height = clamp(this.#height, vehicle.y - tuning.maxHeightLag, vehicle.y + tuning.maxHeightLag);
    this.#clearance = jumped ? 1 : this.#clearance;

    this.#takedown.update(vehicle, this.#yaw, dt);
    const turn = this.#takedown.turn + this.#look.turn * (1 - this.#takedown.amount);
    const forwardX = Math.sin(this.#yaw + turn);
    const forwardZ = -Math.cos(this.#yaw + turn);
    const distance = view.distance * (1 + this.#boost * tuning.boostPullBack);
    const tilt = this.#slope * tuning.followSlope * Math.cos(turn);
    this.#pivot.x = vehicle.x;
    this.#pivot.z = vehicle.z;
    this.#wanted.x = vehicle.x - forwardX * distance * Math.cos(tilt);
    this.#wanted.z = vehicle.z - forwardZ * distance * Math.cos(tilt);
    this.#wantedY = this.#height + view.height - Math.sin(tilt) * distance;
    this.#avoidWalls(vehicle.y + view.aimHeight, dt);

    const { position } = this.camera;
    position.x = vehicle.x + (this.#wanted.x - vehicle.x) * this.#clearance;
    position.z = vehicle.z + (this.#wanted.z - vehicle.z) * this.#clearance;
    position.y = this.#wantedY + (1 - this.#clearance) * tuning.liftWhenClose;
    this.#duckUnderDecks(vehicle, view.aimHeight, jumped ? 1 : blend(tuning.duckResponse, dt));
    const floor = this.#city.ground.heightAt(position.x, position.z, Math.max(vehicle.y, position.y - ABOVE_EVERYTHING_M));
    position.y = Math.max(position.y, floor + tuning.groundClearance);
    this.#aim.set(vehicle.x + forwardX * view.aimAhead, this.#height + view.aimHeight + Math.sin(tilt) * view.aimAhead, vehicle.z + forwardZ * view.aimAhead);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.#aim);
  }

  #duckUnderDecks({ x, y, z }: VehicleState, aimHeight: number, amount: number): void {
    const { position } = this.camera;
    const { here, ahead } = highestEye(this.#city.ground, position, { x, y: y + aimHeight, z }, tuning.deckClearance);
    this.#duck += (Math.max(0, position.y - ahead) - this.#duck) * amount;
    position.y = Math.min(position.y - this.#duck, here);
  }

  #measureRoom(pivotY: number): void {
    this.#openFraction = 1;
    this.#pivotY = pivotY;
    this.#city.walls.forEachNear(this.#pivot.x, this.#pivot.z, WALL_SEARCH_M, this.#checkWall);
  }

  #findTrees(): void {
    this.#city.props.forEachNear(this.#pivot.x, this.#pivot.z, tuning.wreckShot.distance, this.#checkTree);
  }

  #avoidWalls(pivotY: number, dt: number): void {
    this.#measureRoom(pivotY);
    if (this.#shot.isOn) this.#findTrees();
    const isTighter = this.#openFraction < this.#clearance;
    const response = isTighter ? tuning.wallPullIn : tuning.wallRelease;
    this.#clearance += (this.#openFraction - this.#clearance) * blend(response, dt);
    if (this.#openFraction < 1) this.#clearance = Math.min(this.#clearance, this.#openFraction + tuning.wallGrace);
  }

  readonly #checkWall = (wall: Wall): void => {
    if (wall.kind !== "building") return;
    const t = segmentsCross(this.#pivot, this.#wanted, wall.a, wall.b);
    if (t === undefined) return;
    const y = this.#pivotY + (this.#wantedY - this.#pivotY) * t;
    if (y < wall.minY || y > wall.maxY + tuning.wallMargin) return;
    const reach = Math.hypot(this.#wanted.x - this.#pivot.x, this.#wanted.z - this.#pivot.z);
    this.#openFraction = Math.min(this.#openFraction, Math.max(tuning.closestFraction, t - tuning.wallMargin / reach));
  };

  readonly #checkTree = (prop: Prop): void => {
    if (prop.kind !== "tree") return;
    const { t, distanceSquared } = projectOnSegment(prop, this.#pivot, this.#wanted);
    if (t > 0 && distanceSquared < (prop.radius + tuning.treeMargin) ** 2) this.#openFraction = Math.min(this.#openFraction, Math.max(tuning.closestFraction, t));
  };

  #applyShake({ forwardSpeed }: VehicleState, dt: number): void {
    this.#shake = Math.max(0, this.#shake - tuning.shake.decay * dt);
    const rumble = this.#prefersCalm ? 0 : this.#boost * tuning.shake.boost * clamp(forwardSpeed / tuning.fov.fullSpeed, 0, 1);
    const strength = this.#shake ** 2 + rumble;
    if (strength < 1e-4) return;
    const t = this.#time * tuning.shake.rate;
    this.camera.rotateX(wobble(t, 0) * strength * tuning.shake.angle);
    this.camera.rotateY(wobble(t, 7.3) * strength * tuning.shake.angle);
    this.camera.rotateZ(wobble(t, 13.9) * strength * tuning.shake.angle * 1.4);
  }
}

function mixViews(from: ChaseView, to: ChaseView, share: number, out: ChaseView): ChaseView {
  for (const key of VIEW_KEYS) out[key] = from[key] + (to[key] - from[key]) * share;
  return out;
}

function wobble(t: number, phase: number): number {
  return Math.sin(t + phase) * 0.6 + Math.sin(t * 2.3 + phase * 1.7) * 0.4;
}
