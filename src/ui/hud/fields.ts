import { el } from "../dom";

export type Field = {
  element: HTMLElement;
  set: (value: string) => void;
  show: (isShown: boolean) => void;
};

export function field(className: string, initial = ""): Field {
  const element = el("div", { class: className, text: initial });
  let current = initial;
  let isVisible = true;
  return {
    element,
    set(value) {
      if (value === current) return;
      current = value;
      element.textContent = value;
    },
    show(isShown) {
      if (isShown === isVisible) return;
      isVisible = isShown;
      element.hidden = !isShown;
    },
  };
}
