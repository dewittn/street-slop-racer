import settings from "../../config/online.json";
import text from "../../config/text/online.json";
import { planRivalRoutes } from "../../src/course/rival-routes";
import type { RaceRequest } from "../../src/course/types";
import type { Area } from "../../src/geo/projection";
import { readToServer, type ClosedReason, type FromServer, type GameCall, type Links, type Profile, type RaceOrder, type ToServer } from "../../src/online/protocol";
import { stageOf } from "../../src/replay/saved-replay";
import { cars, findCar } from "../../src/sim/cars";
import { Race } from "../../src/sim/race";
import { fieldOf, type Entrant } from "../../src/sim/starting-grid";
import { timedRunFor } from "../../src/sim/timed-run";
import type { City } from "../../src/world/city";
import { cityFor } from "../../src/world/parked-cars";
import type { RoadNetwork } from "../../src/world/road-network";
import type { SurveySource } from "../../src/world/survey-sources";
import { fill } from "../../src/ui/dom";
import { areaOf, requestFor } from "./game-request";
import { RaceHost } from "./race-host";

export type Socket = { send: (text: string) => number; close: () => void; getBufferedAmount: () => number };
export type RoomWorld = {
  network: (area: Area) => Promise<RoadNetwork>;
  surveysOf: (area: Area) => Promise<SurveySource[]>;
  prepare: (area: Area) => Promise<void>;
  city: (area: Area, network: RoadNetwork, surveyed: readonly SurveySource[]) => Promise<City>;
};
export type Member = { id: number; socket: Socket; isHost: boolean; profile: Profile; race?: number };

const { mostPlayers, paints, loadSeconds, race: { mostWaitingBytes } } = settings;

export class Room {
  area?: Area;
  readonly #world: RoomWorld;
  readonly #links: Links;
  readonly #members = new Map<number, Member>();
  #nextId = 0;
  #raceNumber = 0;
  #isRacing = false;
  #race?: RaceHost;
  #loadTimer?: ReturnType<typeof setTimeout>;

  constructor(world: RoomWorld, links: Links) {
    this.#world = world;
    this.#links = links;
  }

  join(socket: Socket, isHost: boolean): Member | undefined {
    if (this.#members.size >= mostPlayers) {
      turnAway(socket, "full");
      return undefined;
    }
    const id = this.#nextId++;
    const member = { id, socket, isHost, profile: { name: fill(text.guestName, { number: id + 1 }), carId: cars[0].id, horn: "classic" as const, isReady: isHost } };
    this.#members.set(id, member);
    this.#announce();
    return member;
  }

  leave(member: Member): void {
    if (!this.#members.delete(member.id)) return;
    this.#quitRace(member);
    this.#announce();
  }

  async hear(member: Member, words: string): Promise<void> {
    const message = readToServer(words);
    switch (message.type) {
      case "profile":
        member.profile = { name: message.name, carId: message.carId, horn: message.horn, isReady: message.isReady || member.isHost };
        return this.#announce();
      case "ready":
        if (message.race === this.#race?.number) this.#race.ready(member.id);
        return this.#startWhenReady();
      case "drive":
        if (message.race === this.#race?.number) this.#race.drive(member.id, message);
        return;
      case "respawn":
        return this.#race?.respawn(member.id);
      default:
        if (member.isHost) await this.#obey(message);
        else if (message.type === "race-off") this.#quitRace(member);
    }
  }

  close(reason: ClosedReason): void {
    this.#endRace();
    for (const { socket } of this.#members.values()) turnAway(socket, reason);
    this.#members.clear();
  }

  async #obey(message: GameCall | Extract<ToServer, { type: "area" | "race-off" }>): Promise<void> {
    if (message.type === "area") {
      this.area = message.area;
      this.#announce();
      if (!this.#isRacing) this.#world.prepare(message.area).catch(() => undefined);
    } else if (message.type === "race-off") this.#callOff();
    else await this.#prepare(message);
  }

  async #prepare(call: GameCall): Promise<void> {
    this.#endRace();
    const number = ++this.#raceNumber;
    this.#isRacing = true;
    const area = areaOf(call);
    this.area = area;
    const players = [...this.#members.values()].filter(({ profile }) => profile.isReady);
    for (const player of players) player.race = number;
    this.#announce();
    try {
      const [network, surveyed] = await Promise.all([this.#world.network(area), this.#world.surveysOf(area)]);
      const planned = requestFor(call, network);
      const { carId, horn } = players[0].profile;
      const setup = { ...planned.setup, carId, horn, rivals: Math.min(planned.setup.rivals, mostPlayers - players.length) };
      const request = { ...planned, setup };
      const entrants = entrantsFrom(players);
      const cast = fieldOf(entrants, setup.rivals).map(({ name, carId: car, paint }, id) => ({ id, name, carId: car, paint, horn: entrants[id]?.horn }));
      const order: Omit<RaceOrder, "seat"> = { race: number, name: request.courseName, area, stage: stageOf(request, surveyed), setup, cast, rules: call.rules };
      if (number !== this.#raceNumber) return;
      players.forEach((player, seat) => tell(player, { type: "prepare", order: { ...order, seat } }));
      const city = await this.#world.city(area, network, surveyed);
      if (number !== this.#raceNumber) return;
      const race = Object.assign(makeRace(request, city, entrants), call.rules);
      const runs = players.flatMap(() => timedRunFor(request) ?? []);
      this.#seat(new RaceHost(number, race, { runs, onOver: () => this.#finishRace() }), players);
    } catch (error) {
      if (number === this.#raceNumber) this.#callOff(error instanceof Error ? error.message : String(error));
    }
  }

  #quitRace(member: Member): void {
    member.race = undefined;
    this.#race?.leave(member.id);
    this.#startWhenReady();
  }

  #seat(host: RaceHost, players: readonly Member[]): void {
    this.#race = host;
    players.forEach((player, seat) => {
      if (player.race !== host.number) return;
      host.seat(player.id, seat, (tick) => {
        if (player.socket.getBufferedAmount() > mostWaitingBytes) return false;
        tell(player, { type: "tick", ...tick });
        return true;
      });
    });
    this.#loadTimer = setTimeout(() => host.start(), loadSeconds * 1000);
  }

  #startWhenReady(): void {
    if (this.#race && !this.#race.isRunning && this.#race.isEveryoneReady) this.#race.start();
  }

  #finishRace(): void {
    this.#isRacing = false;
    this.#announce();
  }

  #callOff(problem?: string): void {
    this.#endRace();
    for (const member of this.#members.values()) tell(member, { type: "race-off", problem });
    this.#announce();
  }

  #endRace(): void {
    clearTimeout(this.#loadTimer);
    this.#race?.stop();
    this.#race = undefined;
    this.#raceNumber++;
    this.#isRacing = false;
  }

  #announce(): void {
    const players = [...this.#members.values()].map(({ id, isHost, profile }) => ({ id, isHost, ...profile }));
    for (const member of this.#members.values()) {
      const links = member.isHost ? this.#links : undefined;
      tell(member, { type: "room", you: member.id, players, area: this.area, isRacing: this.#isRacing, links });
    }
  }
}

export function turnAway(socket: Socket, reason: ClosedReason): void {
  socket.send(JSON.stringify({ type: "closed", reason } satisfies FromServer));
  socket.close();
}

function tell({ socket }: Member, message: FromServer): void {
  socket.send(JSON.stringify(message));
}

function makeRace({ network, draft, route, setup }: RaceRequest, city: City, entrants: readonly Entrant[]): Race {
  const rivalRoutes = route.isOpen && !route.isFree ? planRivalRoutes(network, draft, setup.rivals) : [];
  const [{ name }, ...guests] = entrants;
  return new Race({ city: cityFor(setup, city), route, rivalRoutes, setup, closedEdges: draft.closedEdges, playerName: name, guests });
}

function entrantsFrom(players: readonly Member[]): Entrant[] {
  const taken = new Set<string>();
  return players.map(({ profile: { name, carId, horn } }) => {
    const usual = findCar(carId).paint;
    const paint = taken.has(usual) ? (paints.find((spare) => !taken.has(spare)) ?? usual) : usual;
    taken.add(paint);
    return { name, carId, horn, paint };
  });
}
