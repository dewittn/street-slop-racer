import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import settings from "../../../config/online.json";
import { Room, type RoomWorld } from "../../../server/online/room";
import type { SavedCourse } from "../../../src/course/course-store";
import type { City } from "../../../src/world/city";
import { loadRussianHill } from "../../russian-hill";
import { enter, Guest, hillCourseToSend, hillWorld, PROFILE, RULES, runCall, say } from "./room-parts";

const LINKS = { network: ["http://192.168.7.231:5181"], tailscale: [], path: "/?room=abc" };
let city: City;
let course: SavedCourse;
let room: Room;

beforeAll(async () => {
  city = await loadRussianHill();
  course = hillCourseToSend(city);
});

afterEach(() => room.close("host-left"));

function openRoom(world: RoomWorld = hillWorld(city)): { host: Guest; guest: Guest } {
  room = new Room(world, LINKS);
  return { host: enter(room, true), guest: enter(room) };
}

const startRace = (host: Guest) => say(room, host, { type: "race", course, rules: RULES });

describe("the starting grid", () => {
  test("everyone sees who's there, and only the host sees the links", async () => {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    expect(host.last("room").players).toMatchObject([{ isHost: true, isReady: true }, { name: "Ben", carId: "arrow", isHost: false, isReady: true }]);
    expect(host.last("room").links).toEqual(LINKS);
    expect(guest.last("room").links).toBeUndefined();
  });

  test("turns people away when every spot is taken", () => {
    const { host } = openRoom();
    while (host.last("room").players.length < settings.mostPlayers) enter(room);
    const late = enter(room);
    expect(late.last("closed").reason).toBe("full");
    expect(late.isClosed).toBe(true);
  });

  test("a guest who leaves is gone from the list", () => {
    const { host, guest } = openRoom();
    room.leave(guest.member!);
    expect(host.last("room").players).toHaveLength(1);
  });

  test("a guest can't start or aim the race", async () => {
    const { guest } = openRoom();
    await startRace(guest);
    await say(room, guest, { type: "area", area: city.area });
    expect(guest.all("prepare")).toEqual([]);
    expect(room.area).toBeUndefined();
  });

  test("closing the room tells everyone why", () => {
    const { guest } = openRoom();
    room.close("host-left");
    expect(guest.last("closed").reason).toBe("host-left");
    expect(guest.isClosed).toBe(true);
  });
});

describe("starting a race", () => {
  test("everyone who's ready gets their own seat in the same race", async () => {
    const { host, guest } = openRoom();
    const watcher = enter(room);
    await say(room, guest, { ...PROFILE, carId: "comet" });
    await startRace(host);
    const [first, second] = [host.last("prepare").order, guest.last("prepare").order];
    expect([first.seat, second.seat]).toEqual([0, 1]);
    expect(second.cast.map(({ name }) => name)).toEqual([expect.any(String), "Ben", expect.any(String)]);
    expect(new Set(second.cast.map(({ paint }) => paint)).size).toBe(3);
    expect(host.last("tick")).toMatchObject({ step: 0, phase: "countdown" });
    expect(watcher.all("prepare")).toEqual([]);
    expect(watcher.last("room").isRacing).toBe(true);
  });

  test("waits until everyone has loaded", async () => {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    await startRace(host);
    const { race } = host.last("prepare").order;
    await say(room, host, { type: "ready", race });
    await Bun.sleep(60);
    expect(host.last("tick").step).toBe(0);
    await say(room, guest, { type: "ready", race });
    await Bun.sleep(60);
    expect(host.last("tick").step).toBeGreaterThan(0);
  });

  test("doesn't wait for someone who quit while loading", async () => {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    await startRace(host);
    await say(room, host, { type: "ready", race: host.last("prepare").order.race });
    await say(room, guest, { type: "race-off" });
    await Bun.sleep(60);
    expect(host.last("tick").step).toBeGreaterThan(0);
  });

  test("the host can end it for everyone", async () => {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    await startRace(host);
    await say(room, host, { type: "race-off" });
    expect(guest.last("race-off")).toEqual({ type: "race-off" });
    expect(guest.last("room").isRacing).toBe(false);
  });

  test("the host's city is made from the surveys that everyone is told about", async () => {
    const used: unknown[] = [];
    const world = { ...hillWorld(city), surveysOf: () => Promise.resolve(["uses" as const]) };
    const { host, guest } = openRoom({ ...world, city: (area, network, surveyed) => (used.push(surveyed), world.city(area, network, surveyed)) });
    await say(room, guest, PROFILE);
    await startRace(host);
    expect(used).toEqual([["uses"]]);
    expect(guest.last("prepare").order.stage.surveyed).toEqual(["uses"]);
  });

  test("the city is built as soon as the host picks an area, but not during a race", async () => {
    const prepared: unknown[] = [];
    const prepare = (area: unknown) => {
      prepared.push(area);
      return Promise.reject(new Error("too early"));
    };
    const { host, guest } = openRoom({ ...hillWorld(city), prepare });
    await say(room, guest, { type: "area", area: city.area });
    expect(prepared).toEqual([]);
    await say(room, host, { type: "area", area: city.area });
    expect(prepared).toEqual([{ lat: city.area.lat, lon: city.area.lon, size: city.area.size }]);
    await startRace(host);
    await say(room, host, { type: "area", area: city.area });
    expect(prepared).toHaveLength(1);
  });

  test("says why when the city can't be loaded", async () => {
    const { host, guest } = openRoom({ ...hillWorld(city), city: () => Promise.reject(new Error("the map servers are down")) });
    await say(room, guest, PROFILE);
    await startRace(host);
    expect(guest.last("race-off").problem).toBe("the map servers are down");
  });

  test("a race that was called off while loading never appears", async () => {
    const loading = Promise.withResolvers<City>();
    const { host, guest } = openRoom({ ...hillWorld(city), city: () => loading.promise });
    await say(room, guest, PROFILE);
    const preparing = startRace(host);
    await Bun.sleep(5);
    await say(room, host, { type: "race-off" });
    loading.resolve(city);
    await preparing;
    expect(guest.all("tick")).toEqual([]);
  });
});

describe("the games without a course", () => {
  async function play(game: "rush" | "derby" | "free") {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    await say(room, host, runCall(city, game));
    return { host, guest };
  }

  test("everyone gets the same streets, without computer rivals", async () => {
    const { host, guest } = await play("derby");
    const [first, second] = [host.last("prepare").order, guest.last("prepare").order];
    expect(first.stage).toEqual(second.stage);
    expect(first).toMatchObject({ name: "Demolition Derby", area: course.area, stage: { route: { isDerby: true } } });
    expect(first.cast).toHaveLength(2);
    expect(guest.last("tick").own.run).toMatchObject({ game: "derby", score: { cars: 0 } });
  });

  test("a rush sends its corners, and each person their own clock", async () => {
    const { guest } = await play("rush");
    expect(guest.last("prepare").order.stage.route.gates[1].corner!.streets.length).toBeGreaterThan(0);
    expect(guest.last("tick").own.run).toMatchObject({ game: "rush", score: { points: 0 }, multiplier: 1 });
  });

  test("a free drive has no countdown and no score", async () => {
    const { guest } = await play("free");
    expect(guest.last("tick").phase).toBe("racing");
    expect(guest.last("tick").own.run).toBeUndefined();
  });

  test("says why when there is nowhere to start", async () => {
    const { host, guest } = openRoom();
    await say(room, guest, PROFILE);
    await say(room, host, runCall(city, "free", { closedEdges: city.network.edges.map(({ id }) => id) }));
    expect(guest.last("race-off").problem).toContain("no open street");
    expect(guest.last("room").isRacing).toBe(false);
  });

  test("a guest can't start one", async () => {
    const { guest } = openRoom();
    await say(room, guest, runCall(city, "free"));
    expect(guest.all("prepare")).toEqual([]);
  });
});
