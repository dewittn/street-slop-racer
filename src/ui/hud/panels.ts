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

type MeterMood = "boost" | "cleanRun" | "losing";

export class SpeedPanel {
  readonly #speed = field("hud-speed-value", "0");
  readonly #unit = field("hud-label");
  readonly #dashes = Array.from({ length: settings.boostDashes }, () => el("i", { class: "hud-dash" }));
  readonly #fills: number[] = this.#dashes.map(() => 0);
  readonly #meter = el("div", { class: "hud-boost", attributes: { role: "img", "aria-label": labels.boost } }, this.#dashes);
  readonly #label = field("hud-label", labels.boost);
  readonly #damage = el("div", { class: "hud-damage", attributes: { role: "img" } }, [el("span", { class: "hud-label", text: labels.damage }), el("i", { class: "hud-damage-bar" })]);
  readonly element = el("div", { class: "hud-corner hud-speed" }, [
    this.#damage,
    el("div", { class: "hud-speed-row" }, [this.#speed.element, this.#unit.element]),
    this.#meter,
    this.#label.element,
  ]);
  #isBoosting = false;
  #shownDamage = -1;
  #mood: MeterMood = "boost";

  update({ player, cleanRun, takesDamage }: ScoredRaceView, units: Units): void {
    const { forwardSpeed, boostCharge, isBoosting, damage } = player.vehicle;
    const { value, label } = speedIn(units, forwardSpeed);
    this.#speed.set(String(value));
    this.#unit.set(label);
    this.#dashes.forEach((dash, i) => {
      const amount = dashFill(boostCharge, i, this.#dashes.length);
      if (amount === this.#fills[i]) return;
      this.#fills[i] = amount;
      dash.style.setProperty("--fill", String(amount));
    });
    this.#showMood(moodOf(player, cleanRun));
    this.#showDamage(takesDamage, damage);
    if (isBoosting === this.#isBoosting) return;
    this.#isBoosting = isBoosting;
    this.element.classList.toggle("is-boosting", isBoosting);
  }

  celebrate(): void {
    this.#meter.animate?.([{ scale: "1.18", filter: "brightness(1.8)" }, { scale: "1", filter: "none" }], { duration: 450, easing: "ease-out" });
  }

  #showDamage(isOn: boolean, damage: number): void {
    this.#damage.hidden = !isOn;
    const percent = Math.round(damage * 100);
    if (!isOn || percent === this.#shownDamage) return;
    if (percent > this.#shownDamage && this.#shownDamage >= 0) this.#damage.animate?.([{ scale: "1.12" }, { scale: "1" }], { duration: 300, easing: "ease-out" });
    this.#shownDamage = percent;
    this.#damage.style.setProperty("--fill", `${percent}%`);
    this.#damage.setAttribute("aria-label", `${labels.damage} ${percent}%`);
    this.#damage.classList.toggle("is-worn", damage >= settings.wornFrom);
  }

  #showMood(mood: MeterMood): void {
    if (mood === this.#mood) return;
    this.#mood = mood;
    this.#label.set(labels[mood]);
    this.element.classList.toggle("is-clean", mood === "cleanRun");
    this.element.classList.toggle("is-losing", mood === "losing");
  }
}

function moodOf({ courseAlert }: Racer, cleanRun: number): MeterMood {
  if (courseAlert) return "losing";
  return cleanRun === 1 ? "cleanRun" : "boost";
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
