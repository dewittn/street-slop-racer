import text from "../../../config/text/map.json";
import onlineText from "../../../config/text/online.json";
import { readTimeOfDay } from "../../course/time-of-day";
import type { StartPose } from "../../course/start-pose";
import type { CourseDraft, RaceSetup } from "../../course/types";
import type { Units } from "../../settings/units";
import { findCar } from "../../sim/cars";
import type { RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import { hornNote } from "./car-page";
import { ChoiceGroup } from "./choice-group";
import { gameSign } from "./game-signs";
import { GAME_IDS, GAMES, type DialName, type GameId } from "./games";
import type { Step } from "./guide-panel";
import { PickRow, type PickRowView } from "./pick-row";
import { RaceDials, type DialValues } from "./race-dials";
import { carIcon } from "./sign-shapes";
import { StartRow } from "./start-line";

export type WorldStatus = "loading" | "ready" | "failed";
export type SetupHandlers = {
  onGame: (gameId: GameId) => void;
  onOpenCourses: () => void;
  onOpenCar: () => void;
  onOpenPlayers: () => void;
  onDials: (changes: Partial<DialValues>) => void;
  onTurnStart: () => void;
  onRace: () => void;
};
export type SetupView = {
  gameId: GameId;
  setup: RaceSetup;
  draft: CourseDraft;
  course: PickRowView;
  players: { row: PickRowView; startNote?: string; hasCompany: boolean };
  start: StartPose | undefined;
  network: RoadNetwork;
  problem: string | undefined;
  world: WorldStatus;
  units: Units;
  ghost: { isShown: boolean; seconds: number | undefined };
};

export class SetupStep implements Step {
  readonly course: PickRow;
  readonly car: PickRow;
  readonly players: PickRow;
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #games: ChoiceGroup<GameId>;
  readonly #start: StartRow;
  readonly #dials: RaceDials;
  readonly #status = el("p", { attributes: { id: "race-status", role: "status" } });
  readonly #race: HTMLButtonElement;

  constructor(handlers: SetupHandlers) {
    this.#games = gameChoice(handlers.onGame);
    this.course = new PickRow(text.setup.courseLabel, handlers.onOpenCourses);
    this.car = new PickRow(text.setup.carLabel, handlers.onOpenCar);
    this.players = new PickRow(onlineText.row.label, handlers.onOpenPlayers);
    this.#start = new StartRow(handlers.onTurnStart);
    this.#dials = new RaceDials(handlers.onDials);
    this.#race = el("button", {
      class: "button button--primary button--race",
      attributes: { type: "button", "aria-describedby": "race-status" },
      on: { click: handlers.onRace },
    });
    this.body = el("div", { class: "step step--race" }, [
      this.#games.element,
      el("div", { class: "sheet" }, [this.course.element, this.#start.element, this.car.element, this.players.element, ...this.#dials.elements]),
      this.#dials.hint,
    ]);
    this.footer = el("div", { class: "actions" }, [this.#status, this.#race]);
  }

  update({ gameId, setup, draft, course, players, start, network, problem, world, units, ghost }: SetupView): void {
    const { startsOn, go } = GAMES[gameId];
    const car = findCar(setup.carId);
    this.#games.value = gameId;
    this.course.element.hidden = startsOn !== "course";
    this.course.show(course);
    this.#start.element.hidden = startsOn === "course";
    this.#start.show(start, network);
    this.car.show({ name: car.name, note: hornNote(setup), icon: carIcon(car.paint, car.hasSiren) });
    this.players.element.hidden = gameId !== "race";
    this.players.show(players.row);
    this.#dials.show({
      values: { ...dialValues(setup, draft), ghost: ghost.isShown ? "on" : "off" },
      shown: shownDials(gameId, draft).filter((name) => name !== "ghost" || !players.hasCompany),
      allows: (traffic) => GAMES[gameId].setupFor({ ...setup, traffic }).traffic === traffic,
      carId: setup.carId,
      units,
      ghostSeconds: ghost.seconds,
    });
    this.#race.textContent = go;
    this.#race.disabled = problem !== undefined;
    this.#showStatus({ problem, world, go, note: gameId === "race" ? players.startNote : undefined });
  }

  #showStatus({ problem, world, go, note = "" }: { problem?: string; world: WorldStatus; go: string; note?: string }): void {
    const waiting = world === "ready" ? note : fill(text.setup.world[world], { start: go });
    const isProblem = problem !== undefined || world === "failed";
    this.#status.textContent = problem ?? waiting;
    this.#status.className = isProblem ? "problem" : "hint";
    this.#status.hidden = this.#status.textContent === "";
  }
}

export function shownDials(gameId: GameId, { isCircuit, isOpen, stops }: Pick<CourseDraft, "isCircuit" | "isOpen" | "stops">): DialName[] {
  const fits: Partial<Record<DialName, boolean>> = { laps: isCircuit, checkpoints: isOpen && stops.length > 0 };
  return GAMES[gameId].dials.filter((name) => fits[name] ?? true);
}

function dialValues({ rivals, speed, traffic, timeOfDay }: RaceSetup, { laps, usesStops }: CourseDraft): Omit<DialValues, "ghost"> {
  return { rivals, speed, traffic, timeOfDay: readTimeOfDay(timeOfDay), laps, checkpoints: usesStops ? "on" : "off" };
}

function gameChoice(onPick: (gameId: GameId) => void): ChoiceGroup<GameId> {
  const choices = GAME_IDS.map((value) => ({ value, label: GAMES[value].name, icon: gameSign(value), title: GAMES[value].pitch }));
  return new ChoiceGroup({ legend: text.setup.gameLabel, name: "game", choices, onPick, class: "choices--tools choices--games" });
}
