import settings from "../../../config/map.json";
import text from "../../../config/text/map.json";
import { HORNS, readHorn, type HornId } from "../../course/horns";
import type { RaceSetup } from "../../course/types";
import { cars, findCar, type CarSpec } from "../../sim/cars";
import { el, fill } from "../dom";
import { ChoiceGroup } from "./choice-group";
import type { SignMessage } from "./guide-panel";
import { doneButton, type Page } from "./page";
import { carIcon } from "./sign-shapes";

type Stat = keyof typeof text.setup.stats;

const STATS = Object.keys(text.setup.stats) as Stat[];

export class CarPage implements Page {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #cars: ChoiceGroup<string>;
  readonly #horn: ChoiceGroup<HornId>;
  readonly #hornHint = el("p", { class: "hint", attributes: { role: "status" } });
  #carId = settings.defaults.carId;

  constructor(onPick: (changes: Partial<RaceSetup>) => void, onDone: () => void) {
    this.#cars = carChoice((carId) => onPick({ carId }));
    this.#horn = hornChoice((horn) => onPick({ horn }));
    this.body = el("div", { class: "step" }, [
      this.#cars.element,
      el("section", { class: "horn" }, [this.#horn.element, this.#hornHint]),
    ]);
    this.footer = doneButton(onDone);
  }

  get sign(): SignMessage {
    const { name, blurb } = findCar(this.#carId);
    return { title: text.pages.car, detail: fill(text.pages.carDetail, { name, blurb }) };
  }

  show({ carId, horn }: RaceSetup): void {
    const { name, hasSiren = false } = findCar(carId);
    const hornId = readHorn(horn);
    this.#carId = carId;
    this.#cars.value = carId;
    this.#horn.value = hornId;
    this.#horn.element.hidden = hasSiren;
    this.#hornHint.textContent = hasSiren ? fill(text.setup.sirenHint, { car: name }) : text.setup.horn[hornId].detail;
  }
}

export function hornNote({ carId, horn }: RaceSetup): string {
  if (findCar(carId).hasSiren) return text.setup.sirenNote;
  return fill(text.setup.hornNote, { horn: text.setup.horn[readHorn(horn)].label });
}

function carChoice(onPick: (carId: string) => void): ChoiceGroup<string> {
  const choices = cars.map((car) => ({
    value: car.id,
    label: car.name,
    icon: carIcon(car.paint, car.hasSiren),
    details: [
      el("span", { class: "choice__detail", text: car.blurb }),
      el("span", { class: "car-stats" }, STATS.map((stat) => statBar(car, stat))),
    ],
  }));
  return new ChoiceGroup({ legend: text.setup.carLabel, name: "car", choices, onPick, class: "choices--cars" });
}

function hornChoice(onPick: (horn: HornId) => void): ChoiceGroup<HornId> {
  const choices = HORNS.map((value) => ({ value, label: text.setup.horn[value].label }));
  return new ChoiceGroup({ legend: text.setup.hornLabel, name: "horn", choices, onPick, class: "choices--row" });
}

function statBar(car: CarSpec, stat: Stat): HTMLElement {
  const bar = el("span", { class: "car-stat__bar" });
  bar.style.setProperty("--share", String(statShare(car, stat)));
  return el("span", { class: "car-stat" }, [el("span", { class: "car-stat__name", text: text.setup.stats[stat] }), bar]);
}

function statShare(car: CarSpec, stat: Stat): number {
  const values = cars.map((other) => other[stat]);
  const lowest = Math.min(...values);
  const range = Math.max(...values) - lowest;
  const share = range === 0 ? 1 : (car[stat] - lowest) / range;
  return settings.statBarFloor + (1 - settings.statBarFloor) * share;
}
