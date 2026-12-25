import text from "../../../config/text/map.json";
import onlineText from "../../../config/text/online.json";
import { readTimeOfDay } from "../../course/time-of-day";
import type { CourseDraft, GameId, RaceSetup } from "../../course/types";
import type { Settings } from "../../settings/settings-store";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { hornNote } from "./car-page";
import { GAMES, type DialName } from "./games";
import type { Step } from "./guide-panel";
import { PickRow, type PickRowView } from "./pick-row";
import { RaceDials, type DialValues } from "./race-dials";
import { carIcon } from "./sign-shapes";

export type WorldStatus = "loading" | "ready" | "failed";
export type SetupHandlers = {
  onOpenCar: () => void;
  onOpenPlayers: () => void;
  onDials: (changes: Partial<DialValues>) => void;
  onRace: () => void;
};
export type SetupView = {
  gameId: GameId;
  setup: RaceSetup;
  draft: CourseDraft;
  players: { row: PickRowView; startNote?: string; hasCompany: boolean };
  problem: string | undefined;
  world: WorldStatus;
  settings: Pick<Settings, "units" | "carHits" | "wallCrashes" | "ghost">;
  ghostSeconds: number | undefined;
};

export class SetupStep implements Step {
  readonly car: PickRow;
  readonly players: PickRow;
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #dials: RaceDials;
  readonly #status = el("p", { attributes: { id: "race-status", role: "status" } });
  readonly #race: HTMLButtonElement;

  constructor(handlers: SetupHandlers) {
    this.car = new PickRow(text.setup.carLabel, handlers.onOpenCar);
    this.players = new PickRow(onlineText.row.label, handlers.onOpenPlayers);
    this.#dials = new RaceDials(handlers.onDials);
    this.#race = el("button", {
      class: "button button--primary button--race",
      attributes: { type: "button", "aria-describedby": "race-status" },
      on: { click: handlers.onRace },
    });
    this.body = el("div", { class: "step step--race" }, [
      el("div", { class: "sheet" }, [this.car.element, this.players.element, ...this.#dials.elements]),
      this.#dials.hint,
    ]);
    this.footer = el("div", { class: "actions" }, [this.#status, this.#race]);
  }

  update({ gameId, setup, draft, players, problem, world, settings, ghostSeconds }: SetupView): void {
    const { go } = GAMES[gameId];
    const car = findCar(setup.carId);
    this.car.show({ name: car.name, note: hornNote(setup), icon: carIcon(car.paint, car.hasSiren) });
    this.players.show(players.row);
    this.#dials.show({
      values: dialValues(setup, draft, settings),
      shown: shownDials(gameId, draft).filter((name) => name !== "ghost" || !players.hasCompany),
      allows: (traffic) => GAMES[gameId].setupFor({ ...setup, traffic }).traffic === traffic,
      carId: setup.carId,
      units: settings.units,
      ghostSeconds,
    });
    this.#race.textContent = go;
    this.#race.disabled = problem !== undefined;
    this.#showStatus({ problem, world, go, note: players.startNote });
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

function dialValues(
  { rivals, speed, traffic, timeOfDay }: RaceSetup,
  { laps, usesStops }: CourseDraft,
  { carHits, wallCrashes, ghost }: SetupView["settings"],
): DialValues {
  return {
    rivals,
    speed,
    traffic,
    timeOfDay: readTimeOfDay(timeOfDay),
    laps,
    checkpoints: usesStops ? "on" : "off",
    carHits,
    wallHits: wallCrashes ? "wreck" : "bounce",
    ghost: ghost ? "on" : "off",
  };
}
