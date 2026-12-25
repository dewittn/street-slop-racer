import text from "../../config/text/online.json";
import type { RaceMessage, RoomClient } from "../online/room-client";
import type { GameCall, PlayerCard, RaceOrder, Tick } from "../online/protocol";
import { fill } from "../ui/dom";
import type { WorldApi } from "../world/api";
import type { LoadedCity } from "./city-loader";
import type { Venue } from "./cockpit";
import { OnlineSession } from "./online-session";
import { newSeed } from "./rush-request";
import { orderFor, type ShowRunner } from "./show-runner";

type OnlinePlayOptions = Omit<Venue, "loaded"> & { room: RoomClient; runner: ShowRunner; api: WorldApi; onProblem: (message: string) => void };
type Run = { order: RaceOrder; onFirstTick: () => void; latest?: Tick; session?: OnlineSession };

export class OnlinePlay {
  readonly #options: OnlinePlayOptions;
  #run?: Run;
  #call?: GameCall;
  #known = new Set<number>();

  constructor(options: OnlinePlayOptions) {
    this.#options = options;
    options.room.onRace = (message) => this.#hear(message);
    options.room.onChange(() => this.#watchForNewcomers());
  }

  start(call: GameCall): void {
    this.#call = call;
    this.#options.room.send(call);
  }

  leaveRace(): boolean {
    if (!this.#run) return false;
    const { room } = this.#options;
    room.send({ type: "race-off" });
    if (!room.isHost) room.introduce(false);
    this.#endRun();
    return true;
  }

  #startAgain(changes: { seed?: number } = {}): void {
    if (this.#call) this.start({ ...this.#call, ...changes });
  }

  #watchForNewcomers(): void {
    const session = this.#run?.session;
    if (!session || !this.#options.room.isHost) return;
    const ready = this.#readyOthers;
    for (const { id, name } of ready) if (!this.#known.has(id)) session.announceNewcomer(name);
    this.#known = new Set(ready.map(({ id }) => id));
  }

  get #readyOthers(): PlayerCard[] {
    return this.#options.room.others.filter(({ isReady }) => isReady);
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
    this.#known = new Set(this.#readyOthers.map(({ id }) => id));
    await runner.present({
      title: order.name,
      setup: order.setup,
      failure: text.problems.raceFailed,
      order: () => orderFor(api, order.area, order.stage),
      everyoneIn,
      stage: (loaded) => this.#stage(run, loaded),
    });
  }

  #follow(tick: Tick): void {
    const run = this.#run;
    if (!run || tick.race !== run.order.race) return;
    if (run.session) return run.session.race.receive(tick);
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
      again: room.isHost ? { onAgain: () => this.#startAgain({ seed: newSeed() }), onSameCorners: () => this.#startAgain() } : undefined,
      onQuit: () => void this.leaveRace(),
    });
    run.session = session;
    this.#watchForNewcomers();
    return session;
  }
}
