import { widened, type Area } from "../../src/geo/projection";
import type { OsmData, OsmElement } from "../../src/world/osm";
import type { SurveySource } from "../../src/world/survey-sources";
import { isDetailed } from "../area";
import type { ServiceConfig } from "../config";
import { within } from "../deadline";
import type { DiskCache } from "../disk-cache";
import type { Geocoder } from "../geocoder";
import type { SurveyedBuilding } from "./building-parts";
import { BuildingTiles } from "./building-tiles";
import { BuildingUses, type BuildingUse } from "./building-uses";
import { Canopy } from "./canopy";
import { Greenness } from "./greenness";
import { addPlaces } from "./place-facts";
import { Places, type KnownPlace } from "./places";
import { addUses, mergeBuildings } from "./survey-buildings";

type SurveyPart<T> = (ring: Area, area: Area) => Promise<T[]>;
export type SurveyParts = { buildings: SurveyPart<SurveyedBuilding>; uses: SurveyPart<BuildingUse>; places: SurveyPart<KnownPlace> };
type Wanted = readonly SurveySource[] | undefined;

export class Surveyor {
  readonly #geocoder: Pick<Geocoder, "countryOf">;
  readonly #parts: SurveyParts;
  readonly #canopy: Canopy;
  readonly #greenness: Greenness;
  readonly #marginM: number;
  readonly #patienceMs: number;

  constructor(config: ServiceConfig, cache: DiskCache, geocoder: Pick<Geocoder, "countryOf">, parts: SurveyParts = partsFrom(config, cache, geocoder)) {
    this.#geocoder = geocoder;
    this.#parts = parts;
    this.#marginM = config.terrain.marginM;
    this.#patienceMs = config.survey.patienceMs;
    this.#canopy = new Canopy(config, cache);
    this.#greenness = new Greenness(config, cache);
  }

  async improve(area: Area, scenery: Promise<OsmData>, keepsMapped: boolean, wanted?: Wanted): Promise<OsmData> {
    const parts = this.#parts;
    const surveys = Promise.all([
      this.#ask("buildings", parts.buildings, area, wanted),
      this.#ask("uses", parts.uses, area, wanted),
      this.#ask("places", parts.places, area, wanted),
    ]);
    surveys.catch(() => undefined);
    const { elements } = await scenery;
    const [buildings, uses, places] = await surveys;
    const isSurveyed = buildings !== undefined && buildings.length > 0;
    const mapped = keepsMapped || !isSurveyed ? elements : elements.filter(isLand);
    const merged = isSurveyed ? mergeBuildings(area, this.#marginM, mapped, buildings) : mapped;
    const found = { buildings, uses, places };
    return {
      elements: addPlaces(area, addUses(area, merged, uses ?? []), places ?? []),
      hasSurroundings: isSurveyed,
      surveyed: (["buildings", "uses", "places"] as const).filter((source) => found[source] !== undefined),
    };
  }

  treesIn(area: Area, isNeeded: boolean): Promise<Uint8Array> {
    const trees = this.#canopy.treesIn(area);
    return isNeeded ? trees : this.#patiently(trees, "The tree survey");
  }

  async greennessOf(area: Area): Promise<Uint8Array> {
    const country = this.#geocoder.countryOf(area).catch(() => "");
    return this.#patiently(country.then((code) => this.#greenness.load(area, code)), "The greenness survey");
  }

  async #ask<T>(source: SurveySource, load: SurveyPart<T>, area: Area, wanted: Wanted): Promise<T[] | undefined> {
    if (wanted && !wanted.includes(source)) return undefined;
    const answer = load(widened(area, this.#marginM), area);
    if (wanted) return answer;
    return this.#patiently(answer, `The survey of ${source}`).catch((error: unknown) => {
      process.stderr.write(`Guessing without the survey of ${source}: ${String(error)}\n`);
      return undefined;
    });
  }

  #patiently<T>(work: Promise<T>, what: string): Promise<T> {
    return within(work, this.#patienceMs, what);
  }
}

function partsFrom(config: ServiceConfig, cache: DiskCache, geocoder: Pick<Geocoder, "countryOf">): SurveyParts {
  const buildings = new BuildingTiles(config.overture, config.userAgent, cache);
  const uses = new BuildingUses(config.buildingUses, config.userAgent, cache);
  const places = new Places(config.overture, config.userAgent, cache);
  return {
    buildings: (ring) => buildings.load(ring),
    uses: async (ring, area) => (uses.covers(await geocoder.countryOf(area)) ? uses.load(ring) : []),
    places: async (ring, area) => (isDetailed(area) ? places.load(ring) : []),
  };
}

function isLand({ tags }: OsmElement): boolean {
  return !tags?.building;
}
