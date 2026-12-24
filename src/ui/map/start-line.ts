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

export class StartLine {
  readonly #where = el("p", { class: "start-line__where", attributes: { role: "status" } });
  readonly element: HTMLElement;

  constructor(onTurn: () => void) {
    this.element = el("section", { class: "start-line" }, [
      this.#where,
      el("button", { class: "button start-line__turn", text: text.build.turnAround, attributes: { type: "button", title: text.build.turnAroundHint }, on: { click: onTurn } }),
    ]);
  }

  show(start: StartPose | undefined, network: RoadNetwork): void {
    this.element.hidden = start === undefined;
    if (start) this.#where.textContent = describeStart(text.build.startsOn, start, network);
  }
}
