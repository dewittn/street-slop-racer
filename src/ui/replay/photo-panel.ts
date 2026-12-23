import settings from "../../../config/replay.json";
import text from "../../../config/text/replay.json";
import type { PhotoAction } from "../../input/photo-input";
import { el } from "../dom";
import { field } from "../hud/fields";

const { photo } = text;
type Device = keyof typeof photo.keys;

export class PhotoPanel {
  readonly element: HTMLElement;
  readonly surface = el("div", { class: "photo-surface" });
  readonly #hints = photo.hints.map((hint) => ({ hint, key: el("kbd") }));
  readonly #saveKey = el("kbd");
  readonly #leaveKey = el("kbd");
  readonly #notice = field("photo-notice");
  #device?: Device;
  #noticeFor = 0;
  #stillFor = 0;

  constructor(onAction: (action: PhotoAction) => void) {
    const button = (label: string, key: HTMLElement, action: PhotoAction, modifier = "") =>
      el(
        "button",
        { class: `replay-button ${modifier}`.trim(), attributes: { type: "button" }, on: { click: () => onAction(action), mousedown: (event) => event.preventDefault() } },
        [el("span", { text: label }), key],
      );
    this.#notice.element.setAttribute("role", "status");
    this.#notice.show(false);
    const hints = this.#hints.map(({ hint, key }) => el("li", {}, [el("span", { text: hint.action }), key]));
    this.element = el("div", { class: "replay" }, [
      this.surface,
      el("div", { class: "replay-tag" }, [el("b", { text: photo.title })]),
      this.#notice.element,
      el("div", { class: "replay-bar photo-bar" }, [
        el("ul", { class: "photo-hints" }, hints),
        el("div", { class: "replay-controls" }, [
          button(photo.save, this.#saveKey, "save", "is-primary"),
          button(photo.leave, this.#leaveKey, "leave"),
        ]),
      ]),
    ]);
  }

  update(device: Device, isMoving: boolean, dt: number): void {
    this.#stillFor = isMoving ? 0 : this.#stillFor + dt;
    this.element.classList.toggle("is-idle", this.#stillFor < settings.photo.barBackSeconds);
    if (this.#noticeFor > 0) this.#noticeFor -= dt;
    else this.#notice.show(false);
    if (device === this.#device) return;
    this.#device = device;
    for (const { hint, key } of this.#hints) key.textContent = hint[device];
    this.#saveKey.textContent = photo.keys[device].save;
    this.#leaveKey.textContent = photo.keys[device].leave;
  }

  announce(message: string): void {
    this.#notice.set(message);
    this.#notice.show(true);
    this.#noticeFor = settings.photo.noticeSeconds;
  }

  dispose(): void {
    this.element.remove();
  }
}
