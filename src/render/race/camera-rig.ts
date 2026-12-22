import * as THREE from "three";
import look from "../../../config/race-look.json";
import { segmentsCross } from "../../geo/polyline";
import type { RaceEvent, VehicleState } from "../../sim/types";
import type { City, Wall } from "../../world/city";
import type { CarRig } from "./cars/car-rig";
import { blend, clamp, wrapAngle } from "./easing";
import { prefersCalm } from "./prefers-calm";

type ChaseView = { distance: number; height: number; aimHeight: number; aimAhead: number };

const { camera: tuning } = look;
const VIEWS = ["chase", "far", "bonnet"] as const;
const WALL_SEARCH_M = 14;
const JUMP_M = 14;
const ABOVE_EVERYTHING_M = 3;

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  readonly #city: City;
  readonly #prefersCalm = prefersCalm();
  #viewIndex = 0;
  #yaw = 0;
  #slope = 0;
  #height = 0;
  #clearance = 1;
  #shake = 0;
  #boost = 0;
  #time = 0;
  readonly #lastPosition = new THREE.Vector3(Infinity, 0, 0);
  readonly #pivot = { x: 0, z: 0 };
  readonly #wanted = { x: 0, z: 0 };
  #pivotY = 0;
  #wantedY = 0;
  #openFraction = 1;
  #crestLift = 0;
  readonly #aim = new THREE.Vector3();
  readonly #bonnetPoint = [0, tuning.bonnet.height, tuning.bonnet.z];

  constructor(city: City, aspect: number) {
    this.#city = city;
    this.camera = new THREE.PerspectiveCamera(tuning.fov.resting, aspect, tuning.near, tuning.far);
  }

  cycle(): void {
    this.#viewIndex = (this.#viewIndex + 1) % VIEWS.length;
    this.#lastPosition.x = Infinity;
  }

  react(events: readonly RaceEvent[]): void {
    for (const event of events) {
      if (event.type === "crash" && event.isPlayer) this.#addShake(tuning.shake.crash * clamp(event.severity, 0.25, 1));
      if (event.type === "landing" && event.isPlayer) this.#addShake(tuning.shake.landing * Math.min(1, event.airTime));
      if (event.type === "respawn" && event.isPlayer) this.#lastPosition.x = Infinity;
    }
  }

  update(vehicle: VehicleState, car: CarRig, dt: number): void {
    const jumped = Math.hypot(vehicle.x - this.#lastPosition.x, vehicle.z - this.#lastPosition.z) > JUMP_M;
    this.#lastPosition.set(vehicle.x, vehicle.y, vehicle.z);
    this.#time += dt;
    this.#boost += ((vehicle.isBoosting ? 1 : 0) - this.#boost) * blend(tuning.boostResponse, dt);
    this.#widen(vehicle, jumped ? 1 : blend(tuning.fov.response, dt));
    if (VIEWS[this.#viewIndex] === "bonnet") this.#rideBonnet(car);
    else this.#chase(vehicle, jumped, dt);
    this.#applyShake(vehicle, dt);
    this.camera.updateMatrixWorld();
  }

  #addShake(amount: number): void {
    if (this.#prefersCalm) return;
    this.#shake = Math.min(1, this.#shake + amount);
  }

  #widen({ forwardSpeed }: VehicleState, amount: number): void {
    const { resting, atSpeed, boost, fullSpeed } = tuning.fov;
    const pace = clamp(Math.abs(forwardSpeed) / fullSpeed, 0, 1);
    const target = resting + (atSpeed - resting) * pace + boost * this.#boost;
    this.camera.fov += (target - this.camera.fov) * amount;
    this.camera.updateProjectionMatrix();
  }

  #rideBonnet(car: CarRig): void {
    const { aimAhead, aimDrop } = tuning.bonnet;
    car.bodyPoint(this.#bonnetPoint, this.camera.position);
    this.#aim.set(0, tuning.bonnet.height - aimDrop, tuning.bonnet.z - aimAhead).applyMatrix4(car.body);
    this.camera.up.set(car.body.elements[4], car.body.elements[5], car.body.elements[6]);
    this.camera.lookAt(this.#aim);
  }

  #chase(vehicle: VehicleState, jumped: boolean, dt: number): void {
    const view: ChaseView = this.#viewIndex === 0 ? tuning.chase : tuning.farChase;
    const isReversing = vehicle.forwardSpeed < -1;
    const slide = isReversing ? 0 : clamp(vehicle.slipAngle, -tuning.maxSlide, tuning.maxSlide) * tuning.followVelocity;
    const targetYaw = vehicle.heading + slide;
    const slopeTarget = vehicle.isGrounded ? vehicle.pitch : this.#slope;
    this.#yaw += wrapAngle(targetYaw - this.#yaw) * (jumped ? 1 : blend(tuning.yawResponse, dt));
    this.#slope += (slopeTarget - this.#slope) * (jumped ? 1 : blend(tuning.slopeResponse, dt));
    this.#height += (vehicle.y - this.#height) * (jumped ? 1 : blend(tuning.heightResponse, dt));
    this.#height = clamp(this.#height, vehicle.y - tuning.maxHeightLag, vehicle.y + tuning.maxHeightLag);
    this.#clearance = jumped ? 1 : this.#clearance;

    const forwardX = Math.sin(this.#yaw);
    const forwardZ = -Math.cos(this.#yaw);
    const distance = view.distance * (1 + this.#boost * tuning.boostPullBack);
    const tilt = this.#slope * tuning.followSlope;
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
    const floor = this.#city.ground.heightAt(position.x, position.z, Math.max(vehicle.y, position.y - ABOVE_EVERYTHING_M));
    position.y = Math.max(position.y, floor + tuning.groundClearance);
    const lift = this.#crestLiftFor(vehicle);
    this.#crestLift += (lift - this.#crestLift) * (jumped ? 1 : blend(lift > this.#crestLift ? tuning.crest.rise : tuning.crest.fall, dt));
    position.y += this.#crestLift;
    this.#aim.set(vehicle.x + forwardX * view.aimAhead, this.#height + view.aimHeight + Math.sin(tilt) * view.aimAhead, vehicle.z + forwardZ * view.aimAhead);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.#aim);
  }

  #crestLiftFor({ x, y, z, isGrounded }: VehicleState): number {
    const { rearM, nearestM, samples, margin, maxLift } = tuning.crest;
    const { position } = this.camera;
    const reach = Math.hypot(position.x - x, position.z - z);
    const span = reach - rearM;
    if (span <= nearestM) return 0;
    const stepX = (position.x - x) / reach;
    const stepZ = (position.z - z) / reach;
    const groundAt = (distance: number) => this.#city.ground.heightAt(x + stepX * distance, z + stepZ * distance, y);
    const tyreY = isGrounded ? groundAt(rearM) : y;
    let neededY = position.y;
    for (let i = 0; i < samples; i++) {
      const distance = nearestM + ((span - nearestM) * i) / samples;
      const slope = (groundAt(rearM + distance) - tyreY) / distance;
      neededY = Math.max(neededY, tyreY + slope * span + margin);
    }
    return Math.min(maxLift, neededY - position.y);
  }

  #avoidWalls(pivotY: number, dt: number): void {
    this.#openFraction = 1;
    this.#pivotY = pivotY;
    this.#city.walls.forEachNear(this.#pivot.x, this.#pivot.z, WALL_SEARCH_M, this.#checkWall);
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

function wobble(t: number, phase: number): number {
  return Math.sin(t + phase) * 0.6 + Math.sin(t * 2.3 + phase * 1.7) * 0.4;
}
