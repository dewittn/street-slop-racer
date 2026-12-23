import text from "../../../config/text/big-map.json";
import type { MapDevice } from "../../input/map-input";
import { el } from "../dom";
import { arrowIcon } from "../hud/arrow-icon";

const CAR_PATH = "M24 4 L42 42 L24 33 L6 42 Z";

export type ControlHandlers = { onClose: () => void; onZoomIn: () => void; onZoomOut: () => void; onCentre: () => void };

export class MapControls {
  readonly #closeKey = el("kbd");
  readonly #closeLabel = el("span");
  readonly #hints = el("div", { class: "big-map__hints" });
  readonly elements: readonly HTMLElement[];

  constructor({ onClose, onZoomIn, onZoomOut, onCentre }: ControlHandlers) {
    const close = el("button", { class: "big-map__button big-map__close", attributes: { type: "button" }, on: { click: onClose } }, [this.#closeLabel, this.#closeKey]);
    const tools = el("div", { class: "big-map__tools" }, [
      el("div", { class: "big-map__north", text: text.north, attributes: { "aria-hidden": "true" } }),
      tool(new Text("+"), text.zoomIn, onZoomIn),
      tool(new Text("−"), text.zoomOut, onZoomOut),
      tool(arrowIcon(CAR_PATH), text.centre, onCentre),
    ]);
    this.elements = [close, tools, this.#hints];
  }

  show(device: MapDevice, { isFromDriving, canClear }: { isFromDriving: boolean; canClear: boolean }): void {
    this.#closeLabel.textContent = isFromDriving ? text.close.driving : text.close.menu;
    this.#closeKey.textContent = text.keys[device].close;
    const hints = [...text.hints[device], ...(canClear ? [text.clearHint[device]] : [])];
    this.#hints.replaceChildren(...hints.map(([key, action]) => el("span", { class: "hud-hint" }, [el("kbd", { text: key }), el("span", { text: action })])));
  }
}

function tool(label: Node, name: string, onClick: () => void): HTMLElement {
  return el("button", { class: "big-map__button big-map__tool", attributes: { type: "button", "aria-label": name, title: name }, on: { click: onClick } }, [label]);
}
