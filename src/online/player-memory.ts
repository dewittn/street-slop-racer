import settings from "../../config/online.json";
import text from "../../config/text/online.json";
import { readHorn, type HornId } from "../course/horns";
import { cars } from "../sim/cars";

export type Player = { name: string; address: string; carId: string; horn: HornId };

const KEY = "streetview-racer.player";

export class PlayerMemory {
  readonly #storage: Storage;
  #player: Player;

  constructor(storage: Storage) {
    this.#storage = storage;
    this.#player = readPlayer(storage.getItem(KEY));
  }

  get player(): Readonly<Player> {
    return this.#player;
  }

  get shownName(): string {
    return this.#player.name.trim().slice(0, settings.nameLength) || text.unnamed;
  }

  keep(changes: Partial<Player>): void {
    this.#player = { ...this.#player, ...changes };
    try {
      this.#storage.setItem(KEY, JSON.stringify(this.#player));
    } catch {
      return;
    }
  }
}

function readPlayer(saved: string | null): Player {
  const { name, address, carId, horn } = readSaved(saved);
  return {
    name: typeof name === "string" ? name : "",
    address: typeof address === "string" ? address : "",
    carId: cars.find(({ id }) => id === carId)?.id ?? cars[0].id,
    horn: readHorn(horn),
  };
}

function readSaved(saved: string | null): Partial<Record<keyof Player, unknown>> {
  try {
    return (JSON.parse(saved ?? "{}") as Partial<Player> | null) ?? {};
  } catch {
    return {};
  }
}
