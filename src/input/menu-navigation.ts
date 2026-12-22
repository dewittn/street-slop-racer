import controls from "../../config/controls.json";
import { pressedButtons, type PadState } from "./drive-mapping";

const { menu } = controls;

export type MenuCommand = "previous" | "next" | "confirm" | "back";

export function menuCommands(pad: PadState): Set<MenuCommand> {
  const pressed = pressedButtons(pad);
  const [stickX = 0, stickY = 0] = pad.axes;
  const commands = new Set<MenuCommand>();
  const has = (indices: number[]) => indices.some((index) => pressed.has(index));
  if (has(Object.values(menu.previous)) || Math.min(stickX, stickY) < -menu.stickThreshold) commands.add("previous");
  if (has(Object.values(menu.next)) || Math.max(stickX, stickY) > menu.stickThreshold) commands.add("next");
  if (has(menu.confirm)) commands.add("confirm");
  if (has(menu.back)) commands.add("back");
  return commands;
}

export function stepIndex(current: number, step: number, count: number): number {
  if (current < 0) return step > 0 ? 0 : count - 1;
  return (current + step + count) % count;
}

export class MenuNavigation {
  readonly #root: HTMLElement;
  readonly #repeatAt = new Map<MenuCommand, number>();
  #updatedAt = -Infinity;

  constructor(root: HTMLElement) {
    this.#root = root;
  }

  update(): void {
    const now = performance.now();
    const isStale = now - this.#updatedAt > menu.staleAfterMs;
    this.#updatedAt = now;
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => !!pad?.connected);
    const held = new Set(pads.flatMap((pad) => [...menuCommands(pad)]));
    for (const command of this.#repeatAt.keys()) if (!held.has(command)) this.#repeatAt.delete(command);
    for (const command of held) this.#handle(command, now, isStale);
  }

  dispose(): void {
    this.#repeatAt.clear();
  }

  #handle(command: MenuCommand, now: number, isStale: boolean): void {
    const due = this.#repeatAt.get(command);
    const isMove = command === "previous" || command === "next";
    if (isStale) {
      this.#repeatAt.set(command, Infinity);
      return;
    }
    if (due !== undefined && (!isMove || now < due)) return;
    this.#repeatAt.set(command, now + (due === undefined ? menu.repeatDelayMs : menu.repeatEveryMs));
    this.#run(command);
  }

  #run(command: MenuCommand): void {
    const buttons = [...this.#root.querySelectorAll("button")].filter(isUsable);
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (command === "back") {
      [...this.#root.querySelectorAll<HTMLElement>("[data-menu-back]")].find(isUsable)?.click();
      return;
    }
    if (buttons.length === 0) return;
    if (command === "confirm" && current >= 0) buttons[current].click();
    else {
      const step = command === "previous" ? -1 : 1;
      const index = command === "confirm" ? 0 : stepIndex(current, step, buttons.length);
      buttons[index].focus({ focusVisible: true } as FocusOptions);
    }
  }
}

function isUsable(element: HTMLElement): boolean {
  return !(element as HTMLButtonElement).disabled && element.getClientRects().length > 0;
}
