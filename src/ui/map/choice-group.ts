import { el } from "../dom";

export type Choice<T extends string | number> = {
  value: T;
  label: string;
  icon?: Element;
  details?: Node[];
  title?: string;
};

type ChoiceGroupOptions<T extends string | number> = {
  legend: string;
  name: string;
  choices: Choice<T>[];
  onPick: (value: T) => void;
  class?: string;
};

export class ChoiceGroup<T extends string | number> {
  readonly element: HTMLFieldSetElement;
  readonly #inputs = new Map<T, HTMLInputElement>();

  constructor({ legend, name, choices, onPick, class: className = "" }: ChoiceGroupOptions<T>) {
    const options = choices.map((choice) => this.#option(name, choice, onPick));
    this.element = el("fieldset", { class: `choices ${className}`.trim() }, [
      el("legend", { class: "field-label", text: legend }),
      el("div", { class: "choices__options" }, options),
    ]);
  }

  set value(value: T) {
    const input = this.#inputs.get(value);
    if (input) input.checked = true;
  }

  setEnabled(value: T, isEnabled: boolean): void {
    const input = this.#inputs.get(value);
    if (input) input.disabled = !isEnabled;
  }

  #option(name: string, { value, label, icon, details = [], title }: Choice<T>, onPick: (value: T) => void): HTMLElement {
    const input = el("input", {
      class: "choice__input",
      attributes: { type: "radio", name, value: String(value) },
      on: { change: () => onPick(value) },
    });
    this.#inputs.set(value, input);
    return el("label", { class: "choice", attributes: title ? { title } : {} }, [
      input,
      ...(icon ? [icon] : []),
      el("span", { class: "choice__label", text: label }),
      ...details,
    ]);
  }
}
