import text from "../../../config/text/map.json";
import type { StartPose } from "../../course/start-pose";
import type { RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import { streetName } from "./street-names";

const { compass } = text.build;
const FULL_TURN = Math.PI * 2;

export function compassName(facing: number): string {
  const share = (((facing / FULL_TURN) % 1) + 1) % 1;
  return compass[Math.round(share * compass.length) % compass.length];
}

export function describeStart(template: string, { edgeId, facing }: StartPose, network: RoadNetwork): string {
  return fill(template, { street: streetName(network.edges[edgeId]), compass: compassName(facing) });
}

export function turnButton(onTurn: () => void): HTMLButtonElement {
  return el("button", {
    class: "button button--small",
    text: text.build.turnAround,
    attributes: { type: "button", title: text.build.turnAroundHint },
    on: { click: onTurn },
  });
}

export class StartRow {
  readonly #name = el("span", { class: "pick-row__name" });
  readonly #note = el("span", { class: "pick-row__note", attributes: { role: "status" } });
  readonly #turn: HTMLButtonElement;
  readonly element: HTMLElement;

  constructor(onTurn: () => void) {
    this.#turn = turnButton(onTurn);
    this.element = el("div", { class: "pick-row pick-row--fixed" }, [
      el("span", { class: "dial__label", text: text.setup.startLabel }),
      el("span", { class: "pick-row__text" }, [this.#name, this.#note]),
      this.#turn,
    ]);
  }

  show(start: StartPose | undefined, network: RoadNetwork): void {
    const { name, detail } = text.setup.anyCorner;
    this.#turn.hidden = start === undefined;
    this.#name.textContent = start ? streetName(network.edges[start.edgeId]) : name;
    this.#note.textContent = start ? describeStart(text.build.heading, start, network) : detail;
  }
}
