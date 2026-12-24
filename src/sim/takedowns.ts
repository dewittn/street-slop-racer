import duels from "../../config/duels.json";
import type { Racer, TakedownEvent } from "./types";

export type Fighter = Pick<Racer, "id" | "name" | "isPlayer" | "sinceRespawn">;
type Combatant = Fighter & Pick<Racer, "vehicle" | "finishTime">;
type Knock = { by: Fighter; isHard: boolean; age: number };

const { takedown: tuning } = duels;

export class TakedownWatch {
  readonly #knocks = new Map<number, Knock>();
  readonly #safeFor = new Map<number, number>();

  isSafe({ id }: Pick<Racer, "id">): boolean {
    return (this.#safeFor.get(id) ?? 0) > 0;
  }

  tick(dt: number): void {
    for (const [id, seconds] of this.#safeFor) this.#safeFor.set(id, seconds - dt);
    for (const [id, knock] of this.#knocks) {
      knock.age += dt;
      if (knock.age > tuning.creditSeconds) this.#knocks.delete(id);
    }
  }

  touch(rammer: Fighter, rammed: Fighter, impactSpeed: number): void {
    if (impactSpeed < tuning.touchSpeed || areBothRivals(rammer, rammed)) return;
    this.#knock(rammed, rammer, impactSpeed);
    if (rammed.isPlayer) this.#knock(rammer, rammed, impactSpeed);
  }

  canTakeDown(rammer: Combatant, rammed: Combatant): boolean {
    if (!rammer.vehicle.isBoosting || areBothRivals(rammer, rammed)) return false;
    if (this.isSafe(rammed)) return false;
    return rammed.finishTime === undefined && rammed.sinceRespawn >= tuning.freshSeconds;
  }

  isKnocked({ id, isPlayer, sinceRespawn }: Fighter): boolean {
    const knock = this.#knocks.get(id);
    if (!knock || isPlayer || sinceRespawn < tuning.freshSeconds) return false;
    return knock.isHard && knock.age < tuning.knockedFor;
  }

  claim(victim: Fighter): TakedownEvent | undefined {
    const knock = this.#knocks.get(victim.id);
    if (!knock) return undefined;
    this.#knocks.delete(victim.id);
    const { by } = knock;
    if (by.isPlayer) this.#safeFor.set(by.id, tuning.safeSeconds);
    return { type: "takedown", byId: by.id, by: by.name, victimId: victim.id, victim: victim.name, isByPlayer: by.isPlayer, isOfPlayer: victim.isPlayer };
  }

  #knock(rammed: Fighter, by: Fighter, impactSpeed: number): void {
    const last = this.#knocks.get(rammed.id);
    const wasHard = last !== undefined && last.isHard && last.age < tuning.knockedFor;
    this.#knocks.set(rammed.id, { by, isHard: wasHard || impactSpeed >= tuning.knockSpeed, age: 0 });
  }
}

function areBothRivals(first: Fighter, second: Fighter): boolean {
  return !first.isPlayer && !second.isPlayer;
}
