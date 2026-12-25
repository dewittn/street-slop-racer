import look from "../../../config/race-look.json";
import { blend, wrapAngle } from "./easing";

export type Look = { readonly turn: number; readonly isCut: boolean };

export const LOOK_AHEAD: Look = { turn: 0, isCut: false };
const { response } = look.camera.lookAround;
const STRAIGHT_AHEAD = 1e-3;

export class LookAround {
  turn = 0;
  #wasCut = false;

  update({ turn, isCut }: Look, dt: number): void {
    const share = isCut || this.#wasCut ? 1 : blend(response, dt);
    this.#wasCut = isCut;
    this.turn = wrapAngle(this.turn + wrapAngle(turn - this.turn) * share);
    if (turn === 0 && Math.abs(this.turn) < STRAIGHT_AHEAD) this.turn = 0;
  }
}
