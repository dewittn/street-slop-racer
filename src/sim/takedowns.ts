import duels from "../../config/duels.json";
import type { Racer, TakedownEvent } from "./types";

export type Fighter = Pick<Racer, "id" | "name" | "isPlayer" | "sinceRespawn">;
type Combatant = Fighter & Pick<Racer, "vehicle" | "finishTime">;
type Knock = { by: Fighter; isHard: boolean; age: number };

const { takedown: tuning } = duels;

export class TakedownWatch {
  readonly #knocks = new Map<number, Knock>();
  #sinceTakedown = Infinity;

  get isPlayerSafe(): boolean {
    return this.#sinceTakedown < tuning.safeSeconds;
  }

  tick(dt: number): void {
    this.#sinceTakedown += dt;
    for (const [id, knock] of this.#knocks) {
      knock.age += dt;
      if (knock.age > tuning.creditSeconds) this.#knocks.delete(id);
    }
  }

  touch(rammer: Fighter, rammed: Fighter, impactSpeed: number): void {
    if (impactSpeed < tuning.touchSpeed || rammer.isPlayer === rammed.isPlayer) return;
    this.#knock(rammed, rammer, impactSpeed);
    if (rammed.isPlayer) this.#knock(rammer, rammed, impactSpeed);
  }

  canTakeDown(rammer: Combatant, rammed: Combatant): boolean {
    if (!rammer.vehicle.isBoosting || rammer.isPlayer === rammed.isPlayer) return false;
    if (rammed.isPlayer && this.isPlayerSafe) return false;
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
    if (by.isPlayer) this.#sinceTakedown = 0;
    return { type: "takedown", byId: by.id, by: by.name, victimId: victim.id, victim: victim.name, isByPlayer: by.isPlayer, isOfPlayer: victim.isPlayer };
  }

  #knock(rammed: Fighter, by: Fighter, impactSpeed: number): void {
    const last = this.#knocks.get(rammed.id);
    const wasHard = last !== undefined && last.isHard && last.age < tuning.knockedFor;
    this.#knocks.set(rammed.id, { by, isHard: wasHard || impactSpeed >= tuning.knockSpeed, age: 0 });
  }
}
