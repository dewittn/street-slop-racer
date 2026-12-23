import text from "../../../config/text/map.json";
import { el, fill } from "../dom";

type Removal = { label: string; confirm: string; onRemove: () => void };
export type ManagedRowOptions = {
  name: string;
  class: string;
  manageLabel: string;
  content: HTMLElement[];
  onRename: (name: string) => void;
  removal?: Removal;
};
type Mode = "idle" | "managing" | "renaming" | "removing";

export class ManagedRow {
  readonly element: HTMLElement;
  readonly #options: ManagedRowOptions;

  constructor(options: ManagedRowOptions) {
    this.#options = options;
    this.element = el("div", { class: `managed-row ${options.class}` });
    this.#show("idle");
  }

  #show(mode: Mode): void {
    const parts: Record<Mode, () => HTMLElement[]> = {
      idle: () => [this.#head(false)],
      managing: () => [this.#head(true), this.#choices()],
      renaming: () => [this.#renameForm()],
      removing: () => [this.#head(true), this.#question()],
    };
    const hadFocus = this.element.contains(document.activeElement);
    this.element.replaceChildren(...parts[mode]());
    if (hadFocus) this.element.querySelector<HTMLElement>("[data-focus]")?.focus();
  }

  #head(isOpen: boolean): HTMLElement {
    const { content, manageLabel, name } = this.#options;
    const label = fill(manageLabel, { name });
    const toggle = el("button", {
      class: "managed-row__toggle",
      text: "⋯",
      attributes: { type: "button", title: label, "aria-label": label, "aria-expanded": String(isOpen), ...(isOpen ? {} : { "data-focus": "" }) },
      on: { click: () => this.#show(isOpen ? "idle" : "managing") },
    });
    return el("div", { class: "managed-row__head" }, [...content, toggle]);
  }

  #choices(): HTMLElement {
    const { removal } = this.#options;
    return el("div", { class: "managed-row__actions" }, [
      action(text.saved.rename, () => this.#show("renaming"), "", true),
      ...(removal ? [action(removal.label, () => this.#show("removing"))] : []),
    ]);
  }

  #question(): HTMLElement {
    const { confirm = "", onRemove = () => undefined } = this.#options.removal ?? {};
    return el("div", { class: "managed-row__actions" }, [
      action(confirm, onRemove, "button--danger"),
      action(text.saved.keep, () => this.#show("idle"), "button--quiet", true),
    ]);
  }

  #renameForm(): HTMLElement {
    const { name, onRename } = this.#options;
    const label = fill(text.saved.nameLabel, { name });
    const input = el("input", {
      class: "text-field",
      attributes: { type: "text", value: name, "aria-label": label, required: "", maxlength: "60", "data-focus": "" },
    });
    const form = el("form", {}, [
      input,
      el("div", { class: "managed-row__actions" }, [
        el("button", { class: "button button--small", text: text.saved.saveName, attributes: { type: "submit" } }),
        action(text.saved.cancel, () => this.#show("idle"), "button--quiet"),
      ]),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) onRename(input.value.trim());
    });
    return form;
  }
}

function action(label: string, onClick: () => void, className = "", isFocused = false): HTMLElement {
  return el("button", {
    class: `button button--small ${className}`.trim(),
    text: label,
    attributes: { type: "button", ...(isFocused ? { "data-focus": "" } : {}) },
    on: { click: onClick },
  });
}
