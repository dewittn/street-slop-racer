import text from "../../config/text/settings.json";
import type { SettingsStore } from "../settings/settings-store";
import { el } from "./dom";

export class MuteBadge {
  readonly element = el("p", { class: "mute-badge", attributes: { role: "status" } }, [el("span", { text: text.muted }), el("kbd", { text: text.muteKey })]);
  readonly #stopListening: () => void;

  constructor(settings: SettingsStore) {
    const show = () => {
      this.element.hidden = settings.sound;
    };
    this.#stopListening = settings.onChange(show);
    show();
  }

  dispose(): void {
    this.#stopListening();
    this.element.remove();
  }
}
