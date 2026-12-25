import { CourseStore, type SavedCourse } from "../../../src/course/course-store";
import { snapToRoad } from "../../../src/course/planner";
import type { Anchor, RaceSetup, RunId } from "../../../src/course/types";
import type { FromServer, GameCall, RunStreets, ToServer } from "../../../src/online/protocol";
import { SettingsStore } from "../../../src/settings/settings-store";
import { CourseSession } from "../../../src/ui/map/course-session";
import type { City } from "../../../src/world/city";
import { Room, type Member, type RoomWorld, type Socket } from "../../../server/online/room";
import { MemoryStorage } from "../../memory-storage";

type Of<Type extends FromServer["type"]> = Extract<FromServer, { type: Type }>;

export const SETUP: RaceSetup = { traffic: "none", rivals: 1, carId: "comet", speed: "street" };
export const RULES = { canWreck: true, bouncesOffCars: true, takesDamage: false };
export const PROFILE = { type: "profile", name: "Ben", carId: "arrow", horn: "classic", isReady: true } as const;

export class Guest implements Socket {
  readonly heard: FromServer[] = [];
  isClosed = false;
  waitingBytes = 0;
  member?: Member;

  send(words: string): number {
    this.heard.push(JSON.parse(words) as FromServer);
    return words.length;
  }

  close(): void {
    this.isClosed = true;
  }

  getBufferedAmount(): number {
    return this.waitingBytes;
  }

  all<Type extends FromServer["type"]>(type: Type): Of<Type>[] {
    return this.heard.filter((message): message is Of<Type> => message.type === type);
  }

  last<Type extends FromServer["type"]>(type: Type): Of<Type> {
    const message = this.all(type).at(-1);
    if (!message) throw new Error(`heard no "${type}"`);
    return message;
  }
}

export function enter(room: Room, isHost = false): Guest {
  const guest = new Guest();
  guest.member = room.join(guest, isHost);
  return guest;
}

export function say(room: Room, { member }: Guest, message: ToServer | object): Promise<void> {
  if (!member) throw new Error("this guest is not in the room");
  return room.hear(member, JSON.stringify(message));
}

export function runCall({ area }: City, game: RunId, changes: Partial<RunStreets> = {}, seed = 5): GameCall {
  return { type: "run", game, streets: { area, setup: SETUP, closedEdges: [], ...changes }, seed, rules: RULES };
}

export function hillWorld(city: City): RoomWorld {
  return { network: () => Promise.resolve(city.network), surveysOf: () => Promise.resolve(city.surveyed), prepare: () => Promise.resolve(), city: () => Promise.resolve(city) };
}

export function hillCourseToSend(city: City): SavedCourse {
  const session = new CourseSession({ area: city.area, network: city.network, settings: new SettingsStore(new MemoryStorage(), "de-DE"), onChange: () => undefined });
  const place = (tool: "start" | "finish", x: number, z: number) => {
    session.editor.pickTool(tool);
    session.editor.place(snapToRoad(city.network, { x, z }) as Anchor, 10);
  };
  place("start", -400, 300);
  place("finish", 400, -400);
  return session.save(new CourseStore(new MemoryStorage()), SETUP);
}
