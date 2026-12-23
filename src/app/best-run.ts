import type { Route } from "../course/types";
import { GapWatch } from "../ghost/gap-watch";
import { GhostRecorder } from "../ghost/ghost-recorder";
import type { Ghost, GhostPose, GhostRun } from "../ghost/ghost-run";
import type { RaceEvent, RaceView } from "../sim/types";

export class BestRun {
  readonly carId?: string;
  pose?: GhostPose;
  gap?: number;
  readonly #ghost?: GhostRun;
  readonly #watch?: GapWatch;
  readonly #recorder?: GhostRecorder;

  constructor(ghost: GhostRun | undefined, route: Route) {
    this.#ghost = ghost;
    this.carId = ghost?.carId;
    if (!route.isFree) this.#recorder = new GhostRecorder();
    if (ghost) this.#watch = new GapWatch(ghost, route);
  }

  update(race: RaceView, events: readonly RaceEvent[], isShown: boolean): void {
    this.#recorder?.watch(race, events);
    this.gap = this.#watch?.update(race, events);
    const isRunning = this.#ghost !== undefined && race.time <= this.#ghost.seconds;
    this.pose = isRunning && isShown ? this.#ghost?.poseAt(race.time) : undefined;
  }

  record(race: RaceView): Ghost | undefined {
    return this.#recorder?.finish(race.player);
  }
}
