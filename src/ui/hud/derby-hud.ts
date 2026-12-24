import text from "../../../config/text/derby.json";
import type { DerbyView } from "../../sim/timed-run";
import type { RaceEvent } from "../../sim/types";
import { el } from "../dom";
import { ClockPanel, GAIN_FRAMES } from "./clock-panel";
import { field } from "./fields";

export class DerbyHud {
  readonly #run: DerbyView;
  readonly #clock = new ClockPanel();
  readonly #cars = field("hud-big", "0");
  readonly #tally = el("div", { class: "hud-corner hud-standing" }, [
    el("div", {}, [el("div", { class: "hud-label", text: text.hud.cars }), this.#cars.element]),
  ]);
  readonly elements = [...this.#clock.elements, this.#tally];

  constructor(run: DerbyView) {
    this.#run = run;
  }

  update(events: readonly RaceEvent[]): void {
    this.#clock.update(this.#run.clock, events);
    this.#cars.set(String(this.#run.score.cars));
    if (events.some((event) => event.type === "ram" || (event.type === "takedown" && event.isByPlayer))) this.#cars.element.animate?.(GAIN_FRAMES, { duration: 420, easing: "ease-out" });
  }
}
