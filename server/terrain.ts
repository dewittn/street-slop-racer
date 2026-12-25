import { blurred } from "../src/geo/blur";
import type { Polygon } from "../src/geo/polygon";
import { widened, type Area } from "../src/geo/projection";
import { forEachPointInside, type GridShape } from "../src/world/grid-points";
import { roundHeight } from "../src/world/height-code";
import type { SurveySource } from "../src/world/survey-sources";
import type { TerrainData } from "../src/world/terrain";
import type { ServiceConfig } from "./config";
import { within } from "./deadline";
import type { HeightMap } from "./height-mosaic";
import { HeightTiles, type Outside } from "./height-tiles";

export type FindSea = (area: Area) => Promise<Polygon[]>;

const DEEPEST_SEA_M = -4;
const SEA_BED_M = -3;

export class TerrainClient {
  readonly #settings: ServiceConfig["terrain"];
  readonly #world: HeightTiles;
  readonly #survey: HeightTiles;
  readonly #findSea: FindSea;

  constructor(settings: ServiceConfig["terrain"], outside: Outside, findSea: FindSea) {
    this.#settings = settings;
    this.#findSea = findSea;
    this.#world = new HeightTiles("terrain", settings.world, outside);
    this.#survey = new HeightTiles("ground", settings.survey, outside);
  }

  async loadGrid(area: Area, wanted?: readonly SurveySource[]): Promise<TerrainData> {
    if (wanted && !wanted.includes("ground")) return this.#loadWorld(area);
    const survey = this.#loadSurvey(area);
    if (wanted) return survey;
    return within(survey, this.#settings.survey.patienceMs, "The survey of the ground").catch((error: unknown) => {
      process.stderr.write(`Using the coarser elevation tiles: ${String(error)}\n`);
      return this.#loadWorld(area);
    });
  }

  async #loadSurvey(area: Area): Promise<TerrainData> {
    const shape = gridOver(area, this.#settings);
    const [found, sea] = await Promise.all([this.#survey.over(area, shape), this.#findSea(widened(area, this.#settings.marginM))]);
    const known = found.isFine.reduce((total, isFine) => total + isFine, 0) / found.isFine.length;
    const isFine = known >= this.#settings.survey.leastKnown;
    const map = isFine ? found : await this.#world.over(area, shape);
    for (const water of sea) forEachPointInside(shape, water, (index) => (map.heights[index] = Math.min(map.heights[index], SEA_BED_M)));
    return this.#finish(shape, map, { isSurveyed: true, isFine });
  }

  async #loadWorld(area: Area): Promise<TerrainData> {
    const shape = gridOver(area, this.#settings);
    return this.#finish(shape, await this.#world.over(area, shape), { isSurveyed: false, isFine: false });
  }

  #finish(shape: GridShape, { heights, isFine }: HeightMap, kind: Pick<TerrainData, "isSurveyed" | "isFine">): TerrainData {
    const base = roundHeight(heights[Math.floor(heights.length / 2)]);
    const raised = heights.map((height) => Math.max(DEEPEST_SEA_M, height));
    const calm = isFine.includes(0) ? blurred(raised, shape.cells, this.#settings.blurPasses) : raised;
    return { shape, base, elevations: raised.map((height, i) => roundHeight(isFine[i] ? height : calm[i])), ...kind };
  }
}

export function gridOver(area: Area, { cellSizeM, marginM }: Pick<ServiceConfig["terrain"], "cellSizeM" | "marginM">): GridShape {
  const intervals = Math.ceil((area.size + marginM * 2) / cellSizeM);
  return { cells: intervals + 1, cellSize: cellSizeM, half: (intervals * cellSizeM) / 2 };
}
