import controls from "../../config/controls.json";
import { pressedButtons } from "./drive-mapping";

export type ReplayAction = keyof typeof controls.replay.keyboard;
type Device = "keyboard" | "gamepad";

const { keyboard, gamepad } = controls.replay;
const ACTION_BY_CODE = new Map(Object.entries(keyboard).flatMap(([action, codes]) => codes.map((code) => [code, action as ReplayAction])));
const BUTTON_ACTIONS = Object.entries(gamepad) as [ReplayAction, number[]][];
const PRESS_CODES = new Set(["Space", "Enter"]);

export class ReplayInput {
  readonly #target: Window;
  readonly #onAction: (action: ReplayAction, device: Device) => void;
  readonly #held = new Map<number, ReadonlySet<number>>();

  constructor(target: Window, onAction: (action: ReplayAction, device: Device) => void) {
    this.#target = target;
    this.#onAction = onAction;
    target.addEventListener("keydown", this.#onKeyDown);
  }

  poll(): void {
    for (const pad of this.#target.navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const pressed = pressedButtons(pad);
      const before = this.#held.get(pad.index) ?? pressed;
      this.#held.set(pad.index, pressed);
      const isNew = (index: number) => pressed.has(index) && !before.has(index);
      for (const [action, indices] of BUTTON_ACTIONS) if (indices.some(isNew)) this.#onAction(action, "gamepad");
    }
  }

  dispose(): void {
    this.#target.removeEventListener("keydown", this.#onKeyDown);
  }

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const isOnButton = (event.target as Partial<HTMLElement> | null)?.tagName === "BUTTON";
    const action = ACTION_BY_CODE.get(event.code);
    if (!action || (isOnButton && PRESS_CODES.has(event.code))) return;
    event.preventDefault();
    if (!event.repeat || action === "back" || action === "ahead") this.#onAction(action, "keyboard");
  };
}
