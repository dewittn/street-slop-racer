import derby from "../../../config/text/derby.json";
import text from "../../../config/text/replay.json";
import rush from "../../../config/text/rush.json";
import type { ReplayStore } from "../../replay/replay-store";
import type { ReplayResult, SavedReplay } from "../../replay/saved-replay";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { ordinal } from "../hud/format";
import { countOf, formatTime } from "./format";
import { ManagedRow } from "./managed-row";
import { MapDialog } from "./map-dialog";
import { filmIcon } from "./sign-shapes";

const { saved } = text;

export class SavedReplays {
  readonly dialog: MapDialog;
  readonly #content = el("div", { class: "saved-replays" });
  readonly #store: ReplayStore;
  readonly #onWatch: (replay: SavedReplay) => void;

  constructor(store: ReplayStore, onWatch: (replay: SavedReplay) => void) {
    this.#store = store;
    this.#onWatch = onWatch;
    this.dialog = new MapDialog({
      id: "saved-replays",
      title: saved.title,
      icon: filmIcon(),
      content: this.#content,
      onOpen: () => void this.#change(() => undefined),
    });
  }

  async #change(change: () => unknown): Promise<void> {
    try {
      await change();
      this.#show(await this.#store.list());
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.#content.replaceChildren(el("p", { class: "problem", text: fill(saved.problem, { reason }), attributes: { role: "alert" } }));
    }
  }

  #show(replays: readonly SavedReplay[]): void {
    const list = el("ul", { class: "saved__list" }, replays.map((replay) => this.#row(replay)));
    this.#content.replaceChildren(replays.length === 0 ? el("p", { class: "hint", text: saved.empty }) : list);
  }

  #row(replay: SavedReplay): HTMLElement {
    const { id, name, result, setup } = replay;
    const watch = el("button", {
      class: "saved-area__open",
      attributes: { type: "button", title: fill(saved.watch, { name }) },
      on: {
        click: () => {
          this.dialog.close();
          this.#onWatch(replay);
        },
      },
    }, [
      el("span", { class: "saved-area__name", text: name }),
      el("span", { class: "saved-area__detail", text: `${resultLine(result)}, ${findCar(setup.carId).name}` }),
      el("span", { class: "saved-area__detail", text: placeLine(replay) }),
    ]);
    const row = new ManagedRow({
      name,
      class: "saved-area__row",
      manageLabel: saved.manage,
      content: [watch],
      onRename: (typed) => void this.#change(() => this.#store.rename(replay, typed)),
      removal: { label: saved.delete, confirm: saved.confirmDelete, onRemove: () => void this.#change(() => this.#store.remove(id)) },
    });
    return el("li", { class: "saved-area" }, [row.element]);
  }
}

export function resultLine(result: ReplayResult): string {
  if (result.game === "rush") {
    return fill(saved.rush, { points: result.points.toLocaleString(), corners: countOf(result.corners, rush.card.corners) });
  }
  if (result.game === "derby") return fill(saved.derby, { cars: countOf(result.cars, derby.card.cars) });
  const time = formatTime(result.seconds);
  return result.racers > 1 ? fill(saved.race, { time, place: ordinal(result.place), racers: result.racers }) : time;
}

function placeLine({ areaName, savedAt }: SavedReplay): string {
  const date = new Date(savedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return areaName ? `${areaName}, ${date}` : date;
}
