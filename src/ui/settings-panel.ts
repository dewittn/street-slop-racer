import controls from "../../config/controls.json";
import text from "../../config/text/settings.json";
import unitNames from "../../config/text/units.json";
import { CAR_HITS, type Settings, type SettingsStore } from "../settings/settings-store";
import type { Units } from "../settings/units";
import { el, fill } from "./dom";

const { min, max, step } = controls.sensitivity;
const UNITS: readonly Units[] = ["mi", "km"];

export type ChoiceName = Exclude<keyof Settings, "steering" | "units">;
type Option = { value: Settings[ChoiceName]; label: string };
type Choice = { name: ChoiceName; label: string; options: readonly Option[]; hint: string };

const CHOICES: readonly Choice[] = [
  { name: "sound", label: text.sound, options: onOrOff(text.soundOn, text.soundOff), hint: text.soundHint },
  { name: "wallCrashes", label: text.wallCrashes, options: onOrOff(text.wrecks, text.bounces), hint: text.wallCrashesHint },
  { name: "carHits", label: text.carHits, options: CAR_HITS.map((value) => ({ value, label: text[value] })), hint: text.carHitsHint },
  { name: "ghost", label: text.ghost, options: onOrOff(text.ghostOn, text.ghostOff), hint: text.ghostHint },
];

export class SettingsPanel {
  readonly element: HTMLElement;
  readonly #settings: SettingsStore;
  readonly #value = el("output", { class: "stepper__value" });
  readonly #less: HTMLButtonElement;
  readonly #more: HTMLButtonElement;
  readonly #units: Map<Units, HTMLButtonElement>;
  readonly #choices: { name: ChoiceName; value: Option["value"]; button: HTMLButtonElement }[] = [];
  readonly #stopListening: () => void;

  constructor(settings: SettingsStore, leftOut: readonly ChoiceName[] = []) {
    this.#settings = settings;
    const nudge = (direction: number) => () => settings.change({ steering: settings.steering + direction * step });
    this.#less = settingButton("−", nudge(-1), text.less);
    this.#more = settingButton("+", nudge(1), text.more);
    this.#units = new Map(UNITS.map((units) => [units, settingButton(unitNames[units].label, () => settings.change({ units }))]));
    this.element = el("section", { class: "settings", attributes: { "aria-label": text.title } }, [
      group(text.steering, [el("div", { class: "stepper" }, [this.#less, this.#value, this.#more])], text.steeringHint),
      group(text.units, [el("div", { class: "settings__units" }, [...this.#units.values()])]),
      ...CHOICES.filter(({ name }) => !leftOut.includes(name)).map((choice) => this.#choiceGroup(choice)),
    ]);
    this.#stopListening = settings.onChange(() => this.#show());
    this.#show();
  }

  #choiceGroup({ name, label, options, hint }: Choice): HTMLElement {
    const buttons = options.map((option) => {
      const button = settingButton(option.label, () => this.#settings.change({ [name]: option.value }));
      this.#choices.push({ name, value: option.value, button });
      return button;
    });
    return group(label, [el("div", { class: options.length > 2 ? "settings__list" : "settings__units" }, buttons)], hint);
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
    for (const { name, value, button } of this.#choices) button.setAttribute("aria-pressed", String(value === this.#settings[name]));
  }
}

function onOrOff(on: string, off: string): Option[] {
  return [{ value: true, label: on }, { value: false, label: off }];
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
