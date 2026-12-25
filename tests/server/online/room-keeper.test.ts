import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import settings from "../../../config/online.json";
import { config } from "../../../server/config";
import { RoomKeeper, type SeatData } from "../../../server/online/room-keeper";
import { MAX_IDLE_SECONDS } from "../../../server/world-routes";
import { Parcels } from "../../../server/parcels";
import type { WorldSource } from "../../../server/world-source";
import { Guest } from "./room-parts";

type Routes = Record<string, { GET: (request: Request) => Promise<Response> }>;
type GuestDoor = { port: number; hostname: string; idleTimeout: number; routes: Routes };
type GameSocket = Bun.ServerWebSocket<SeatData>;

const AREA = { lat: 37.8022, lon: -122.4175, size: 1200 };
const world = { parcels: new Parcels(config.parcels), streets: () => Promise.resolve(new TextEncoder().encode("{}")) } as unknown as WorldSource;
let doors: GuestDoor[];
let closed: number;
let keeper: RoomKeeper;

beforeEach(() => {
  doors = [];
  closed = 0;
  keeper = new RoomKeeper(world, settings.guestPort, (options) => {
    doors.push(options as unknown as GuestDoor);
    return { port: settings.guestPort, stop: () => Promise.resolve(void closed++) } as unknown as Bun.Server<SeatData>;
  });
});

afterEach(() => keeper.close());

function connect(data: SeatData): GameSocket & Guest {
  const socket = Object.assign(new Guest(), { data }) as unknown as GameSocket & Guest;
  void keeper.websocket.open?.(socket);
  return socket;
}

const keyFrom = (host: Guest) => new URL(host.last("room").links!.path, "http://x").searchParams.get("room")!;
const streets = (size = AREA.size) => doors[0].routes["/api/streets"].GET(new Request(`http://x/api/streets?lat=${AREA.lat}&lon=${AREA.lon}&size=${size}`));

describe("inviting people", () => {
  test("the door for guests is only open while someone is inviting", () => {
    expect(doors).toHaveLength(0);
    const host = connect({ isHost: true });
    expect(doors).toMatchObject([{ port: settings.guestPort, hostname: "0.0.0.0" }]);
    expect(keeper.isOpen).toBe(true);
    void keeper.websocket.close?.(host, 1000, "");
    expect(keeper.isOpen).toBe(false);
    expect(closed).toBe(1);
  });

  test("the right link gets you in, any other doesn't", () => {
    const host = connect({ isHost: true });
    const guest = connect({ isHost: false, key: keyFrom(host) });
    const stranger = connect({ isHost: false, key: "guess" });
    expect(host.last("room").players).toHaveLength(2);
    expect(guest.isClosed).toBe(false);
    expect(stranger.last("closed").reason).toBe("unknown-link");
  });

  test("every invite has a link of its own", () => {
    const first = connect({ isHost: true });
    const key = keyFrom(first);
    void keeper.websocket.close?.(first, 1000, "");
    expect(keyFrom(connect({ isHost: true }))).not.toBe(key);
  });

  test("a second tab is told that the first one is inviting", () => {
    connect({ isHost: true });
    expect(connect({ isHost: true }).last("closed").reason).toBe("taken");
    expect(keeper.isOpen).toBe(true);
  });

  test("says so when another program has the port", () => {
    keeper = new RoomKeeper(world, settings.guestPort, () => {
      throw new Error("EADDRINUSE");
    });
    expect(connect({ isHost: true }).last("closed").reason).toBe("port-busy");
    expect(keeper.isOpen).toBe(false);
  });

  test("guests can only load the area of the race", async () => {
    const host = connect({ isHost: true });
    expect((await streets()).status).toBe(403);
    await keeper.websocket.message?.(host, JSON.stringify({ type: "area", area: { ...AREA, lat: AREA.lat + 1e-9 } }));
    expect((await streets()).status).toBe(200);
    expect((await streets(5000)).status).toBe(403);
  });

  test("a guest can wait as long as the host for a new area to download", () => {
    connect({ isHost: true });
    expect(doors[0].idleTimeout).toBe(MAX_IDLE_SECONDS);
  });

  test("a message that makes no sense changes nothing", async () => {
    const host = connect({ isHost: true });
    const said = host.heard.length;
    await keeper.websocket.message?.(host, "{");
    expect(host.heard).toHaveLength(said);
    expect(keeper.isOpen).toBe(true);
  });
});
