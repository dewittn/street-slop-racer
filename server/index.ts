import homepage from "../src/index.html";
import { isDetailed, parseArea } from "./area";
import { config } from "./config";
import { DiskCache } from "./disk-cache";
import { Geocoder } from "./geocoder";
import { toErrorResponse } from "./http-error";
import { OverpassClient } from "./overpass";
import { loadDetailedScenery } from "./detailed-scenery";
import { SceneryTiles } from "./scenery-tiles";
import { TerrainClient } from "./terrain";

const cache = new DiskCache(config.cacheDirectory);
const overpass = new OverpassClient(config.overpass, config.userAgent, cache);
const sceneryTiles = new SceneryTiles(config.sceneryTiles, config.userAgent, cache);
const terrain = new TerrainClient(config.terrain, config.userAgent, cache);
const geocoder = new Geocoder(config, cache);

const MAPLIBRE_WORKER = Bun.file(new URL("../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url));
const MAX_IDLE_SECONDS = 255;

type Handler = (query: URLSearchParams) => Promise<Response>;

function route(handler: Handler) {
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

function jsonResponse(data: Uint8Array): Response {
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "application/json" } });
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? config.port),
  hostname: "127.0.0.1",
  idleTimeout: MAX_IDLE_SECONDS,
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": homepage,
    "/api/streets": route(async (query) => jsonResponse(await overpass.load("streets", parseArea(query)))),
    "/api/scenery": route(async (query) => {
      const area = parseArea(query);
      return Response.json(isDetailed(area) ? await loadDetailedScenery(area, overpass, sceneryTiles) : await sceneryTiles.load(area));
    }),
    "/api/terrain": route(async (query) => {
      const { header, heights } = await terrain.loadGrid(parseArea(query));
      return new Response(new Uint8Array(heights.buffer as ArrayBuffer), {
        headers: { "Content-Type": "application/octet-stream", "X-Grid": JSON.stringify(header) },
      });
    }),
    "/api/area-name": route(async (query) => Response.json({ name: await sceneryTiles.nameOf(parseArea(query)) })),
    "/api/places": route(async (query) => Response.json(await geocoder.search(query.get("q")))),
    "/api/driving-side": route(async (query) => Response.json({ side: await geocoder.drivingSide(parseArea(query)) })),
    "/vendor/maplibre-gl-worker.mjs": new Response(await MAPLIBRE_WORKER.bytes(), {
      headers: { "Content-Type": "text/javascript" },
    }),
  },
  fetch: () => Response.json({ error: "Not found." }, { status: 404 }),
});

process.stdout.write(`Street View Racer is running at ${server.url}\n`);
