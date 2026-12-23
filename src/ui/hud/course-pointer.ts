import text from "../../../config/text/race.json";
import rushText from "../../../config/text/rush.json";
import type { Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import { formatDistance, type Units } from "../../settings/units";
import type { Racer } from "../../sim/types";
import { shortenStreet } from "../../world/shorten-street";
import { el, fill } from "../dom";
import { field } from "./fields";
import { easeAngle, relativeBearing, targetOf } from "./open-state";

export type Heading = {
  target: Point;
  label: string;
  name: string;
  metres: number;
  metresLabel: string;
  isAlert: boolean;
  canReturn: boolean;
  streets?: readonly string[];
};

const { open, alerts } = text;
const { hud: rush } = rushText;
const ARROW_PATH = "M24 3 L43 27 H31 V45 H17 V27 H5 Z";

export function headingFor(route: Route, player: Racer): Heading | undefined {
  if (route.isFree || player.finishTime !== undefined) return undefined;
  const { gate, isFinish, number, checkpoints } = targetOf(route, player);
  if (gate.corner) {
    const streets = gate.corner.streets.map(shortenStreet);
    const metres = player.distanceLeft;
    return { target: gate, label: "", name: "", metres, metresLabel: rush.toGo, isAlert: false, canReturn: false, streets };
  }
  const isMissed = player.courseAlert === "missed-gate";
  if (route.isOpen) {
    const name = isFinish ? open.finishTarget : fill(open.checkpointTarget, { number, total: checkpoints });
    const label = isMissed ? alerts.missed : open.next;
    return { target: gate, label, name, metres: player.distanceLeft, metresLabel: open.toFinish, isAlert: isMissed, canReturn: false };
  }
  if (!player.courseAlert) return undefined;
  const { x, z } = player.vehicle;
  return {
    target: gate,
    label: isMissed ? alerts.missed : open.next,
    name: isFinish ? open.finishTarget : alerts.checkpoint,
    metres: Math.hypot(gate.x - x, gate.z - z),
    metresLabel: alerts.away,
    isAlert: true,
    canReturn: true,
  };
}

export class CoursePointer {
  readonly #arrow = arrowIcon();
  readonly #label = field("hud-label");
  readonly #name = field("hud-pointer-target");
  readonly #signs = el("div", { class: "hud-pointer-signs" });
  readonly #distance = field("hud-pointer-distance");
  readonly #distanceLabel = field("hud-label");
  readonly #key = el("kbd");
  readonly #hint = el("div", { class: "hud-hint hud-pointer-hint" }, [this.#key, el("span", { text: alerts.goBack })]);
  readonly element = el("div", { class: "hud-pointer" }, [
    el("div", { class: "hud-pointer-pill" }, [
      el("div", { class: "hud-pointer-dial" }),
      el("div", {}, [this.#label.element, this.#name.element, this.#signs]),
      el("div", { class: "hud-pointer-remaining" }, [this.#distance.element, this.#distanceLabel.element]),
    ]),
    this.#hint,
  ]);
  #angle: number | undefined;
  #degrees: number | undefined;
  #streets = "";

  constructor() {
    this.element.querySelector(".hud-pointer-dial")!.append(this.#arrow);
    this.element.hidden = true;
  }

  show(heading: Heading | undefined, player: Racer, options: { units: Units; usesGamepad: boolean }, dt: number): void {
    if (this.element.hidden === Boolean(heading)) this.element.hidden = !heading;
    if (!heading) {
      this.#angle = undefined;
      return;
    }
    const wanted = relativeBearing(player.vehicle, heading.target);
    this.#angle = this.#angle === undefined ? wanted : easeAngle(this.#angle, wanted, dt);
    this.#turnArrow((this.#angle * 180) / Math.PI);
    this.#label.set(heading.label);
    this.#name.set(heading.name);
    this.#nameStreets(heading.streets ?? []);
    this.#distance.set(formatDistance(heading.metres, options.units));
    this.#distanceLabel.set(heading.metresLabel);
    this.element.classList.toggle("is-alert", heading.isAlert);
    this.#hint.hidden = !heading.canReturn;
    this.#key.textContent = options.usesGamepad ? alerts.goBackKeys.gamepad : alerts.goBackKeys.keyboard;
  }

  #nameStreets(streets: readonly string[]): void {
    const names = streets.join("|");
    if (names === this.#streets) return;
    this.#streets = names;
    this.#signs.replaceChildren(...streets.map((text) => el("div", { class: "hud-pointer-sign", text })));
    this.#signs.animate?.([{ transform: "rotateX(90deg)" }, { transform: "rotateX(0)" }], { duration: 260, easing: "ease-out" });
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
