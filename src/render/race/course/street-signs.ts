import * as THREE from "three";
import tuning from "../../../../config/street-signs.json";
import { distance } from "../../../geo/polyline";
import type { Point } from "../../../geo/projection";
import type { StreetGuide } from "../../../sim/street-guide";
import type { Racer } from "../../../sim/types";
import type { City } from "../../../world/city";
import type { CrossStreet } from "../../../world/cross-streets";
import { onceFontLoads } from "../../painted-texture";
import { blend } from "../easing";
import { SignPlate, signWords } from "./sign-plate";
import { hangFor, layOutSigns, type Hang } from "./sign-layout";

type Driver = Pick<Racer, "isWrecked" | "finishTime"> & { vehicle: Pick<Racer["vehicle"], "vx" | "vz"> };
type Board = { plate: SignPlate; key: string; street?: CrossStreet; hang: Hang; y: number; opacity: number; share: number; isWanted: boolean; isHeldBack: boolean };

const { shown, leastShare, response, leastFacing, paint } = tuning;
const SPARE_BOARDS = 3;
const HIDDEN_BELOW = 0.01;
const LEAST_RUN = 0.01;

export class StreetSigns {
  readonly group = new THREE.Group();
  readonly #city: City;
  readonly #guide: StreetGuide;
  readonly #geometry = new THREE.PlaneGeometry(1, 1);
  readonly #boards: Board[];
  readonly #forward = new THREE.Vector3();

  constructor(city: City, guide: StreetGuide, dimming = 1) {
    this.#city = city;
    this.#guide = guide;
    this.#boards = Array.from({ length: shown.most + SPARE_BOARDS }, () => ({
      plate: new SignPlate(this.#geometry, tuning.brightness * dimming),
      key: "",
      hang: "middle",
      y: 0,
      opacity: 0,
      share: leastShare.later,
      isWanted: false,
      isHeldBack: false,
    }));
    this.group.add(...this.#boards.map(({ plate }) => plate.mesh));
    onceFontLoads(paint.font, () => {
      for (const { plate, key } of this.#boards) if (key) plate.repaint();
    });
  }

  update(driver: Racer, camera: THREE.PerspectiveCamera, dt: number): void {
    if (!isFacingAhead(camera.getWorldDirection(this.#forward), driver.vehicle.heading)) {
      this.#takeDown();
      return;
    }
    const wanted = streetsToShow(this.#guide.ahead, driver);
    const byKey = new Map(wanted.map((street) => [keyOf(street), street]));
    for (const board of this.#boards) board.street = byKey.get(board.key) ?? board.street;
    for (const board of this.#boards) board.isWanted = byKey.has(board.key);
    for (const [key, street] of byKey) if (!this.#boards.some((board) => board.key === key)) this.#putUp(key, street);
    const nearest = wanted[0]?.metres;
    for (const board of this.#boards) {
      this.#ease(board, board.street?.metres === nearest, dt);
    }
    this.#place(camera);
  }

  dispose(): void {
    this.#geometry.dispose();
    for (const { plate } of this.#boards) plate.dispose();
  }

  #takeDown(): void {
    for (const board of this.#boards) {
      board.opacity = 0;
      board.plate.mesh.visible = false;
    }
  }

  #putUp(key: string, street: CrossStreet): void {
    const free = this.#boards.reduce((a, b) => (b.opacity < a.opacity ? b : a));
    const { ground } = this.#city;
    const { x, z } = street.at;
    const hang = this.#hangOf(street);
    Object.assign(free, { key, street, hang, opacity: 0, share: leastShare.later, isWanted: true, isHeldBack: false });
    free.y = ground.heightAt(x, z, street.isRaised ? Infinity : ground.terrain.at(x, z));
    free.plate.write(signWords(street), street.isWanted);
  }

  #hangOf(street: CrossStreet): Hang {
    const twin = this.#boards.find((board) => board.street?.name === street.name && distance(board.street.at, street.at) < shown.sameStreetM);
    if (twin && (street.side === "both" || street.side === twin.hang)) return twin.hang;
    return hangFor(street, this.#boards.filter(({ isWanted }) => isWanted).map(({ hang }) => hang));
  }

  #ease(board: Board, isNext: boolean, dt: number): void {
    board.opacity += ((board.isWanted && !board.isHeldBack ? 1 : 0) - board.opacity) * blend(response.fade, dt);
    board.share += ((isNext ? leastShare.next : leastShare.later) - board.share) * blend(response.size, dt);
    board.plate.mesh.visible = board.opacity > HIDDEN_BELOW;
    board.plate.mesh.material.opacity = board.opacity;
  }

  #place(camera: THREE.PerspectiveCamera): void {
    const { position, fov } = camera;
    const placed = this.#boards.flatMap((board) => {
      const { street, isWanted, plate } = board;
      return street && (isWanted || plate.mesh.visible) ? [{ board, street }] : [];
    });
    const signs = placed.map(({ board: { plate, hang, share, y, isWanted, isHeldBack }, street: { at, kerbs, metres } }) => {
      const spot = (hang === "middle" ? undefined : kerbs[hang]) ?? at;
      return { at: { ...spot, y }, hang, metres, aspect: plate.aspect, leastShare: share, isLeaving: !isWanted, isHeldBack };
    });
    const { x: forwardX, y: rise, z: forwardZ } = camera.getWorldDirection(this.#forward);
    const run = Math.max(LEAST_RUN, Math.hypot(forwardX, forwardZ));
    const forward = { x: forwardX / run, z: forwardZ / run };
    const viewer = { x: position.x, y: position.y, z: position.z, forward, tilt: rise / run, tanHalfFov: Math.tan(THREE.MathUtils.degToRad(fov / 2)) };
    layOutSigns(signs, viewer).forEach(({ x, y, z, width, height, isHeldBack }, i) => {
      const { board } = placed[i];
      const { mesh } = board.plate;
      board.isHeldBack = isHeldBack;
      mesh.position.set(x, y, z);
      mesh.scale.set(width, height, 1);
      mesh.quaternion.copy(camera.quaternion);
    });
  }
}

export function streetsToShow(ahead: readonly CrossStreet[], { vehicle, isWrecked, finishTime }: Driver): CrossStreet[] {
  if (isWrecked || finishTime !== undefined) return [];
  const reach = Math.max(shown.leastM, Math.hypot(vehicle.vx, vehicle.vz) * shown.seconds);
  return ahead.filter(({ metres }) => metres > shown.passedM && metres < reach).slice(0, shown.most);
}

export function isFacingAhead({ x, z }: Point, heading: number): boolean {
  return x * Math.sin(heading) - z * Math.cos(heading) > leastFacing * Math.hypot(x, z);
}

function keyOf({ name, side, at, isWanted = false }: CrossStreet): string {
  return `${name}|${side}|${isWanted}|${Math.round(at.x)}|${Math.round(at.z)}`;
}
