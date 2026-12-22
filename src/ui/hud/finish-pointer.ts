import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { RaceView } from "../../sim/types";
import { el, fill } from "../dom";
import { field } from "./fields";
import { easeAngle, formatDistance, relativeBearing, targetOf } from "./open-state";

const { open, settings } = text;
const SYSTEM = settings.speedUnit as keyof typeof text.distances;
const ARROW_PATH = "M24 3 L43 27 H31 V45 H17 V27 H5 Z";

export class FinishPointer {
  readonly #route: Route;
  readonly #arrow = arrowIcon();
  readonly #distance = field("hud-pointer-distance");
  readonly #target = field("hud-pointer-target");
  readonly element = el("div", { class: "hud-pointer" }, [
    el("div", { class: "hud-pointer-dial" }),
    el("div", {}, [el("div", { class: "hud-label", text: open.next }), this.#target.element]),
    el("div", { class: "hud-pointer-remaining" }, [
      this.#distance.element,
      el("div", { class: "hud-label", text: open.toFinish }),
    ]),
  ]);
  #angle: number | undefined;
  #degrees: number | undefined;

  constructor(route: Route) {
    this.#route = route;
    this.element.firstElementChild!.append(this.#arrow);
  }

  update({ player }: RaceView, dt: number): void {
    const isDone = player.finishTime !== undefined;
    if (this.element.hidden !== isDone) this.element.hidden = isDone;
    if (isDone) return;
    const { gate, isFinish, number, checkpoints } = targetOf(this.#route, player);
    const wanted = relativeBearing(player.vehicle, gate);
    this.#angle = this.#angle === undefined ? wanted : easeAngle(this.#angle, wanted, dt);
    this.#turnArrow((this.#angle * 180) / Math.PI);
    this.#distance.set(formatDistance(player.distanceLeft, SYSTEM));
    this.#target.set(isFinish ? open.finishTarget : fill(open.checkpointTarget, { number, total: checkpoints }));
  }

  #turnArrow(exact: number): void {
    const degrees = Math.round(exact);
    if (degrees === this.#degrees) return;
    this.#degrees = degrees;
    this.#arrow.style.transform = `rotate(${degrees}deg)`;
  }
}

function arrowIcon(): SVGSVGElement {
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", ARROW_PATH);
  svg.append(path);
  return svg;
}
