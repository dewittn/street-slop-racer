import duels from "../../../config/duels.json";
import text from "../../../config/text/race.json";
import type { Racer, RaceEvent, RaceView } from "../../sim/types";
import { fill } from "../dom";
import { field } from "./fields";

export type Side = "left" | "right";

const { warnSeconds, leanSeconds } = duels.lean;

export function sideOf(player: Racer, rival: Racer): Side {
  const { x, z, heading } = player.vehicle;
  const across = (rival.vehicle.x - x) * Math.cos(heading) + (rival.vehicle.z - z) * Math.sin(heading);
  return across < 0 ? "left" : "right";
}

export class LeanWarning {
  #rivalId: number | undefined;
  #left = 0;

  update({ player, racers }: Pick<RaceView, "player" | "racers">, events: readonly RaceEvent[], dt: number): { name: string; side: Side } | undefined {
    this.#left -= dt;
    for (const event of events) if (event.type === "horn") this.#start(event.racerId);
    const rival = this.#left > 0 ? racers.find(({ id }) => id === this.#rivalId) : undefined;
    if (!rival || rival.isWrecked || player.isWrecked || player.finishTime !== undefined) return undefined;
    return { name: rival.name, side: sideOf(player, rival) };
  }

  #start(racerId: number): void {
    this.#rivalId = racerId;
    this.#left = warnSeconds + leanSeconds;
  }
}

export class LeanCue {
  readonly #warning = new LeanWarning();
  readonly #label = field("hud-lean");
  readonly element = this.#label.element;

  constructor() {
    this.#label.show(false);
  }

  update(view: RaceView, events: readonly RaceEvent[], dt: number): void {
    const warning = this.#warning.update(view, events, dt);
    this.#label.show(warning !== undefined);
    if (!warning) return;
    this.element.dataset.side = warning.side;
    this.#label.set(fill(text.lean[warning.side], { name: warning.name }));
  }
}
