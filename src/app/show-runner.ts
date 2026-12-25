import text from "../../config/text/app.json";
import { routeOn, type ReplayStage } from "../replay/saved-replay";
import type { RaceSetup } from "../course/types";
import type { Area } from "../geo/projection";
import { fill } from "../ui/dom";
import type { WorldApi } from "../world/api";
import { cityFor } from "../world/parked-cars";
import { buildRoadNetwork } from "../world/road-network";
import { CityLoader, type CityOrder, type CityPlan, type LoadedCity } from "./city-loader";
import { LoadingScreen } from "./loading-screen";

export type Performance = { start: () => void; dispose: () => void };
export type Show = {
  title: string;
  setup: RaceSetup;
  failure: string;
  order: () => CityOrder | Promise<CityOrder>;
  everyoneIn?: Promise<unknown>;
  stage: (loaded: LoadedCity) => Performance;
};
type ShowRunnerOptions = {
  api: WorldApi;
  raceRoot: HTMLElement;
  loadingRoot: HTMLElement;
  cancelLabel?: string;
  onCancel: () => void;
  onCurtain: (isRaceShown: boolean) => void;
  onProblem: (message: string) => void;
};

export class ShowRunner {
  readonly #options: ShowRunnerOptions;
  readonly #cities: CityLoader;
  readonly #loading: LoadingScreen;
  #current?: Performance;
  #attempt = 0;
  #isShowing = false;

  constructor(options: ShowRunnerOptions) {
    this.#options = options;
    this.#cities = new CityLoader(options.api);
    this.#loading = new LoadingScreen(options.loadingRoot, options.onCancel, options.cancelLabel);
  }

  prepare(plan: CityPlan): void {
    if (!this.#isShowing) this.#cities.prepare(plan);
  }

  async prepareArea(area: Area): Promise<void> {
    const network = buildRoadNetwork(await this.#options.api.loadStreets(area), area);
    this.prepare({ area, network });
  }

  async present({ title, setup, failure, order, everyoneIn, stage }: Show): Promise<void> {
    const { onCurtain, onProblem, raceRoot } = this.#options;
    const attempt = ++this.#attempt;
    this.#isShowing = true;
    this.#endCurrent();
    this.#loading.show(title);
    try {
      const loaded = await this.#cities.load(await order(), {
        announce: (step) => this.#loading.announce(step),
        onUnknownDrivingSide: () => onProblem(text.problems.drivingSide),
      });
      if (everyoneIn && attempt === this.#attempt) await this.#loading.announce("others");
      await everyoneIn;
      if (attempt !== this.#attempt) return;
      onCurtain(true);
      raceRoot.hidden = false;
      this.#current = stage({ ...loaded, city: cityFor(setup, loaded.city) });
      this.#loading.hide();
      this.#current.start();
    } catch (error) {
      if (attempt !== this.#attempt) return;
      this.leave();
      onProblem(fill(failure, { reason: reasonFor(error) }));
    }
  }

  leave(): void {
    this.#attempt++;
    this.#isShowing = false;
    this.#endCurrent();
    this.#loading.hide();
    this.#options.raceRoot.hidden = true;
    this.#options.onCurtain(false);
  }

  #endCurrent(): void {
    this.#current?.dispose();
    this.#current = undefined;
  }
}

export async function orderFor(api: WorldApi, area: Area, stage: ReplayStage): Promise<CityOrder> {
  const network = buildRoadNetwork(await api.loadStreets(area), area);
  return { area, network, route: routeOn(stage), draft: { closedEdges: new Set(stage.closedEdges) }, surveyed: stage.surveyed ?? [] };
}

export function findRoot(id: string): HTMLElement {
  const root = document.getElementById(id);
  if (!root) throw new Error(`This page has no #${id} element.`);
  return root;
}

export function reasonFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
