import controls from "../../config/controls.json";
import text from "../../config/text/settings.json";
import unitNames from "../../config/text/units.json";
import type { SettingsStore } from "../settings/settings-store";
import type { Units } from "../settings/units";
import { el, fill } from "./dom";

const { min, max, step } = controls.sensitivity;
const UNITS: readonly Units[] = ["mi", "km"];

export class SettingsPanel {
  readonly element: HTMLElement;
  readonly #settings: SettingsStore;
  readonly #value = el("output", { class: "stepper__value" });
  readonly #less: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #units: Map<Units, HTMLButtonElement>;
  readonly #wallCrashes: Map<boolean, HTMLButtonElement>;
  readonly #ghost: Map<boolean, HTMLButtonElement>;
  readonly #stopListening: () => void;

  constructor(settings: SettingsStore) {
    this.#settings = settings;
    const nudge = (direction: number) => () => settings.change({ steering: settings.steering + direction * step });
    this.#less = settingButton("−", nudge(-1), text.less);
    this.#more = settingButton("+", nudge(1), text.more);
    this.#units = new Map(UNITS.map((units) => [units, settingButton(unitNames[units].label, () => settings.change({ units }))]));
    const wallCrash = (wallCrashes: boolean, label: string) =>
      [wallCrashes, settingButton(label, () => settings.change({ wallCrashes }))] as const;
    this.#wallCrashes = new Map([wallCrash(true, text.wrecks), wallCrash(false, text.bounces)]);
    const ghostChoice = (ghost: boolean, label: string) => [ghost, settingButton(label, () => settings.change({ ghost }))] as const;
    this.#ghost = new Map([ghostChoice(true, text.ghostOn), ghostChoice(false, text.ghostOff)]);
    this.element = el("section", { class: "settings", attributes: { "aria-label": text.title } }, [
      group(text.steering, [el("div", { class: "stepper" }, [this.#less, this.#value, this.#more])], text.steeringHint),
      group(text.units, [el("div", { class: "settings__units" }, [...this.#units.values()])]),
      group(text.wallCrashes, [el("div", { class: "settings__units" }, [...this.#wallCrashes.values()])], text.wallCrashesHint),
      group(text.ghost, [el("div", { class: "settings__units" }, [...this.#ghost.values()])], text.ghostHint),
    ]);
    this.#stopListening = settings.onChange(() => this.#show());
    this.#show();
  }

  dispose(): void {
    this.#stopListening();
  }

  #show(): void {
    const { steering, units, wallCrashes, ghost } = this.#settings;
    this.#value.textContent = fill(text.percent, { value: Math.round(steering * 100) });
    this.#less.setAttribute("aria-disabled", String(steering <= min));
    this.#more.setAttribute("aria-disabled", String(steering >= max));
    for (const [name, button] of this.#units) button.setAttribute("aria-pressed", String(name === units));
    for (const [wrecks, button] of this.#wallCrashes) button.setAttribute("aria-pressed", String(wrecks === wallCrashes));
    for (const [isOn, button] of this.#ghost) button.setAttribute("aria-pressed", String(isOn === ghost));
  }
}

function group(label: string, content: HTMLElement[], hint?: string): HTMLElement {
  return el("div", { class: "settings__group", attributes: { role: "group", "aria-label": label } }, [
    el("div", { class: "settings__label", text: label }),
    ...content,
    ...(hint ? [el("p", { class: "settings__hint", text: hint })] : []),
  ]);
}

function settingButton(label: string, onClick: () => void, name?: string): HTMLButtonElement {
  return el("button", {
    class: "settings__button",
    text: label,
    attributes: { type: "button", ...(name ? { "aria-label": name } : {}) },
    on: { click: onClick },
  });
}
