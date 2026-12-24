import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import { speedIn, type Units } from "../../settings/units";
import { findCar } from "../../sim/cars";
import type { Racer, RaceView, ScoredRaceView } from "../../sim/types";
import { el, fill } from "../dom";
import { field, type Field } from "./fields";
import { dashFill, formatTime } from "./format";
import { checkpointCount, checkpointsPassed } from "./open-state";
import { currentLap, currentLapSeconds, gateProgress } from "./race-state";

const { labels, settings } = text;

export class SpeedPanel {
  readonly #speed = field("hud-speed-value", "0");
  readonly #unit = field("hud-label");
  readonly #dashes = Array.from({ length: settings.boostDashes }, () => el("i", { class: "hud-dash" }));
  readonly #fills: number[] = this.#dashes.map(() => 0);
  readonly #meter = el("div", { class: "hud-boost", attributes: { role: "img", "aria-label": labels.boost } }, this.#dashes);
  readonly #label = field("hud-label", labels.boost);
  readonly element = el("div", { class: "hud-corner hud-speed" }, [
    el("div", { class: "hud-speed-row" }, [this.#speed.element, this.#unit.element]),
    this.#meter,
    this.#label.element,
  ]);
  #isBoosting = false;
  #isClean = false;

  update({ player, cleanRun }: ScoredRaceView, units: Units): void {
    const { forwardSpeed, boostCharge, isBoosting } = player.vehicle;
    const { value, label } = speedIn(units, forwardSpeed);
    this.#speed.set(String(value));
    this.#unit.set(label);
    this.#dashes.forEach((dash, i) => {
      const amount = dashFill(boostCharge, i, this.#dashes.length);
      if (amount === this.#fills[i]) return;
      this.#fills[i] = amount;
      dash.style.setProperty("--fill", String(amount));
    });
    this.#showCleanRun(cleanRun === 1);
    if (isBoosting === this.#isBoosting) return;
    this.#isBoosting = isBoosting;
    this.element.classList.toggle("is-boosting", isBoosting);
  }

  celebrate(): void {
    this.#meter.animate?.([{ scale: "1.18", filter: "brightness(1.8)" }, { scale: "1", filter: "none" }], { duration: 450, easing: "ease-out" });
  }

  #showCleanRun(isClean: boolean): void {
    if (isClean === this.#isClean) return;
    this.#isClean = isClean;
    this.#label.set(isClean ? labels.cleanRun : labels.boost);
    this.element.classList.toggle("is-clean", isClean);
  }
}

export class StandingPanel {
  readonly #position = field("hud-big");
  readonly #lap = field("hud-big");
  readonly #positionBlock = block(labels.position, this.#position);
  readonly #lapBlock = block(labels.lap, this.#lap);
  readonly element = el("div", { class: "hud-corner hud-standing" }, [this.#positionBlock, this.#lapBlock]);

  constructor(route: Route) {
    this.#lapBlock.hidden = route.laps <= 1;
  }

  update({ player, racers }: RaceView, route: Route): void {
    const isAlone = racers.length < 2;
    if (this.#positionBlock.hidden !== isAlone) this.#positionBlock.hidden = isAlone;
    const isEmpty = isAlone && route.laps <= 1;
    if (this.element.hidden !== isEmpty) this.element.hidden = isEmpty;
    this.#position.set(`${player.place}/${racers.length}`);
    this.#lap.set(`${currentLap(route, player)}/${route.laps}`);
  }
}

export class TimingPanel {
  readonly #time = field("hud-big", formatTime(0));
  readonly #gates = field("hud-small");
  readonly #laps = el("div");
  readonly #live = field("hud-small");
  readonly element = el("div", { class: "hud-corner hud-timing" }, [
    this.#time.element,
    this.#gates.element,
    this.#laps,
    this.#live.element,
  ]);
  #lapCount = 0;

  update({ time, player }: RaceView, route: Route): void {
    this.#time.set(formatTime(player.finishTime ?? time));
    this.#showGates(route, player);
    this.#syncLaps(player.lapTimes);
    this.#live.show(route.laps > 1 && player.finishTime === undefined);
    if (route.laps <= 1) return;
    const name = fill(labels.lapTimes, { n: currentLap(route, player) });
    this.#live.set(`${name}  ${formatTime(currentLapSeconds(time, player))}`);
  }

  #showGates(route: Route, player: Racer): void {
    if (!route.isOpen) {
      const { passed, total } = gateProgress(route, player);
      this.#gates.set(`${labels.gates} ${passed}/${total}`);
      return;
    }
    const total = checkpointCount(route);
    this.#gates.show(total > 0);
    this.#gates.set(`${text.open.checkpoints} ${checkpointsPassed(route, player)}/${total}`);
  }

  #syncLaps(lapTimes: readonly number[]): void {
    if (lapTimes.length === this.#lapCount) return;
    this.#lapCount = lapTimes.length;
    const rows = lapTimes.map((seconds, i) => {
      const name = fill(labels.lapTimes, { n: i + 1 });
      return el("div", { class: "hud-small hud-lap-done", text: `${name}  ${formatTime(seconds)}` });
    });
    this.#laps.replaceChildren(...rows.slice(-3));
  }
}

export class Hints {
  readonly element = el("div", { class: "hud-hints" });
  #device: "keyboard" | "gamepad" | undefined;
  #seconds = 0;

  update({ phase, player }: RaceView, usesGamepad: boolean, dt: number): void {
    if (phase === "racing") this.#seconds += dt;
    const isShown = this.#seconds < settings.hintSeconds;
    if (this.element.hidden === isShown) this.element.hidden = !isShown;
    const device = usesGamepad ? "gamepad" : "keyboard";
    if (!isShown || device === this.#device) return;
    this.#device = device;
    const { hasSiren } = findCar(player.carId);
    this.element.replaceChildren(
      ...text.hints[device].map(([key, action]) =>
        el("span", { class: "hud-hint" }, [el("kbd", { text: key }), el("span", { text: hasSiren && action === "horn" ? text.sirenHint : action })]),
      ),
    );
  }
}

function block(label: string, value: Field): HTMLElement {
  return el("div", {}, [el("div", { class: "hud-label", text: label }), value.element]);
}
