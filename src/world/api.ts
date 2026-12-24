import type { Area, LatLon } from "../geo/projection";
import type { DrivingSide } from "./city";
import type { OsmData } from "./osm";
import type { GridShape } from "./terrain";

export type Place = LatLon & { name: string };
export type TerrainData = { shape: GridShape; elevations: Float32Array };

export class WorldApi {
  readonly #loads = new Map<string, Promise<unknown>>();

  loadStreets(area: Area): Promise<OsmData> {
    return this.#once(`/api/streets?${areaQuery(area)}`, (response) => response.json() as Promise<OsmData>);
  }

  loadScenery(area: Area): Promise<OsmData> {
    return this.#once(`/api/scenery?${areaQuery(area)}`, (response) => response.json() as Promise<OsmData>);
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

  preload(area: Area): void {
    const loads = [this.loadStreets(area), this.loadScenery(area), this.loadTerrain(area), this.loadDrivingSide(area)];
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
