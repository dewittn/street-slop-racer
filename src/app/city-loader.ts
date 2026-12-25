import type { CourseDraft, RaceRequest } from "../course/types";
import type { Point } from "../geo/projection";
import { stockShowroom } from "../render/race/car-shape/showroom";
import type { CityView } from "../render/world/city-view";
import type { WorldApi } from "../world/api";
import type { City } from "../world/city";
import { BuildingSite, type Painter, type Plot } from "./building-site";
import type { LoadingStep } from "./loading-screen";
import { SpareTime, type WhenIdle } from "./spare-time";

export type CityPlan = Omit<Plot, "surveyed"> & { start?: Point };
export type CityOrder = Plot & Pick<RaceRequest, "route"> & { draft: Pick<CourseDraft, "closedEdges"> };
export type LoadedCity = { city: City; view: CityView };

type Loading = { announce: (step: LoadingStep) => Promise<void>; onUnknownDrivingSide: () => void };
type LoaderParts = { painter?: Painter; whenIdle?: WhenIdle; stockCars?: () => boolean };

const MIDDLE: Point = { x: 0, z: 0 };

export class CityLoader {
  readonly #api: WorldApi;
  readonly #painter?: Painter;
  readonly #spareTime: SpareTime;
  #site?: BuildingSite;
  #plannedStart?: Point;

  constructor(api: WorldApi, { painter, whenIdle, stockCars = stockShowroom }: LoaderParts = {}) {
    this.#api = api;
    this.#painter = painter;
    this.#spareTime = new SpareTime((timeLeft) => {
      if (!this.#site || !this.#plannedStart) return true;
      return this.#site.workFor(this.#plannedStart, timeLeft) && stockCars();
    }, whenIdle);
  }

  prepare({ area, network, start = MIDDLE }: CityPlan): void {
    this.#plannedStart = { x: start.x, z: start.z };
    if (!this.#site?.isAt(area)) this.#open({ area, network });
    this.#spareTime.wake();
  }

  async load(order: CityOrder, { announce, onUnknownDrivingSide }: Loading): Promise<LoadedCity> {
    this.#plannedStart = undefined;
    this.#spareTime.rest();
    if (!this.#site?.isDelivered) await announce("scenery");
    const site = await this.#siteFor(order);
    if (!site.isDelivered) {
      await site.scenery;
      await announce("terrain");
      await site.delivered;
    }
    site.admitGuessedSide(onUnknownDrivingSide);
    if (!site.hasCity) await announce("city");
    const { city } = site;
    await announce("paint");
    if (site !== this.#site) throw new Error("Another city took its place.");
    const { view } = site;
    view.setClosedEdges(order.draft.closedEdges);
    view.moveTo(order.route.line.at(order.route.startS));
    return { city, view };
  }

  async #siteFor(order: CityOrder): Promise<BuildingSite> {
    const known = this.#site;
    if (known && (await known.suits(order))) return known;
    return this.#open(order);
  }

  #open(plot: Plot): BuildingSite {
    this.#site?.dispose();
    const site = new BuildingSite(this.#api, plot, this.#painter);
    this.#site = site;
    const forget = () => {
      if (this.#site === site) this.#site = undefined;
    };
    site.delivered.then(() => this.#spareTime.wake(), forget);
    return site;
  }
}
