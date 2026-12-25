import type { Area } from "../src/geo/projection";
import { haveSameSources, readSources, SCENERY_SOURCES, type SurveySource } from "../src/world/survey-sources";
import { packHeights } from "../src/world/height-code";
import { areaKey, parseArea } from "./area";
import { toErrorResponse } from "./http-error";
import type { Goods } from "./parcels";
import type { WorldSource } from "./world-source";

type Handler = (query: URLSearchParams, request: Request) => Promise<Response>;
type Gather = (area: Area, wanted?: SurveySource[]) => Promise<Goods>;

export const MAX_IDLE_SECONDS = 255;

export function route(handler: Handler) {
  return {
    GET: async (request: Request) => {
      try {
        return await handler(new URL(request.url).searchParams, request);
      } catch (error) {
        return toErrorResponse(error);
      }
    },
  };
}

export function worldRoutes(world: WorldSource, check: (area: Area) => void = () => undefined) {
  const parcel = (name: string, gather: Gather) =>
    route((query, request) => {
      const area = parseArea(query);
      check(area);
      const wanted = sourcesIn(query);
      return world.parcels.send(request, `${name} ${areaKey(area)} ${wanted?.toSorted().join() ?? "any"}`, () => gather(area, wanted));
    });
  return {
    "/api/streets": parcel("streets", async (area) => ({ body: await world.streets(area), type: "application/json" })),
    "/api/scenery": parcel("scenery", async (area, wanted) => {
      const scenery = await world.scenery(area, wanted);
      const isFinal = wanted !== undefined || haveSameSources(scenery.surveyed ?? [], SCENERY_SOURCES);
      return { body: JSON.stringify(scenery), type: "application/json", isFinal };
    }),
    "/api/terrain": parcel("terrain", async (area, wanted) => {
      const { elevations, ...grid } = await world.terrain(area, wanted);
      const isFinal = wanted !== undefined || grid.isSurveyed;
      return { body: packHeights(elevations, grid.shape.cells), type: "application/octet-stream", headers: { "X-Grid": JSON.stringify(grid) }, isFinal };
    }),
    "/api/trees": parcel("trees", async (area, wanted) => ({ body: await world.trees(area, wanted?.includes("trees")), type: "application/octet-stream" })),
    "/api/greenness": parcel("greenness", async (area) => ({ body: await world.greenness(area), type: "application/octet-stream", isFinal: false })),
    "/api/driving-side": route(async (query) => {
      const area = parseArea(query);
      check(area);
      return Response.json({ side: await world.geocoder.drivingSide(area) });
    }),
  };
}

function sourcesIn(query: URLSearchParams): SurveySource[] | undefined {
  const named = query.get("surveys");
  return named === null ? undefined : readSources(named);
}
