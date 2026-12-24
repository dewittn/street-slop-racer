import text from "../../../config/text/settings.json";
import type { SettingsStore } from "../../settings/settings-store";
import { el } from "../dom";
import { SettingsPanel } from "../settings-panel";
import { slidersIcon } from "./sign-shapes";

const TITLE_ID = "settings-title";

export class SettingsDialog {
  readonly button: HTMLButtonElement;
  readonly element: HTMLDialogElement;

  constructor(settings: SettingsStore) {
    const close = el("button", {
      class: "settings-dialog__close",
      text: "×",
      attributes: { type: "button", "aria-label": text.close, title: text.close },
      on: { click: () => this.element.close() },
    });
    this.element = el("dialog", { class: "settings-dialog", attributes: { closedby: "any", "aria-labelledby": TITLE_ID } }, [
      el("div", { class: "settings-dialog__content" }, [
        el("header", { class: "settings-dialog__head" }, [el("h2", { text: text.title, attributes: { id: TITLE_ID } }), close]),
        new SettingsPanel(settings).element,
      ]),
    ]);
    if (!("closedBy" in HTMLDialogElement.prototype)) this.#closeOnOutsideClick();
    this.button = el("button", {
      class: "settings-button",
      attributes: { type: "button", "aria-label": text.title, title: text.title },
      on: { click: () => this.element.showModal() },
    }, [slidersIcon()]);
  }

  #closeOnOutsideClick(): void {
    this.element.addEventListener("click", ({ target }) => {
      if (target === this.element) this.element.close();
    });
  }
}
