import * as THREE from "three";
import look from "../../../config/race-look.json";
import settings from "../../../config/replay.json";
import type { CameraPose, ShotKind } from "../../replay/shots";
import { prefersCalm } from "./prefers-calm";

const { near, far, fov } = look.camera;

export class ReplayCamera {
  readonly camera = new THREE.PerspectiveCamera(fov.resting, 1, near, far);
  readonly #aim = new THREE.Vector3();
  readonly #isCalm = prefersCalm();

  point({ eye, aim, up, fov: angle }: CameraPose, kind: ShotKind, time: number): void {
    this.camera.position.set(eye.x, eye.y, eye.z);
    this.camera.up.set(up.x, up.y, up.z);
    this.camera.lookAt(this.#aim.set(aim.x, aim.y, aim.z));
    if (kind === "trackside" && !this.#isCalm) this.#sway(time, angle);
    this.camera.fov = angle;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  #sway(time: number, angle: number): void {
    const amount = settings.trackside.sway * (angle / settings.trackside.fov[1]);
    this.camera.rotateX((Math.sin(time * 1.7) + Math.sin(time * 4.1) * 0.4) * amount);
    this.camera.rotateY((Math.sin(time * 1.3 + 2) + Math.sin(time * 3.3) * 0.4) * amount);
  }
}
