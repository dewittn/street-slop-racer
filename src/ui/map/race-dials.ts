import race from "../../../config/race.json";
import text from "../../../config/text/map.json";
import { SPEED_CLASSES, TRAFFIC_LEVELS } from "../../course/course-store";
import { TIMES_OF_DAY, type TimeOfDay } from "../../course/time-of-day";
import type { SpeedClass, TrafficLevel } from "../../course/types";
import { CAR_HITS, type CarHits } from "../../settings/settings-store";
import { speedIn, type Units } from "../../settings/units";
import { findCar, tuneCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { ChoiceGroup } from "./choice-group";
import { countOf, formatTime } from "./format";
import type { DialName } from "./games";

type Toggle = "on" | "off";
export type DialValues = {
  rivals: number;
  laps: number;
  checkpoints: Toggle;
  speed: SpeedClass;
  traffic: TrafficLevel;
  timeOfDay: TimeOfDay;
  carHits: CarHits;
  wallHits: "wreck" | "bounce";
  ghost: Toggle;
};
export type DialsView = {
  values: DialValues;
  shown: readonly DialName[];
  allows: (traffic: TrafficLevel) => boolean;
  carId: string;
  units: Units;
  ghostSeconds: number | undefined;
};
type Described = { label: string; detail: string };
type Dial<Value extends string | number> = { legend: string; values: readonly Value[]; describe: (value: Value) => Described };

const KMH_PER_MS = 3.6;
const ROUND_SPEED_TO = 5;
const { setup } = text;
const rivalNames: Record<string, string> = setup.rivals;

const DIALS: { [Name in DialName]: Dial<DialValues[Name]> } = {
  rivals: {
    legend: setup.rivalsLabel,
    values: race.rivalChoices,
    describe: (rivals) => ({
      label: rivalNames[rivals] ?? String(rivals),
      detail: rivals === 0 ? setup.rivalCars.none : countOf(rivals, setup.rivalCars),
    }),
  },
  laps: { legend: setup.lapsLabel, values: race.lapChoices, describe: (laps) => ({ label: String(laps), detail: countOf(laps, setup.lapCount) }) },
  checkpoints: { legend: setup.checkpointsLabel, values: ["on", "off"], describe: (value) => setup.checkpoints[value] },
  speed: { legend: setup.speedLabel, values: SPEED_CLASSES, describe: (value) => setup.speed[value] },
  traffic: { legend: setup.trafficLabel, values: TRAFFIC_LEVELS, describe: (value) => setup.traffic[value] },
  timeOfDay: { legend: setup.timeOfDayLabel, values: TIMES_OF_DAY, describe: (value) => setup.timeOfDay[value] },
  carHits: { legend: setup.carHitsLabel, values: CAR_HITS, describe: (value) => setup.carHits[value] },
  wallHits: { legend: setup.wallHitsLabel, values: ["wreck", "bounce"], describe: (value) => setup.wallHits[value] },
  ghost: { legend: setup.ghostLabel, values: ["on", "off"], describe: (value) => setup.ghost[value] },
};
const NAMES = Object.keys(DIALS) as DialName[];

export class RaceDials {
  readonly elements: HTMLElement[];
  readonly hint = el("p", { class: "hint dial-hint", attributes: { role: "status" } });
  readonly #dials: { [Name in DialName]: ChoiceGroup<DialValues[Name]> };
  #explained: DialName = "speed";

  constructor(onPick: (changes: Partial<DialValues>) => void) {
    const dial = <Name extends DialName>(name: Name): ChoiceGroup<DialValues[Name]> => {
      const { legend, values, describe }: Dial<DialValues[Name]> = DIALS[name];
      return new ChoiceGroup<DialValues[Name]>({
        legend,
        name,
        isDial: true,
        class: "choices--row",
        choices: values.map((value) => ({ value, label: describe(value).label })),
        onPick: (value) => {
          this.#explained = name;
          onPick({ [name]: value } as Partial<DialValues>);
        },
      });
    };
    this.#dials = {
      rivals: dial("rivals"),
      laps: dial("laps"),
      checkpoints: dial("checkpoints"),
      speed: dial("speed"),
      traffic: dial("traffic"),
      timeOfDay: dial("timeOfDay"),
      carHits: dial("carHits"),
      wallHits: dial("wallHits"),
      ghost: dial("ghost"),
    };
    this.elements = NAMES.map((name) => this.#dials[name].element);
  }

  show({ values, shown, allows, carId, units, ghostSeconds }: DialsView): void {
    const set = <Name extends DialName>(name: Name): void => {
      const dial: ChoiceGroup<DialValues[Name]> = this.#dials[name];
      dial.value = values[name];
      dial.element.hidden = !shown.includes(name);
    };
    for (const name of NAMES) set(name);
    this.#dials.traffic.offer(allows);
    const { choice, detail } = explain(shown.includes(this.#explained) ? this.#explained : "speed", values);
    const ghost = ghostSeconds === undefined ? setup.noGhostYet : fill(setup.ghostRun, { time: formatTime(ghostSeconds) });
    const filled = fill(detail, { speed: topSpeed(carId, values.speed, units), ghost });
    this.hint.replaceChildren(el("strong", { text: choice }), ` ${filled}`);
  }
}

function explain<Name extends DialName>(name: Name, values: DialValues): { choice: string; detail: string } {
  const { legend, describe }: Dial<DialValues[Name]> = DIALS[name];
  const { label, detail } = describe(values[name]);
  return { choice: fill(setup.choice, { label: legend, choice: label.toLowerCase() }), detail };
}

function topSpeed(carId: string, speed: SpeedClass, units: Units): string {
  const { value, label } = speedIn(units, tuneCar(findCar(carId), speed).topSpeedKmh / KMH_PER_MS);
  return `${Math.round(value / ROUND_SPEED_TO) * ROUND_SPEED_TO} ${label.toLowerCase()}`;
}
