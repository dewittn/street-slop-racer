import cars from "../../../config/cars.json";
import race from "../../../config/race.json";
import text from "../../../config/text/map.json";
import derby from "../../../config/text/derby.json";
import rush from "../../../config/text/rush.json";
import { SPEED_CLASSES, TRAFFIC_LEVELS } from "../../course/course-store";
import { HORNS, readHorn, type HornId } from "../../course/horns";
import { readTimeOfDay, TIMES_OF_DAY, type TimeOfDay } from "../../course/time-of-day";
import type { StartPose } from "../../course/start-pose";
import type { CourseDraft, RaceSetup, SpeedClass, TrafficLevel } from "../../course/types";
import type { SettingsStore } from "../../settings/settings-store";
import { speedIn } from "../../settings/units";
import { findCar, tuneCar } from "../../sim/cars";
import type { RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import { SettingsPanel } from "../settings-panel";
import { lapsChoice } from "./build-step";
import { ChoiceGroup } from "./choice-group";
import type { Step } from "./guide-panel";
import settings from "../../../config/map.json";
import { carIcon } from "./sign-shapes";
import { StartLine } from "./start-line";

export type WorldStatus = "loading" | "ready" | "failed";
export type SetupHandlers = {
  onName: (name: string) => void;
  onSetup: (changes: Partial<RaceSetup>) => void;
  onLaps: (laps: number) => void;
  onUsesStops: (usesStops: boolean) => void;
  onSave: () => void;
  onRace: () => void;
  onRush: () => void;
  onDerby: () => void;
  onTurnStart: () => void;
};
export type SetupView = {
  setup: RaceSetup;
  draft: CourseDraft;
  start: StartPose | undefined;
  network: RoadNetwork;
  typedName: string;
  defaultName: string;
  problem: string | undefined;
  world: WorldStatus;
  isSaved: boolean;
};

type Toggle = "on" | "off";
type Stat = keyof typeof text.setup.stats;
type Car = (typeof cars.cars)[number];

const KMH_PER_MS = 3.6;
const ROUND_SPEED_TO = 5;
const TOGGLES: readonly Toggle[] = ["on", "off"];
const STATS = Object.keys(text.setup.stats) as Stat[];

export class SetupStep implements Step {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #name: HTMLInputElement;
  readonly #preferences: SettingsStore;
  readonly #time: ChoiceGroup<TimeOfDay>;
  readonly #traffic: ChoiceGroup<TrafficLevel>;
  readonly #speed: ChoiceGroup<SpeedClass>;
  readonly #speedDetails = new Map(SPEED_CLASSES.map((speed) => [speed, el("span", { class: "choice__detail" })]));
  readonly #rivals: ChoiceGroup<number>;
  readonly #laps: ChoiceGroup<number>;
  readonly #counts: HTMLElement;
  readonly #checkpoints: ChoiceGroup<Toggle>;
  readonly #cars: ChoiceGroup<string>;
  readonly #horn: ChoiceGroup<HornId>;
  readonly #start: StartLine;
  readonly #world = el("p", { class: "hint", attributes: { role: "status" } });
  readonly #reason = el("p", { class: "problem", attributes: { id: "race-problem", role: "status" } });
  readonly #save: HTMLButtonElement;
  readonly #race: HTMLButtonElement;

  constructor(handlers: SetupHandlers, preferences: SettingsStore) {
    this.#preferences = preferences;
    this.#name = el("input", { class: "text-field", attributes: { type: "text", id: "course-name", maxlength: "60", autocomplete: "off" } });
    this.#name.addEventListener("input", () => handlers.onName(this.#name.value.trim()));
    this.#time = timeChoice((timeOfDay) => handlers.onSetup({ timeOfDay }));
    this.#traffic = trafficChoice((traffic) => handlers.onSetup({ traffic }));
    this.#speed = speedChoice(this.#speedDetails, (speed) => handlers.onSetup({ speed }));
    this.#rivals = rivalsChoice((rivals) => handlers.onSetup({ rivals }));
    this.#laps = lapsChoice("setup-laps", handlers.onLaps);
    this.#checkpoints = checkpointsChoice(handlers.onUsesStops);
    this.#cars = carChoice((carId) => handlers.onSetup({ carId }));
    this.#horn = hornChoice((horn) => handlers.onSetup({ horn }));
    this.#counts = el("div", { class: "race-counts" }, [this.#rivals.element, this.#laps.element]);
    this.#save = el("button", { class: "button", attributes: { type: "button" }, on: { click: handlers.onSave } });
    this.#race = el("button", {
      class: "button button--primary button--race",
      attributes: { type: "button", "aria-describedby": "race-problem" },
      on: { click: handlers.onRace },
    });
    this.#start = new StartLine(handlers.onTurnStart);
    this.body = el("div", { class: "step" }, [
      this.#start.element,
      this.#checkpoints.element,
      this.#time.element,
      this.#traffic.element,
      this.#counts,
      this.#cars.element,
      this.#horn.element,
      this.#speed.element,
      new SettingsPanel(preferences).element,
      el("section", {}, [
        el("label", { class: "field-label", text: text.setup.nameLabel, attributes: { for: "course-name" } }),
        this.#name,
      ]),
      this.#world,
    ]);
    this.footer = el("div", { class: "actions" }, [
      this.#reason,
      this.#race,
      el("div", { class: "actions__pair" }, [runButton(rush, handlers.onRush), runButton(derby, handlers.onDerby)]),
      this.#save,
    ]);
  }

  update({ setup, draft, start: pose, network, typedName, defaultName, problem, world, isSaved }: SetupView): void {
    const isFree = draft.isFree === true;
    const start = isFree ? text.setup.drive : text.setup.race;
    this.#start.show(pose, network);
    this.#time.value = readTimeOfDay(setup.timeOfDay);
    this.#traffic.value = setup.traffic;
    this.#speed.value = setup.speed;
    this.#describeSpeeds(setup.carId);
    this.#rivals.value = setup.rivals;
    this.#laps.value = draft.laps;
    this.#laps.element.hidden = !draft.isCircuit;
    this.#checkpoints.value = draft.usesStops ? "on" : "off";
    this.#checkpoints.element.hidden = !draft.isOpen || draft.stops.length === 0;
    this.#counts.hidden = isFree;
    this.#cars.value = setup.carId;
    this.#horn.value = readHorn(setup.horn);
    this.#horn.element.hidden = findCar(setup.carId).hasSiren === true;
    this.#name.placeholder = defaultName;
    if (this.#name.value.trim() !== typedName) this.#name.value = typedName;
    this.#world.textContent = fill(text.setup.world[world], { start });
    this.#world.classList.toggle("problem", world === "failed");
    this.#reason.textContent = problem ?? "";
    this.#reason.hidden = problem === undefined;
    this.#race.textContent = start;
    this.#race.disabled = problem !== undefined;
    this.#save.disabled = problem !== undefined || isSaved;
    this.#save.textContent = isSaved ? text.setup.saved : isFree ? text.setup.saveFree : text.setup.save;
  }

  #describeSpeeds(carId: string): void {
    for (const [speed, element] of this.#speedDetails) {
      const { topSpeedKmh } = tuneCar(findCar(carId), speed);
      const { value, label } = speedIn(this.#preferences.units, topSpeedKmh / KMH_PER_MS);
      const rounded = Math.round(value / ROUND_SPEED_TO) * ROUND_SPEED_TO;
      element.textContent = fill(text.setup.speed[speed].detail, { speed: `${rounded} ${label.toLowerCase()}` });
    }
  }
}

function runButton({ name, card }: { name: string; card: { pitch: string } }, onClick: () => void): HTMLButtonElement {
  return el("button", { class: "button button--rush", text: name, attributes: { type: "button", title: card.pitch }, on: { click: onClick } });
}

function timeChoice(onPick: (timeOfDay: TimeOfDay) => void): ChoiceGroup<TimeOfDay> {
  const choices = TIMES_OF_DAY.map((value) => {
    const { label, detail } = text.setup.timeOfDay[value];
    return { value, label, details: [el("span", { class: "choice__detail", text: detail })] };
  });
  return new ChoiceGroup({ legend: text.setup.timeOfDayLabel, name: "time-of-day", choices, onPick, class: "choices--stack choices--time" });
}

function trafficChoice(onPick: (traffic: TrafficLevel) => void): ChoiceGroup<TrafficLevel> {
  const choices = TRAFFIC_LEVELS.map((value) => {
    const { label, detail } = text.setup.traffic[value];
    return { value, label, details: [el("span", { class: "choice__detail", text: detail })] };
  });
  return new ChoiceGroup({ legend: text.setup.trafficLabel, name: "traffic", choices, onPick, class: "choices--stack" });
}

function checkpointsChoice(onPick: (usesStops: boolean) => void): ChoiceGroup<Toggle> {
  const choices = TOGGLES.map((value) => {
    const { label, detail } = text.setup.checkpoints[value];
    return { value, label, details: [el("span", { class: "choice__detail", text: detail })] };
  });
  return new ChoiceGroup({
    legend: text.setup.checkpointsLabel,
    name: "checkpoints",
    choices,
    onPick: (value) => onPick(value === "on"),
    class: "choices--stack",
  });
}

function speedChoice(details: ReadonlyMap<SpeedClass, Node>, onPick: (speed: SpeedClass) => void): ChoiceGroup<SpeedClass> {
  const choices = [...details].map(([value, detail]) => ({ value, label: text.setup.speed[value].label, details: [detail] }));
  return new ChoiceGroup({ legend: text.setup.speedLabel, name: "speed", choices, onPick, class: "choices--stack" });
}

function rivalsChoice(onPick: (rivals: number) => void): ChoiceGroup<number> {
  const names: Record<string, string> = text.setup.rivals;
  const choices = race.rivalChoices.map((value) => ({ value, label: names[value] ?? String(value) }));
  return new ChoiceGroup({ legend: text.setup.rivalsLabel, name: "rivals", choices, onPick, class: "choices--row" });
}

function carChoice(onPick: (carId: string) => void): ChoiceGroup<string> {
  const choices = cars.cars.map((car) => ({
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
  const choices = HORNS.map((value) => {
    const { label, detail } = text.setup.horn[value];
    return { value, label, details: [el("span", { class: "choice__detail", text: detail })] };
  });
  return new ChoiceGroup({ legend: text.setup.hornLabel, name: "horn", choices, onPick, class: "choices--stack" });
}

function statBar(car: Car, stat: Stat): HTMLElement {
  const bar = el("span", { class: "car-stat__bar" });
  bar.style.setProperty("--share", String(statShare(car, stat)));
  return el("span", { class: "car-stat" }, [el("span", { class: "car-stat__name", text: text.setup.stats[stat] }), bar]);
}

function statShare(car: Car, stat: Stat): number {
  const values = cars.cars.map((other) => other[stat]);
  const lowest = Math.min(...values);
  const range = Math.max(...values) - lowest;
  const share = range === 0 ? 1 : (car[stat] - lowest) / range;
  return settings.statBarFloor + (1 - settings.statBarFloor) * share;
}
