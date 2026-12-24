import text from "../../../config/text/settings.json";
import { el } from "../dom";

type MapDialogOptions = { id: string; title: string; icon: SVGElement; content: HTMLElement; onOpen?: () => void };

export class MapDialog {
  readonly button: HTMLButtonElement;
  readonly element: HTMLDialogElement;
  readonly #onOpen: () => void;

  constructor({ id, title, icon, content, onOpen = () => undefined }: MapDialogOptions) {
    this.#onOpen = onOpen;
    const titleId = `${id}-title`;
    const close = el("button", {
      class: "map-dialog__close",
      text: "×",
      attributes: { type: "button", "aria-label": text.close, title: text.close },
      on: { click: () => this.element.close() },
    });
    this.element = el("dialog", { class: "map-dialog", attributes: { id, closedby: "any", "aria-labelledby": titleId } }, [
      el("div", { class: "map-dialog__content" }, [
        el("header", { class: "map-dialog__head" }, [el("h2", { text: title, attributes: { id: titleId } }), close]),
        content,
      ]),
    ]);
    if (!("closedBy" in HTMLDialogElement.prototype)) this.#closeOnOutsideClick();
    this.button = el("button", {
      class: "map-button",
      attributes: { type: "button", "aria-label": title, title },
      on: { click: () => this.open() },
    }, [icon]);
  }

  get isOpen(): boolean {
    return this.element.open;
  }

  open(): void {
    this.#onOpen();
    this.element.showModal();
  }

  close(): void {
    this.element.close();
  }

  #closeOnOutsideClick(): void {
    this.element.addEventListener("click", ({ target }) => {
      if (target === this.element) this.element.close();
    });
  }
}
