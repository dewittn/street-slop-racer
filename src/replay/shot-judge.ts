import settings from "../../config/replay.json";
import type { PlayerPath } from "./player-path";
import type { Sight } from "./sight";
import { poseFor, type CameraPose, type Shot } from "./shots";

export type Verdict = { shot: Shot; blocked: number; crowded: number };

const { cutting, trackside, chase, lead, helicopter, closeup, sight: sightRules } = settings;
const HOPELESS = 0.4;
const HELICOPTER_FLOOR_M = 12;

export class ShotJudge {
  readonly #path: PlayerPath;
  readonly #sight: Sight;

  constructor(path: PlayerPath, sight: Sight) {
    this.#path = path;
    this.#sight = sight;
  }

  judge(shot: Shot, mustLastUntil: number): Verdict | undefined {
    const { sampleSeconds, blockedSeconds, runUpSeconds, runUpWeight } = cutting;
    const samples = Math.max(1, Math.ceil((shot.to - shot.from) / sampleSeconds));
    let blocked = 0;
    let total = 0;
    let crowded = 0;
    let streak = 0;
    for (let i = 0; i <= samples; i++) {
      const time = shot.from + ((shot.to - shot.from) * i) / samples;
      const pose = poseFor(shot, this.#path, time, (point) => this.#sight.groundAt(point));
      const isBlocked = !this.#isSeen(shot, pose, time);
      streak = isBlocked ? streak + 1 : 0;
      const since = time - streak * sampleSeconds;
      if (streak * sampleSeconds > blockedSeconds && since >= mustLastUntil) {
        const seen = Math.max(1, total - streak + 1);
        return { shot: { ...shot, to: since }, blocked: Math.max(0, blocked - streak + 1) / seen, crowded: crowded / seen };
      }
      const weight = shot.at !== undefined && time < shot.at - runUpSeconds ? runUpWeight : 1;
      total += weight;
      blocked += isBlocked ? weight : 0;
      crowded += Number(this.#isCrowded(shot, pose, time));
      if (blocked > samples * HOPELESS && shot.kind !== "chase") return undefined;
    }
    return { shot, blocked: blocked / total, crowded: crowded / total };
  }

  #isSeen({ kind }: Shot, { eye }: CameraPose, time: number): boolean {
    const car = this.#path.at(time);
    const target = { ...car, y: car.y + sightRules.carHeightM };
    if (kind === "closeup") return this.#sight.isOpen(eye, closeup.wallGapM);
    if (kind === "helicopter" && !this.#isHighEnough(eye)) return false;
    if (kind === "trackside" && Math.hypot(eye.x - car.x, eye.z - car.z) > trackside.farM) return false;
    return !this.#path.isHiddenByCar(eye, target, time) && this.#sight.isClear(eye, target);
  }

  #isHighEnough(eye: CameraPose["eye"]): boolean {
    return eye.y > this.#sight.groundAt(eye) + HELICOPTER_FLOOR_M && this.#sight.isOpen(eye, helicopter.wallGapM);
  }

  #isCrowded({ kind }: Shot, { eye }: CameraPose, time: number): boolean {
    if (kind === "helicopter") return false;
    const gaps = { trackside: trackside.carGapM, chase: chase.carGapM, lead: lead.carGapM, closeup: closeup.carGapM };
    if (this.#path.gapToOthers(eye, time) < gaps[kind]) return true;
    if (kind !== "trackside") return false;
    const car = this.#path.at(time);
    return Math.hypot(eye.x - car.x, eye.y - car.y - sightRules.groundGapM, eye.z - car.z) < trackside.carGapM;
  }
}
