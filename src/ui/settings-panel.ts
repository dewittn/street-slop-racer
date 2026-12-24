import controls from "../../config/controls.json";
import text from "../../config/text/settings.json";
import unitNames from "../../config/text/units.json";
import type { Settings, SettingsStore } from "../settings/settings-store";
import type { Units } from "../settings/units";
import { el, fill } from "./dom";

const { min, max, step } = controls.sensitivity;
const UNITS: readonly Units[] = ["mi", "km"];

export type SwitchName = { [Name in keyof Settings]: Settings[Name] extends boolean ? Name : never }[keyof Settings];
type Switch = { name: SwitchName; label: string; on: string; off: string; hint: string };

const SWITCHES: readonly Switch[] = [
  { name: "sound", label: text.sound, on: text.soundOn, off: text.soundOff, hint: text.soundHint },
  { name: "wallCrashes", label: text.wallCrashes, on: text.wrecks, off: text.bounces, hint: text.wallCrashesHint },
  { name: "carBounces", label: text.carBounces, on: text.bouncesBack, off: text.ploughsThrough, hint: text.carBouncesHint },
  { name: "ghost", label: text.ghost, on: text.ghostOn, off: text.ghostOff, hint: text.ghostHint },
];

export class SettingsPanel {
  readonly element: HTMLElement;
  readonly #settings: SettingsStore;
  readonly #value = el("output", { class: "stepper__value" });
  readonly #less: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #units: Map<Units, HTMLButtonElement>;
  readonly #switches: { name: SwitchName; isOn: boolean; button: HTMLButtonElement }[] = [];
  readonly #stopListening: () => void;

  constructor(settings: SettingsStore, leftOut: readonly SwitchName[] = []) {
    this.#settings = settings;
    const nudge = (direction: number) => () => settings.change({ steering: settings.steering + direction * step });
    this.#less = settingButton("−", nudge(-1), text.less);
    this.#more = settingButton("+", nudge(1), text.more);
    this.#units = new Map(UNITS.map((units) => [units, settingButton(unitNames[units].label, () => settings.change({ units }))]));
    this.element = el("section", { class: "settings", attributes: { "aria-label": text.title } }, [
      group(text.steering, [el("div", { class: "stepper" }, [this.#less, this.#value, this.#more])], text.steeringHint),
      group(text.units, [el("div", { class: "settings__units" }, [...this.#units.values()])]),
      ...SWITCHES.filter(({ name }) => !leftOut.includes(name)).map((choice) => this.#switchGroup(choice)),
    ]);
    this.#stopListening = settings.onChange(() => this.#show());
    this.#show();
  }

  #switchGroup({ name, label, on, off, hint }: Switch): HTMLElement {
    const choices = [{ isOn: true, label: on }, { isOn: false, label: off }].map(({ isOn, label: choice }) => {
      const button = settingButton(choice, () => this.#settings.change({ [name]: isOn }));
      this.#switches.push({ name, isOn, button });
      return button;
    });
    return group(label, [el("div", { class: "settings__units" }, choices)], hint);
  }

  dispose(): void {
    this.#stopListening();
  }

  #show(): void {
    const { steering, units } = this.#settings;
    this.#value.textContent = fill(text.percent, { value: Math.round(steering * 100) });
    this.#less.setAttribute("aria-disabled", String(steering <= min));
    this.#more.setAttribute("aria-disabled", String(steering >= max));
    for (const [name, button] of this.#units) button.setAttribute("aria-pressed", String(name === units));
    for (const { name, isOn, button } of this.#switches) button.setAttribute("aria-pressed", String(isOn === this.#settings[name]));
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
