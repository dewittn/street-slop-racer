import settings from "../../config/horns.json";
import { readHorn, type HornId } from "../course/horns";
import type { RaceSetup } from "../course/types";
import { findCar } from "./cars";

export type Signal = HornId | "siren";
export type SignalRules = typeof settings.siren;

export class Horn {
  readonly signal: Signal;
  isSounding: boolean;
  blasts: number;
  #isHeld = false;

  constructor(signal: Signal) {
    this.signal = signal;
    this.isSounding = signal === "siren";
    this.blasts = this.isSounding ? 1 : 0;
  }

  get rules(): SignalRules {
    return this.signal === "siren" ? settings.siren : settings.horns[this.signal];
  }

  press(isHeld: boolean): void {
    const isNew = isHeld && !this.#isHeld;
    const wasSounding = this.isSounding;
    this.#isHeld = isHeld;
    if (this.signal !== "siren") this.isSounding = isHeld;
    else if (isNew) this.isSounding = !this.isSounding;
    if (this.isSounding && !wasSounding) this.blasts++;
  }
}

export function signalFor({ carId, horn }: Pick<RaceSetup, "carId" | "horn">): Signal {
  return findCar(carId).hasSiren ? "siren" : readHorn(horn);
}
