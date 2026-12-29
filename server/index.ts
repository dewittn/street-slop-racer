import text from "../config/text/app.json";
import homepage from "../src/index.html";
import { parseArea } from "./area";
import { config } from "./config";
import { RoomKeeper } from "./online/room-keeper";
import { MAX_IDLE_SECONDS, route, worldRoutes } from "./world-routes";
import { WorldSource } from "./world-source";

const MAPLIBRE_WORKER = Bun.file(new URL("../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url));
const OWN_NAMES = ["127.0.0.1", "localhost"];

const world = new WorldSource(config);
const rooms = new RoomKeeper(world);

function isFromGame({ headers }: Request): boolean {
  const origin = URL.parse(headers.get("origin") ?? "");
  return origin !== null && origin.host === headers.get("host") && OWN_NAMES.includes(origin.hostname);
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? config.port),
  hostname: "127.0.0.1",
  idleTimeout: MAX_IDLE_SECONDS,
  development: process.env.NODE_ENV !== "production",
  routes: {
    "/": homepage,
    ...worldRoutes(world),
    "/api/area-name": route(async (query) => Response.json({ name: await world.tiles.nameOf(parseArea(query)) })),
    "/api/places": route(async (query) => Response.json(await world.geocoder.search(query.get("q")))),
    "/api/room": (request, server) => {
      const isHosting = isFromGame(request) && server.upgrade(request, { data: { isHost: true } });
      return isHosting ? undefined : Response.json({ isOpen: rooms.isOpen });
    },
    "/vendor/maplibre-gl-worker.mjs": new Response(await MAPLIBRE_WORKER.bytes(), {
      headers: { "Content-Type": "text/javascript" },
    }),
  },
  websocket: rooms.websocket,
  fetch: () => Response.json({ error: "Not found." }, { status: 404 }),
});

process.stdout.write(`${text.name} is running at ${server.url}\n`);
