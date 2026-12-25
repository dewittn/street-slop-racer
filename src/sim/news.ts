import type { RaceEvent } from "./types";

type Item = { event: RaceEvent; about?: number };

const PRIVATE: ReadonlySet<RaceEvent["type"]> = new Set(["near-miss", "ram", "style-move", "chain-end", "drift-end", "gate", "course-alert", "lap"]);

export class News {
  #items: Item[] = [];
  #heard = 0;

  tell(event: RaceEvent, about?: number): void {
    this.#items.push({ event, about });
  }

  readFor(racerId: number): RaceEvent[] {
    return storiesFor(racerId, this.#items);
  }

  latestFor(racerId: number): RaceEvent[] {
    return storiesFor(racerId, this.#items.slice(this.#heard));
  }

  markHeard(): void {
    this.#heard = this.#items.length;
  }

  clear(): void {
    this.#items = [];
    this.#heard = 0;
  }
}

export function propLostIn(event: RaceEvent): number | undefined {
  return event.type === "prop" || event.type === "unpark" ? event.propId : undefined;
}

function storiesFor(racerId: number, items: readonly Item[]): RaceEvent[] {
  return items.filter(({ event, about }) => about === racerId || !PRIVATE.has(event.type)).map(({ event }) => seenBy(racerId, event));
}

function seenBy(racerId: number, event: RaceEvent): RaceEvent {
  if (event.type === "takedown") return { ...event, isByPlayer: event.byId === racerId, isOfPlayer: event.victimId === racerId };
  return "isPlayer" in event ? { ...event, isPlayer: event.racerId === racerId } : event;
}
