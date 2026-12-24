import text from "../../../config/text/map.json";
import { el } from "../dom";
import type { SignMessage, Step } from "./guide-panel";

export type PageName = "courses" | "car" | "players";
export type Page = Step & { readonly sign: SignMessage };

export function doneButton(onDone: () => void): HTMLElement {
  return el("div", { class: "actions" }, [
    el("button", { class: "button button--primary", text: text.pages.done, attributes: { type: "button" }, on: { click: onDone } }),
  ]);
}
