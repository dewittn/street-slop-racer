import type { RaceRequest } from "../course/types";
import { buildCityView, loadCityTextures, type CityView } from "../render/world/city-view";
import type { WorldApi } from "../world/api";
import { buildCity } from "../world/build-city";
import type { City, DrivingSide } from "../world/city";
import type { LoadingStep } from "./loading-screen";

export type LoadedCity = { city: City; view: CityView };

type Loading = { announce: (step: LoadingStep) => Promise<void>; onUnknownDrivingSide: () => void };

export class CityLoader {
  readonly #api: WorldApi;
  #current?: LoadedCity & { key: string };

  constructor(api: WorldApi) {
    this.#api = api;
  }

  async load({ area, network, draft }: RaceRequest, { announce, onUnknownDrivingSide }: Loading): Promise<LoadedCity> {
    const key = `${area.lat},${area.lon},${area.size}`;
    if (this.#current?.key === key) {
      this.#current.view.setClosedEdges(draft.closedEdges);
      return this.#current;
    }

    const sideRequest = this.#api.loadDrivingSide(area).catch((): DrivingSide => {
      onUnknownDrivingSide();
      return "right";
    });
    const terrainRequest = this.#api.loadTerrain(area);
    terrainRequest.catch(() => undefined);
    const texturesRequest = loadCityTextures();
    texturesRequest.catch(() => undefined);
    await announce("scenery");
    const scenery = await this.#api.loadScenery(area);
    await announce("terrain");
    const [terrain, drivingSide] = await Promise.all([terrainRequest, sideRequest]);
    await announce("city");
    const city = buildCity({ area, network, scenery, terrain, drivingSide });
    await announce("paint");
    await texturesRequest;
    const view = buildCityView(city, draft.closedEdges);
    this.#current?.view.dispose();
    this.#current = { key, city, view };
    return this.#current;
  }
}
