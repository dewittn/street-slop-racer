import type { Area } from "../src/geo/projection";
import { readSources, type SurveySource } from "../src/world/survey-sources";
import { parseArea } from "./area";
import { toErrorResponse } from "./http-error";
import type { WorldSource } from "./world-source";

type Handler = (query: URLSearchParams) => Promise<Response>;

export const MAX_IDLE_SECONDS = 255;

export function route(handler: Handler) {
  return {
    GET: async (request: Request) => {
      try {
        return await handler(new URL(request.url).searchParams);
      } catch (error) {
        return toErrorResponse(error);
      }
    },
  };
}

export function worldRoutes(world: WorldSource, check: (area: Area) => void = () => undefined) {
  const areaIn = (query: URLSearchParams): Area => {
    const area = parseArea(query);
    check(area);
    return area;
  };
  return {
    "/api/streets": route(async (query) => jsonResponse(await world.streets(areaIn(query)))),
    "/api/scenery": route(async (query) => Response.json(await world.scenery(areaIn(query), sourcesIn(query)))),
    "/api/terrain": route(async (query) => {
      const { header, heights } = await world.terrain(areaIn(query));
      return new Response(new Uint8Array(heights.buffer as ArrayBuffer), {
        headers: { "Content-Type": "application/octet-stream", "X-Grid": JSON.stringify(header) },
      });
    }),
    "/api/trees": route(async (query) => bytesResponse(await world.trees(areaIn(query), sourcesIn(query)?.includes("trees")))),
    "/api/greenness": route(async (query) => bytesResponse(await world.greenness(areaIn(query)))),
    "/api/driving-side": route(async (query) => Response.json({ side: await world.geocoder.drivingSide(areaIn(query)) })),
  };
}

function sourcesIn(query: URLSearchParams): SurveySource[] | undefined {
  const named = query.get("surveys");
  return named === null ? undefined : readSources(named);
}

function bytesResponse(data: Uint8Array): Response {
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/octet-stream" } });
}

function jsonResponse(data: Uint8Array): Response {
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/json" } });
}
