import controls from "../../config/controls.json";
import settings from "../../config/replay.json";
import type { FreeMove } from "../replay/free-camera";
import { pressedButtons, shapeStick } from "./drive-mapping";

export type PhotoAction = "save" | "leave";
type Device = "keyboard" | "gamepad";

const { keyboard, gamepad } = controls.photo;
const { moveMps, fastFactor, turnPerSecond, turnPerPixel, zoomPerSecond, zoomPerWheel } = settings.photo;
const ACTIONS: readonly PhotoAction[] = ["save", "leave"];
const HELD_CODES = new Set([keyboard.move, keyboard.look, keyboard.zoom].flatMap((group) => Object.values(group).flat()).concat(keyboard.fast));

export class PhotoInput {
  readonly #surface: HTMLElement;
  readonly #onAction: (action: PhotoAction) => void;
  readonly #keys = new Set<string>();
  readonly #pads = new Map<number, ReadonlySet<number>>();
  readonly #dragged = { turn: 0, tilt: 0, zoom: 0 };
  device: Device;

  constructor(surface: HTMLElement, device: Device, onAction: (action: PhotoAction) => void) {
    this.#surface = surface;
    this.device = device;
    this.#onAction = onAction;
    window.addEventListener("keydown", this.#onKeyDown);
    window.addEventListener("keyup", this.#onKeyUp);
    window.addEventListener("blur", this.#onBlur);
    surface.addEventListener("pointerdown", this.#onGrab);
    surface.addEventListener("pointermove", this.#onDrag);
    surface.addEventListener("wheel", this.#onWheel, { passive: false });
  }

  read(dt: number): FreeMove {
    const { move, look, zoom, fast } = keyboard;
    const axis = (plus: string[], minus: string[]) => Number(this.#isHeld(plus)) - Number(this.#isHeld(minus));
    const pad = this.#readPads();
    const reach = moveMps * dt * (this.#isHeld(fast) || pad.isFast ? fastFactor : 1);
    const { turn, tilt, zoom: wheel } = this.#dragged;
    Object.assign(this.#dragged, { turn: 0, tilt: 0, zoom: 0 });
    return {
      forward: (axis(move.forward, move.back) + pad.forward) * reach,
      right: (axis(move.right, move.left) + pad.right) * reach,
      up: (axis(move.up, move.down) + pad.up) * reach,
      turn: (axis(look.right, look.left) + pad.turn) * turnPerSecond * dt + turn,
      tilt: (axis(look.up, look.down) + pad.tilt) * turnPerSecond * dt + tilt,
      zoom: (axis(zoom.in, zoom.out) + pad.zoom) * zoomPerSecond * dt + wheel,
    };
  }

  dispose(): void {
    window.removeEventListener("keydown", this.#onKeyDown);
    window.removeEventListener("keyup", this.#onKeyUp);
    window.removeEventListener("blur", this.#onBlur);
    this.#surface.removeEventListener("pointerdown", this.#onGrab);
    this.#surface.removeEventListener("pointermove", this.#onDrag);
    this.#surface.removeEventListener("wheel", this.#onWheel);
  }

  #isHeld(codes: readonly string[]): boolean {
    return codes.some((code) => this.#keys.has(code));
  }

  #readPads() {
    const total = { forward: 0, right: 0, up: 0, turn: 0, tilt: 0, zoom: 0, isFast: false };
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const stick = (index: number) => shapeStick(pad.axes[index] ?? 0);
      const value = (index: number) => pad.buttons[index]?.value ?? 0;
      const [strafe, advance] = gamepad.moveAxes.map(stick);
      const [turn, tilt] = gamepad.lookAxes.map(stick);
      total.right += strafe;
      total.forward -= advance;
      total.turn += turn;
      total.tilt -= tilt;
      total.up += value(gamepad.up) - value(gamepad.down);
      total.zoom += value(gamepad.zoomIn) - value(gamepad.zoomOut);
      total.isFast ||= value(gamepad.fast) > 0;
      if (strafe || advance || turn || tilt) this.device = "gamepad";
      this.#pressPad(pad);
    }
    return total;
  }

  #pressPad(pad: Gamepad): void {
    const pressed = pressedButtons(pad);
    const before = this.#pads.get(pad.index) ?? pressed;
    this.#pads.set(pad.index, pressed);
    for (const action of ACTIONS) if (gamepad[action].some((index) => pressed.has(index) && !before.has(index))) this.#onAction(action);
  }

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const isOnButton = (event.target as Partial<HTMLElement> | null)?.tagName === "BUTTON";
    if (HELD_CODES.has(event.code)) {
      this.#keys.add(event.code);
      this.device = "keyboard";
      event.preventDefault();
    }
    const action = ACTIONS.find((name) => keyboard[name].includes(event.code));
    if (!action || event.repeat || (isOnButton && action === "save")) return;
    event.preventDefault();
    this.#onAction(action);
  };

  readonly #onKeyUp = (event: KeyboardEvent): void => {
    this.#keys.delete(event.code);
  };

  readonly #onBlur = (): void => {
    this.#keys.clear();
  };

  readonly #onGrab = (event: PointerEvent): void => {
    if (event.target === this.#surface) this.#surface.setPointerCapture(event.pointerId);
  };

  readonly #onDrag = (event: PointerEvent): void => {
    if (event.buttons === 0 || !this.#surface.hasPointerCapture(event.pointerId)) return;
    this.device = "keyboard";
    this.#dragged.turn -= event.movementX * turnPerPixel;
    this.#dragged.tilt += event.movementY * turnPerPixel;
  };

  readonly #onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.#dragged.zoom -= event.deltaY * zoomPerWheel;
  };
}
