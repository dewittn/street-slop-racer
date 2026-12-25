import type { Area, Point } from "../geo/projection";
import { buildCityView, loadCityTextures, type CityView } from "../render/world/city-view";
import { finish, type Steps } from "../steps";
import type { WorldApi } from "../world/api";
import { citySteps } from "../world/build-city";
import type { City, DrivingSide } from "../world/city";
import type { OsmData } from "../world/osm";
import type { RoadNetwork } from "../world/road-network";
import { haveSameSources, SURVEY_SOURCES, type SurveySource } from "../world/survey-sources";

export type Plot = { area: Area; network: RoadNetwork; surveyed?: readonly SurveySource[] };
export type Painter = { ready: () => Promise<void>; paint: (city: City) => CityView };

const LEAST_SLICE_MS = 1;

export class BuildingSite {
  readonly scenery: Promise<OsmData>;
  readonly delivered: Promise<void>;
  readonly #key: string;
  readonly #isOrdered: boolean;
  readonly #paint: Painter["paint"];
  #surveyed: readonly SurveySource[] = [];
  #isSideGuessed = false;
  #steps?: Steps<City>;
  #city?: City;
  #view?: CityView;

  constructor(api: WorldApi, plot: Plot, { ready, paint }: Painter = { ready: loadCityTextures, paint: buildCityView }) {
    const { area, surveyed } = plot;
    this.#key = keyOf(area);
    this.#isOrdered = surveyed !== undefined;
    this.#paint = paint;
    this.scenery = api.loadScenery(area, surveyed);
    this.delivered = this.#deliver(api, plot, ready());
    for (const load of [this.scenery, this.delivered]) load.catch(() => undefined);
  }

  get isDelivered(): boolean {
    return this.#steps !== undefined;
  }

  get hasCity(): boolean {
    return this.#city !== undefined;
  }

  get city(): City {
    if (!this.#steps) throw new Error("The city's data hasn't arrived yet.");
    return (this.#city ??= finish(this.#steps));
  }

  get view(): CityView {
    return (this.#view ??= this.#paint(this.city));
  }

  isAt(area: Area): boolean {
    return keyOf(area) === this.#key;
  }

  async suits({ area, surveyed }: Pick<Plot, "area" | "surveyed">): Promise<boolean> {
    if (!this.isAt(area)) return false;
    if (!surveyed && !this.#isOrdered) return true;
    await this.delivered.catch(() => undefined);
    return this.isDelivered && haveSameSources(this.#surveyed, surveyed ?? SURVEY_SOURCES);
  }

  workFor(around: Point, timeLeft: () => number): boolean {
    if (!this.#steps) return true;
    while (!this.#city) {
      const step = this.#steps.next();
      if (step.done) this.#city = step.value;
      if (timeLeft() < LEAST_SLICE_MS) return false;
    }
    if (this.#view) return this.#view.buildAround(around, Math.max(LEAST_SLICE_MS, timeLeft()));
    this.#view = this.#paint(this.#city);
    return false;
  }

  admitGuessedSide(tell: () => void): void {
    if (this.#isSideGuessed) tell();
    this.#isSideGuessed = false;
  }

  dispose(): void {
    this.#view?.dispose();
  }

  async #deliver(api: WorldApi, { area, network, surveyed }: Plot, painterReady: Promise<void>): Promise<void> {
    const side = api.loadDrivingSide(area).catch((): DrivingSide => {
      this.#isSideGuessed = true;
      return "right";
    });
    const loads = [api.loadStreets(area), this.scenery, api.loadTerrain(area), side, api.loadSurvey(area, surveyed), painterReady] as const;
    const [streets, scenery, terrain, drivingSide, survey] = await Promise.all(loads);
    this.#surveyed = [...(scenery.surveyed ?? []), ...(survey.trees ? (["trees"] as const) : [])];
    this.#steps = citySteps({ area, network, scenery, terrain, drivingSide, survey, streets });
  }
}

function keyOf({ lat, lon, size }: Area): string {
  return `${lat},${lon},${size}`;
}
