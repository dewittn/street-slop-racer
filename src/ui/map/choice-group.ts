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
  isDial?: boolean;
};

export class ChoiceGroup<T extends string | number> {
  readonly element: HTMLElement;
  readonly #inputs = new Map<T, HTMLInputElement>();

  constructor({ legend, name, choices, onPick, class: className = "", isDial = false }: ChoiceGroupOptions<T>) {
    const options = el("div", { class: "choices__options" }, choices.map((choice) => this.#option(name, choice, onPick)));
    this.element = isDial
      ? el("div", { class: `dial ${className}`.trim(), attributes: { role: "radiogroup", "aria-label": legend } }, [
          el("span", { class: "dial__label", text: legend }),
          options,
        ])
      : el("fieldset", { class: `choices ${className}`.trim() }, [el("legend", { class: "field-label", text: legend }), options]);
  }

  set value(value: T | undefined) {
    for (const [known, input] of this.#inputs) input.checked = known === value;
  }

  setEnabled(value: T, isEnabled: boolean): void {
    const input = this.#inputs.get(value);
    if (input) input.disabled = !isEnabled;
  }

  offer(isOffered: (value: T) => boolean): void {
    for (const [value, input] of this.#inputs) if (input.parentElement) input.parentElement.hidden = !isOffered(value);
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
