import controls from "../../config/controls.json";
import settings from "../../config/big-map.json";
import type { Point } from "../geo/projection";
import { pressedButtons, shapeStick } from "./drive-mapping";

export type MapAction = "pick" | "centre" | "clear" | "close";
export type MapDevice = "keyboard" | "gamepad";
export type MapHandlers = {
  onAction: (action: MapAction) => void;
  onDrag: (right: number, down: number) => void;
  onZoom: (factor: number, at: Point) => void;
  onTap: (at: Point) => void;
};
type Steady = { right: number; down: number; zoom: number };

const { keyboard, gamepad } = controls.map;
const { wheelZoom, pinchZoom, tapSlackPx } = settings.view;
const HELD_CODES = new Set([...Object.values(keyboard.move), ...Object.values(keyboard.zoom)].flat());
const PAD_ACTIONS: readonly MapAction[] = ["pick", "centre", "clear", "close"];
const KEY_ACTIONS = ["centre", "clear"] as const;
const LINE_PX = 20;

export class MapInput {
  readonly #surface: HTMLElement;
  readonly #window: Window;
  readonly #handlers: MapHandlers;
  readonly #keys = new Set<string>();
  readonly #pressed = new Map<number, ReadonlySet<number>>();
  readonly #released = new Set<string>();
  #grabbedAt?: Point;
  #isDragging = false;
  device: MapDevice;

  constructor(surface: HTMLElement, device: MapDevice, handlers: MapHandlers, target: Window = window) {
    this.#surface = surface;
    this.#window = target;
    this.device = device;
    this.#handlers = handlers;
    this.#window.addEventListener("keydown", this.#onKeyDown);
    this.#window.addEventListener("keyup", this.#onKeyUp);
    this.#window.addEventListener("blur", this.#onBlur);
    surface.addEventListener("pointerdown", this.#onGrab);
    surface.addEventListener("pointermove", this.#onMove);
    surface.addEventListener("pointerup", this.#onLetGo);
    surface.addEventListener("wheel", this.#onWheel, { passive: false });
  }

  read(): Steady {
    const { move, zoom } = keyboard;
    const axis = (plus: string[], minus: string[]) => Number(plus.some((code) => this.#keys.has(code))) - Number(minus.some((code) => this.#keys.has(code)));
    const pad = this.#readPads();
    return { right: axis(move.right, move.left) + pad.right, down: axis(move.down, move.up) + pad.down, zoom: axis(zoom.in, zoom.out) + pad.zoom };
  }

  dispose(): void {
    this.#window.removeEventListener("keydown", this.#onKeyDown);
    this.#window.removeEventListener("keyup", this.#onKeyUp);
    this.#window.removeEventListener("blur", this.#onBlur);
    this.#surface.removeEventListener("pointerdown", this.#onGrab);
    this.#surface.removeEventListener("pointermove", this.#onMove);
    this.#surface.removeEventListener("pointerup", this.#onLetGo);
    this.#surface.removeEventListener("wheel", this.#onWheel);
  }

  #readPads(): Steady {
    const total = { right: 0, down: 0, zoom: 0 };
    for (const pad of this.#window.navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      const [right, down] = gamepad.moveAxes.map((index) => this.#onceReleased(`${pad.index} axis ${index}`, shapeStick(pad.axes[index] ?? 0)));
      const [closer, away] = [gamepad.zoomIn, gamepad.zoomOut].map((index) => this.#onceReleased(`${pad.index} button ${index}`, pad.buttons[index]?.value ?? 0));
      total.right += right;
      total.down += down;
      total.zoom += closer - away;
      if (right || down || closer || away) this.device = "gamepad";
      this.#press(pad);
    }
    return total;
  }

  #onceReleased(control: string, value: number): number {
    if (value === 0) this.#released.add(control);
    return this.#released.has(control) ? value : 0;
  }

  #press(pad: Gamepad): void {
    const pressed = pressedButtons(pad);
    const before = this.#pressed.get(pad.index) ?? pressed;
    this.#pressed.set(pad.index, pressed);
    const action = PAD_ACTIONS.find((name) => gamepad[name].some((index) => pressed.has(index) && !before.has(index)));
    if (!action) return;
    this.device = "gamepad";
    this.#handlers.onAction(action);
  }

  #placeOf({ clientX, clientY }: MouseEvent): Point {
    const { left, top } = this.#surface.getBoundingClientRect();
    return { x: clientX - left, z: clientY - top };
  }

  readonly #onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const action = KEY_ACTIONS.find((name) => keyboard[name].includes(event.code));
    const isHeld = HELD_CODES.has(event.code);
    if (!action && !isHeld) return;
    event.preventDefault();
    if (event.repeat) return;
    this.device = "keyboard";
    if (isHeld) this.#keys.add(event.code);
    if (action) this.#handlers.onAction(action);
  };

  readonly #onKeyUp = (event: KeyboardEvent): void => {
    this.#keys.delete(event.code);
  };

  readonly #onBlur = (): void => {
    this.#keys.clear();
  };

  readonly #onGrab = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.#surface.setPointerCapture(event.pointerId);
    this.#grabbedAt = this.#placeOf(event);
    this.#isDragging = false;
  };

  readonly #onMove = (event: PointerEvent): void => {
    if (!this.#grabbedAt || event.buttons === 0) return;
    this.device = "keyboard";
    const at = this.#placeOf(event);
    const [right, down] = [at.x - this.#grabbedAt.x, at.z - this.#grabbedAt.z];
    this.#isDragging ||= Math.hypot(right, down) > tapSlackPx;
    if (!this.#isDragging) return;
    this.#grabbedAt = at;
    this.#handlers.onDrag(right, down);
  };

  readonly #onLetGo = (event: PointerEvent): void => {
    if (this.#grabbedAt && !this.#isDragging) {
      this.device = "keyboard";
      this.#handlers.onTap(this.#placeOf(event));
    }
    this.#grabbedAt = undefined;
  };

  readonly #onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const pixels = event.deltaMode === event.DOM_DELTA_LINE ? event.deltaY * LINE_PX : event.deltaY;
    this.#handlers.onZoom(Math.exp(-pixels * (event.ctrlKey ? pinchZoom : wheelZoom)), this.#placeOf(event));
  };
}
