import text from "../../config/text/online.json";
import type { SavedCourse } from "../course/course-store";
import type { RaceMessage, RoomClient } from "../online/room-client";
import type { RaceOrder, Tick, ToServer } from "../online/protocol";
import { RemoteRace } from "../online/remote-race";
import type { CrashRules } from "../sim/contacts";
import { fill } from "../ui/dom";
import type { WorldApi } from "../world/api";
import type { LoadedCity } from "./city-loader";
import type { Venue } from "./cockpit";
import { OnlineSession } from "./online-session";
import { orderFor, type ShowRunner } from "./show-runner";

type OnlinePlayOptions = Omit<Venue, "loaded"> & { room: RoomClient; runner: ShowRunner; api: WorldApi; onProblem: (message: string) => void };
type Run = { order: RaceOrder; onFirstTick: () => void; latest?: Tick; race?: RemoteRace };

export class OnlinePlay {
  readonly #options: OnlinePlayOptions;
  #run?: Run;
  #call?: ToServer;

  constructor(options: OnlinePlayOptions) {
    this.#options = options;
    options.room.onRace = (message) => this.#hear(message);
  }

  start(course: SavedCourse, rules: CrashRules): void {
    this.#call = { type: "race", course, rules };
    this.#options.room.send(this.#call);
  }

  leaveRace(): boolean {
    if (!this.#run) return false;
    const { room } = this.#options;
    room.send({ type: "race-off" });
    if (!room.isHost) room.introduce(false);
    this.#endRun();
    return true;
  }

  #hear(message: RaceMessage): void {
    if (message.type === "prepare") return void this.#prepare(message.order);
    if (message.type === "tick") return this.#follow(message);
    this.#endRun();
    if (message.problem) this.#options.onProblem(fill(text.problems.raceFailed, { reason: message.problem }));
  }

  #endRun(): void {
    if (!this.#run) return;
    this.#run = undefined;
    this.#options.runner.leave();
  }

  async #prepare(order: RaceOrder): Promise<void> {
    const { runner, api } = this.#options;
    const { promise: everyoneIn, resolve: onFirstTick } = Promise.withResolvers<void>();
    const run: Run = { order, onFirstTick };
    this.#run = run;
    await runner.present({
      title: order.name,
      failure: text.problems.raceFailed,
      order: () => orderFor(api, order.area, order.stage),
      everyoneIn,
      stage: (loaded) => this.#stage(run, loaded),
    });
  }

  #follow(tick: Tick): void {
    const run = this.#run;
    if (!run || tick.race !== run.order.race) return;
    if (run.race) return run.race.receive(tick);
    run.latest = tick;
    run.onFirstTick();
  }

  #stage(run: Run, loaded: LoadedCity): OnlineSession {
    const { room } = this.#options;
    const { order, latest } = run;
    if (!latest) throw new Error(text.problems.noNews);
    const session = new OnlineSession({
      ...this.#options,
      loaded,
      order,
      first: latest,
      send: (message) => room.send(message),
      onReady: () => room.send({ type: "ready", race: order.race }),
      onAgain: room.isHost ? () => this.#call && room.send(this.#call) : undefined,
      onQuit: () => void this.leaveRace(),
    });
    run.race = session.race;
    return session;
  }
}
