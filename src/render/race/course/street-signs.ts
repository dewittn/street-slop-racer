import * as THREE from "three";
import tuning from "../../../../config/street-signs.json";
import type { StreetGuide } from "../../../sim/street-guide";
import type { Racer } from "../../../sim/types";
import type { City } from "../../../world/city";
import type { CrossStreet } from "../../../world/cross-streets";
import { blend } from "../easing";
import { SignPlate, signWords } from "./sign-plate";
import { stackSigns } from "./sign-stack";

type Driver = Pick<Racer, "isWrecked" | "finishTime"> & { vehicle: Pick<Racer["vehicle"], "vx" | "vz"> };
type Board = { plate: SignPlate; key: string; street?: CrossStreet; y: number; opacity: number; share: number; isWanted: boolean; isCrowdedOut: boolean };

const { shown, leastShare, response, paint } = tuning;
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
      y: 0,
      opacity: 0,
      share: leastShare.later,
      isWanted: false,
      isCrowdedOut: false,
    }));
    this.group.add(...this.#boards.map(({ plate }) => plate.mesh));
    void document.fonts.load(paint.font).then(() => {
      for (const { plate, key } of this.#boards) if (key) plate.repaint();
    }, reportError);
  }

  update(driver: Racer, camera: THREE.PerspectiveCamera, dt: number): void {
    const wanted = streetsToShow(this.#guide.ahead, driver);
    const byKey = new Map(wanted.map((street) => [keyOf(street), street]));
    for (const board of this.#boards) board.street = byKey.get(board.key) ?? board.street;
    for (const [key, street] of byKey) if (!this.#boards.some((board) => board.key === key)) this.#putUp(key, street);
    const nearest = wanted[0]?.metres;
    for (const board of this.#boards) {
      board.isWanted = byKey.has(board.key);
      this.#ease(board, board.street?.metres === nearest, dt);
    }
    this.#place(camera);
  }

  dispose(): void {
    this.#geometry.dispose();
    for (const { plate } of this.#boards) plate.dispose();
  }

  #putUp(key: string, street: CrossStreet): void {
    const free = this.#boards.reduce((a, b) => (b.opacity < a.opacity ? b : a));
    const { ground } = this.#city;
    const { x, z } = street.at;
    Object.assign(free, { key, street, opacity: 0, share: leastShare.later, isCrowdedOut: false });
    free.y = ground.heightAt(x, z, street.isRaised ? Infinity : ground.terrain.at(x, z));
    free.plate.write(signWords(street), street.isWanted);
  }

  #ease(board: Board, isNext: boolean, dt: number): void {
    board.opacity += ((board.isWanted && !board.isCrowdedOut ? 1 : 0) - board.opacity) * blend(response.fade, dt);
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
    const signs = placed.map(({ board: { plate, share, y, isWanted, isCrowdedOut }, street: { at, side, metres } }) => {
      return { at: { ...at, y }, side, metres, aspect: plate.aspect, leastShare: share, isLeaving: !isWanted, isCrowdedOut };
    });
    const { x: forwardX, y: rise, z: forwardZ } = camera.getWorldDirection(this.#forward);
    const tilt = rise / Math.max(LEAST_RUN, Math.hypot(forwardX, forwardZ));
    const viewer = { x: position.x, y: position.y, z: position.z, tilt, tanHalfFov: Math.tan(THREE.MathUtils.degToRad(fov / 2)) };
    stackSigns(signs, viewer).forEach(({ x, y, z, width, height, isCrowdedOut }, i) => {
      const { board } = placed[i];
      const { mesh } = board.plate;
      board.isCrowdedOut = isCrowdedOut;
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

function keyOf({ name, side, at, isWanted = false }: CrossStreet): string {
  return `${name}|${side}|${isWanted}|${Math.round(at.x)}|${Math.round(at.z)}`;
}
