import settings from "../../../config/replay.json";
import text from "../../../config/text/replay.json";
import type { ReplayAction } from "../../input/replay-input";
import type { Highlight } from "../../replay/highlights";
import { el, fill } from "../dom";
import { field } from "../hud/fields";
import { formatTime } from "../hud/format";

export type ReplayStatus = { share: number; seconds: number; speed: number; isPaused: boolean; camera: keyof typeof text.cameras };
export type ReplayMark = { share: number; kind: Highlight["kind"] };
type Device = keyof typeof text.keys;
type Handlers = { onAction: (action: ReplayAction) => void; onSeek: (share: number) => void; canSave: boolean };
type Saving = keyof typeof text.saving;

const { idleSeconds, skipSeconds } = settings.playback;
const BEFORE_SPEED: readonly ReplayAction[] = ["back", "pause", "ahead", "slower"];
const AFTER_SPEED: readonly ReplayAction[] = ["faster", "camera", "photo", "save", "leave"];

export class ReplayPanel {
  readonly element: HTMLElement;
  readonly #handlers: Handlers;
  readonly #time = field("replay-time");
  readonly #speed = field("replay-speed");
  readonly #camera = field("replay-camera");
  readonly #played = el("div", { class: "replay-timeline__played" });
  readonly #timeline = el("div", { class: "replay-timeline", attributes: { "aria-label": text.timeline, role: "group" } });
  readonly #buttons = new Map<ReplayAction, { button: HTMLButtonElement; label: HTMLElement; key: HTMLElement }>();
  #device: Device = "keyboard";
  #idleFor = 0;
  #saving?: Saving;

  constructor(handlers: Handlers) {
    this.#handlers = handlers;
    this.#timeline.append(this.#played);
    const controls = el("div", { class: "replay-controls", attributes: { role: "group", "aria-label": text.controls } }, [
      ...BEFORE_SPEED.map((action) => this.#button(action)),
      this.#speed.element,
      ...AFTER_SPEED.filter((action) => action !== "save" || handlers.canSave).map((action) => this.#button(action)),
    ]);
    this.element = el("div", { class: "replay" }, [
      el("div", { class: "replay-tag" }, [el("span", { class: "replay-tag__dot" }), el("b", { text: text.title }), this.#time.element, this.#camera.element]),
      el("div", { class: "replay-bar" }, [this.#timeline, controls]),
    ]);
    this.#timeline.addEventListener("pointerdown", this.#onScrub);
    this.#timeline.addEventListener("pointermove", this.#onScrub);
    window.addEventListener("pointermove", this.#wake);
    this.useDevice("keyboard");
  }

  get isSavable(): boolean {
    return this.#saving === undefined || this.#saving === "failed";
  }

  showSaving(saving: Saving, reason = ""): void {
    this.#saving = saving;
    this.#wake();
    const save = this.#buttons.get("save");
    if (!save) return;
    save.label.textContent = text.saving[saving];
    save.button.title = reason;
    save.button.disabled = !this.isSavable;
  }

  mark(marks: readonly ReplayMark[]): void {
    for (const { share, kind } of marks) {
      const dot = el("i", { class: "replay-mark" });
      dot.dataset.kind = kind;
      dot.style.setProperty("--at", String(share));
      this.#timeline.append(dot);
    }
  }

  useDevice(device: Device): void {
    this.#device = device;
    for (const [action, { key }] of this.#buttons) key.textContent = text.keys[this.#device][action];
    this.#wake();
  }

  update({ share, seconds, speed, isPaused, camera }: ReplayStatus, dt: number): void {
    this.#time.set(formatTime(seconds));
    this.#speed.set(fill(text.speed, { speed }));
    this.#camera.set(text.cameras[camera]);
    this.#played.style.setProperty("--share", share.toFixed(4));
    const play = this.#buttons.get("pause");
    const label = isPaused ? text.actions.play : text.actions.pause;
    if (play && play.label.textContent !== label) play.label.textContent = label;
    this.#idleFor = isPaused ? 0 : this.#idleFor + dt;
    this.element.classList.toggle("is-idle", this.#idleFor > idleSeconds);
  }

  setHidden(isHidden: boolean): void {
    this.element.hidden = isHidden;
    this.#wake();
  }

  dispose(): void {
    window.removeEventListener("pointermove", this.#wake);
    this.element.remove();
  }

  #button(action: ReplayAction): HTMLButtonElement {
    const label = el("span", { text: fill(text.actions[action], { seconds: skipSeconds }) });
    const key = el("kbd");
    const press = () => {
      this.#wake();
      this.#handlers.onAction(action);
    };
    const button = el("button", { class: "replay-button", attributes: { type: "button" }, on: { click: press, mousedown: (event) => event.preventDefault() } }, [label, key]);
    this.#buttons.set(action, { button, label, key });
    return button;
  }

  readonly #wake = (): void => {
    this.#idleFor = 0;
  };

  readonly #onScrub = (event: PointerEvent): void => {
    if (event.type === "pointermove" && event.buttons !== 1) return;
    const { left, width } = this.#timeline.getBoundingClientRect();
    this.#handlers.onSeek(Math.min(1, Math.max(0, (event.clientX - left) / width)));
  };
}

export class FilmingCard {
  readonly #bar = el("div", { class: "replay-filming__bar" });
  readonly element = el("div", { class: "replay-filming", attributes: { role: "status" } }, [el("p", { text: text.filming }), el("div", { class: "replay-filming__track" }, [this.#bar])]);

  show(share: number): void {
    this.#bar.style.setProperty("--share", share.toFixed(3));
  }
}
