import type { Area, LatLon } from "../geo/projection";
import type { DrivingSide } from "./city";
import type { OsmData } from "./osm";
import type { CitySurvey } from "./city";
import { haveSameSources, SURVEY_SOURCES, type SurveySource } from "./survey-sources";
import type { GridShape } from "./terrain";
import { TreeSurvey } from "./tree-survey";

export type Place = LatLon & { name: string };
export type TerrainData = { shape: GridShape; elevations: Float32Array };

export class WorldApi {
  readonly #loads = new Map<string, Promise<unknown>>();

  loadStreets(area: Area): Promise<OsmData> {
    return this.#once(`/api/streets?${areaQuery(area)}`, (response) => response.json() as Promise<OsmData>);
  }

  async loadScenery(area: Area, surveyed?: readonly SurveySource[]): Promise<OsmData> {
    const best = `/api/scenery?${areaQuery(area)}`;
    const read = (response: Response) => response.json() as Promise<OsmData>;
    if (!surveyed) {
      const scenery = await this.#once(best, read);
      if (!haveSameSources(["trees", ...(scenery.surveyed ?? [])], SURVEY_SOURCES)) this.#loads.delete(best);
      return scenery;
    }
    const known = await (this.#loads.get(best) as Promise<OsmData> | undefined)?.catch(() => undefined);
    const wanted = surveyed.filter((source) => source !== "trees");
    if (known && haveSameSources(known.surveyed ?? [], wanted)) return known;
    return this.#once(`${best}&surveys=${wanted.join(",")}`, read);
  }

  loadTerrain(area: Area): Promise<TerrainData> {
    return this.#once(`/api/terrain?${areaQuery(area)}`, async (response) => {
      const shape = JSON.parse(response.headers.get("X-Grid") ?? "null") as GridShape | null;
      if (!shape) throw new Error("The elevation data arrived without its grid description.");
      return { shape, elevations: new Float32Array(await response.arrayBuffer()) };
    });
  }

  loadDrivingSide(area: Area): Promise<DrivingSide> {
    return this.#once(`/api/driving-side?${areaQuery(area)}`, async (response) => {
      const { side } = (await response.json()) as { side: DrivingSide };
      return side;
    });
  }

  async loadSurvey(area: Area, surveyed?: readonly SurveySource[]): Promise<CitySurvey> {
    const greenness = this.#loadBytes("/api/greenness", area).catch(() => undefined);
    const trees = await this.#loadTrees(area, surveyed);
    const green = await greenness;
    return { trees: trees && new TreeSurvey(trees), greenness: green && new Uint8Array(green) };
  }

  preload(area: Area): void {
    const loads = [this.loadStreets(area), this.loadScenery(area), this.loadTerrain(area), this.loadDrivingSide(area), this.loadSurvey(area)];
    for (const load of loads) load.catch(() => undefined);
  }

  loadAreaName(area: Area): Promise<string | undefined> {
    return this.#once(`/api/area-name?${areaQuery(area)}`, async (response) => {
      const { name } = (await response.json()) as { name?: string };
      return name;
    });
  }

  searchPlaces(text: string): Promise<Place[]> {
    return this.#once(`/api/places?${new URLSearchParams({ q: text })}`, (response) => response.json() as Promise<Place[]>);
  }

  async #loadTrees(area: Area, surveyed?: readonly SurveySource[]): Promise<ArrayBuffer | undefined> {
    if (surveyed && !surveyed.includes("trees")) return undefined;
    const trees = await this.#loadBytes("/api/trees", area).catch(() => undefined);
    return trees ?? (surveyed && this.#loadBytes("/api/trees", area, "&surveys=trees"));
  }

  #loadBytes(path: string, area: Area, choice = ""): Promise<ArrayBuffer> {
    return this.#once(`${path}?${areaQuery(area)}${choice}`, (response) => response.arrayBuffer());
  }

  #once<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
    const known = this.#loads.get(url) as Promise<T> | undefined;
    if (known) return known;
    const load = request(url).then(read);
    this.#loads.set(url, load);
    load.catch(() => this.#loads.delete(url));
    return load;
  }
}

async function request(url: string): Promise<Response> {
  const response = await fetch(url);
  if (response.ok) return response;
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error ?? `The game server replied with HTTP ${response.status}.`);
}

function areaQuery({ lat, lon, size }: Area): string {
  return new URLSearchParams({ lat: String(lat), lon: String(lon), size: String(size) }).toString();
}
