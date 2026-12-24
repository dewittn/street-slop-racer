import type { HornId } from "../course/horns";
import type { Area } from "../geo/projection";
import type { PlayerMemory } from "./player-memory";
import type { ClosedReason, FromServer, PlayerCard, Profile, RoomState, ToServer } from "./protocol";
import { RoomLink } from "./room-link";

export type RaceMessage = Extract<FromServer, { type: "prepare" | "tick" | "race-off" }>;
export type RoomProblem = ClosedReason | "lost";

export class RoomClient {
  room?: RoomState;
  problem?: RoomProblem;
  onRace: (message: RaceMessage) => void = () => undefined;
  readonly #url: string;
  readonly #memory: PlayerMemory;
  readonly #listeners: (() => void)[] = [];
  #link?: RoomLink;
  #area?: Area;
  #ride: Pick<Profile, "carId" | "horn">;
  #isReady = false;

  constructor(url: string, memory: PlayerMemory) {
    this.#url = url;
    this.#memory = memory;
    const { carId, horn } = memory.player;
    this.#ride = { carId, horn };
  }

  get isOpen(): boolean {
    return this.#link !== undefined;
  }

  get isReady(): boolean {
    return this.#isReady;
  }

  get isHost(): boolean {
    const { players = [], you } = this.room ?? {};
    return players.some(({ id, isHost }) => isHost && id === you);
  }

  get others(): PlayerCard[] {
    const { players = [], you } = this.room ?? {};
    return players.filter(({ id }) => id !== you);
  }

  get hasCompany(): boolean {
    return this.others.some(({ isReady }) => isReady);
  }

  onChange(listener: () => void): void {
    this.#listeners.push(listener);
  }

  open(): void {
    if (this.#link) return;
    this.problem = undefined;
    this.#link = new RoomLink(this.#url, { onMessage: (message) => this.#hear(message), onLost: () => this.#end("lost") });
    this.introduce();
    if (this.#area) this.send({ type: "area", area: this.#area });
    this.#tell();
  }

  close(): void {
    this.#end();
  }

  send(message: ToServer): void {
    this.#link?.send(message);
  }

  introduce(isReady = this.#isReady): void {
    this.#isReady = isReady;
    this.send({ type: "profile", name: this.#memory.shownName, ...this.#ride, isReady });
  }

  pickCar(carId: string, horn: HornId): void {
    if (carId === this.#ride.carId && horn === this.#ride.horn) return;
    this.#ride = { carId, horn };
    this.introduce();
  }

  aimAt(area: Area): void {
    if (area === this.#area) return;
    this.#area = area;
    this.send({ type: "area", area });
  }

  #hear(message: FromServer): void {
    if (message.type === "closed") return this.#end(message.reason);
    if (message.type !== "room") return this.onRace(message);
    this.room = message;
    this.#tell();
  }

  #end(problem?: RoomProblem): void {
    this.#link?.close();
    this.#link = undefined;
    this.room = undefined;
    this.problem = problem;
    this.onRace({ type: "race-off" });
    this.#tell();
  }

  #tell(): void {
    for (const listener of this.#listeners) listener();
  }
}
