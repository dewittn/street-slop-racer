import text from "../../../config/text/big-map.json";
import raceText from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { MapDevice } from "../../input/map-input";
import type { Trip } from "../../navigation/trip";
import { formatDistance, type Units } from "../../settings/units";
import type { Racer } from "../../sim/types";
import { shortenStreet } from "../../world/shorten-street";
import { el, fill } from "../dom";
import { targetOf } from "../hud/open-state";

export type Goal = { alert?: string; label?: string; name?: string; streets?: readonly string[]; metres?: number; metresLabel?: string; note?: string; canClear?: boolean };
type Journey = Pick<Trip, "destination" | "metresLeft" | "isOffCourse">;

const { goal: words, pick } = text;
const { open } = raceText;

export function goalFor(route: Route, player: Racer, trip: Journey, device: MapDevice): Goal | undefined {
  if (player.finishTime !== undefined) return undefined;
  const { metresLeft } = trip;
  const distance = metresLeft === undefined ? { note: words.noWay } : { metres: metresLeft, metresLabel: words.byRoad };
  if (route.isFree) {
    if (!trip.destination) return { note: pick[device] };
    return { label: words.destination, name: shortenStreet(trip.destination.name) || words.unnamed, canClear: true, ...distance };
  }
  const { gate, isFinish, number, checkpoints } = targetOf(route, player);
  if (gate.corner) return { label: words.next, streets: gate.corner.streets.map(shortenStreet), ...distance };
  const name = isFinish ? open.finishTarget : fill(open.checkpointTarget, { number, total: checkpoints });
  if (route.isOpen) return { label: words.next, name, ...distance };
  if (trip.isOffCourse) return { alert: words.offCourse, label: words.next, name, ...distance };
  return { label: words.next, name, metres: Math.max(0, route.raceLength - player.travelled), metresLabel: words.toFinish };
}

export class GoalPanel {
  readonly element = el("div", { class: "big-map__goal", attributes: { "aria-live": "polite" } });
  readonly #onClear: () => void;

  constructor(onClear: () => void) {
    this.#onClear = onClear;
  }

  show(goal: Goal | undefined, units: Units): void {
    this.element.hidden = !goal;
    if (!goal) return;
    const { alert, label, name, streets, metres, metresLabel = "", note, canClear } = goal;
    this.element.replaceChildren(
      ...(alert ? [el("div", { class: "big-map__alert", text: alert })] : []),
      ...(label ? [el("div", { class: "hud-label", text: label })] : []),
      ...(name ? [el("div", { class: "hud-pointer-target", text: name })] : []),
      ...(streets ?? []).map((street) => el("div", { class: "hud-pointer-sign", text: street })),
      ...(note ? [el("div", { class: "big-map__note", text: note })] : []),
      ...(metres === undefined ? [] : [el("div", { class: "big-map__distance" }, [el("b", { text: formatDistance(metres, units) }), el("span", { text: metresLabel })])]),
      ...(canClear ? [this.#clearButton()] : []),
    );
  }

  #clearButton(): HTMLElement {
    return el("button", { class: "big-map__button", text: words.clear, attributes: { type: "button" }, on: { click: this.#onClear } });
  }
}
