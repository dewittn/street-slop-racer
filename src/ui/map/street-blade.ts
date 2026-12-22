import { el } from "../dom";

export class StreetBlade {
  readonly element: HTMLElement;
  readonly #name = el("span", { class: "street-blade__name" });

  constructor() {
    this.element = el("div", { class: "street-blade", attributes: { "aria-hidden": "true", hidden: "" } }, [
      this.#name,
      el("span", { class: "street-blade__post" }),
    ]);
  }

  show(name: string, position: { x: number; y: number }, isClosure: boolean): void {
    this.#name.textContent = name;
    this.element.classList.toggle("street-blade--closure", isClosure);
    this.element.style.transform = `translate(${position.x}px, ${position.y}px)`;
    this.element.hidden = false;
  }

  hide(): void {
    this.element.hidden = true;
  }
}
