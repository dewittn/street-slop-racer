import settings from "../../../config/online.json";
import text from "../../../config/text/online.json";
import type { PlayerMemory } from "../../online/player-memory";
import type { RoomClient, RoomProblem } from "../../online/room-client";
import { el, fill } from "../dom";

export function closedMessage(problem: RoomProblem): { title: string; detail: string } {
  const { title, detail } = text.closed[problem];
  return { title, detail: fill(detail, { port: settings.guestPort }) };
}

export function nameField(room: RoomClient, memory: PlayerMemory): HTMLElement {
  const input = textField(memory.player.name, "", (name) => {
    memory.keep({ name });
    room.introduce();
  });
  input.maxLength = settings.nameLength;
  return labelled(text.page.nameLabel, input);
}

export function textField(value: string, placeholder: string, onType: (value: string) => void): HTMLInputElement {
  const input = el("input", { class: "text-field", attributes: { type: "text", autocomplete: "off", spellcheck: "false", placeholder } });
  input.value = value;
  input.addEventListener("input", () => onType(input.value));
  return input;
}

export function labelled(label: string, field: HTMLElement, hint?: string): HTMLElement {
  return el("label", { class: "labelled" }, [
    el("span", { class: "field-label", text: label }),
    field,
    ...(hint ? [el("span", { class: "hint", text: hint })] : []),
  ]);
}
