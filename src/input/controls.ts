import controls from "../../config/controls.json";
import { LOOK_AHEAD, type Look } from "../render/race/look-around";
import type { DriveInput } from "../sim/types";
import { gamepadDrive, keyboardDrive, padSignature, pressedButtons } from "./drive-mapping";
import { gamepadLook, keyboardLook } from "./look-mapping";

export type MenuAction = "pause" | "camera" | "respawn" | "mute" | "map";

type PadMemory = { pressed: Set<number>; signature: string };

const { keyboard, gamepad } = controls;
const { left, right, behind } = keyboard.look;
const HELD_CODES = new Set([...Object.values(keyboard.drive), left, right, behind].flat());
const ACTION_BY_CODE = new Map(
  Object.entries(keyboard.actions).flatMap(([action, codes]) => codes.map((code) => [code, action as MenuAction])),
);
const TEXT_ENTRY = new Set(["INPUT", "SELECT", "TEXTAREA"]);

export class Controls {
  readonly #target: Window;
  readonly #onAction: (action: MenuAction) => unknown;
  readonly #keys = new Set<string>();
  readonly #memory = new Map<number, PadMemory>();
  #padIndex: number | undefined;
  #usesGamepad = false;
  #steer = 0;
  #look = LOOK_AHEAD;

  constructor(target: Window, onAction: (action: MenuAction) => unknown) {
    this.#target = target;
    this.#onAction = onAction;
    target.addEventListener("keydown", this.#onKeyDown);
    target.addEventListener("keyup", this.#onKeyUp);
    target.addEventListener("blur", this.#onBlur);
  }

  get usesGamepad(): boolean {
    return this.#usesGamepad;
  }

  get look(): Look {
    return this.#look;
  }

  read(dt: number, sensitivity: number): DriveInput {
    const pad = this.#pollPads();
    this.#look = this.#usesGamepad && pad ? gamepadLook(pad) : keyboardLook(this.#keys);
    const keys = keyboardDrive(this.#keys, this.#steer, dt, sensitivity);
    this.#steer = keys.steer;
    if (!this.#usesGamepad || !pad) return keys;
    this.#steer = 0;
    return gamepadDrive(pad, sensitivity);
  }

  rumble(strength: number, milliseconds: number): void {
    if (!this.#usesGamepad || this.#padIndex === undefined) return;
    const actuator = this.#target.navigator.getGamepads()[this.#padIndex]?.vibrationActuator;
    const magnitude = Math.min(1, Math.max(0, strength));
    actuator
      ?.playEffect("dual-rumble", {
        duration: milliseconds,
        strongMagnitude: magnitude,
        weakMagnitude: magnitude * gamepad.rumble.weakRatio,
      })
      .catch(() => undefined);
  }

  dispose(): void {
    this.#target.removeEventListener("keydown", this.#onKeyDown);
    this.#target.removeEventListener("keyup", this.#onKeyUp);
    this.#target.removeEventListener("blur", this.#onBlur);
    this.#keys.clear();
  }

  #pollPads(): Gamepad | undefined {
    const pads = [...(this.#target.navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => !!pad?.connected);
    for (const pad of pads) this.#watchPad(pad);
    const active = pads.find((pad) => pad.index === this.#padIndex);
    if (!active) {
      this.#padIndex = undefined;
      this.#usesGamepad = false;
    }
    return active;
  }

  #watchPad(pad: Gamepad): void {
    const previous = this.#memory.get(pad.index) ?? { pressed: new Set<number>(), signature: "" };
    const next = { pressed: pressedButtons(pad), signature: padSignature(pad) };
    this.#memory.set(pad.index, next);
    if (next.signature !== "" && next.signature !== previous.signature) {
      this.#padIndex = pad.index;
      this.#usesGamepad = true;
    }
    for (const [action, indices] of Object.entries(gamepad.actions)) {
      const isNew = indices.some((index) => next.pressed.has(index) && !previous.pressed.has(index));
      if (isNew) this.#onAction(action as MenuAction);
    }
  }

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = (event.target as Partial<HTMLElement> | null)?.tagName ?? "";
    if (TEXT_ENTRY.has(tag)) return;
    const action = ACTION_BY_CODE.get(event.code);
    const isHeld = HELD_CODES.has(event.code);
    if (!action && !isHeld) return;
    this.#usesGamepad = false;
    if (action && !event.repeat && this.#onAction(action) === true) event.preventDefault();
    if (!isHeld || tag === "BUTTON") return;
    event.preventDefault();
    this.#keys.add(event.code);
  };

  readonly #onKeyUp = (event: KeyboardEvent): void => {
    this.#keys.delete(event.code);
  };

  readonly #onBlur = (): void => {
    this.#keys.clear();
    this.#steer = 0;
  };
}
