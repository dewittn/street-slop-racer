import services from "../../../config/services.json";
import text from "../../../config/text/map.json";
import type { AreaGroup } from "../../course/area-book";
import { isSameSquare } from "../../course/same-area";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance } from "../../settings/units";
import type { Place } from "../../world/api";
import { el, fill } from "../dom";
import type { Step } from "./guide-panel";
import settings from "../../../config/map.json";
import { PlaceSearch } from "./place-search";
import { SavedAreas, type SavedAreaHandlers } from "./saved-areas";

export type FindHandlers = SavedAreaHandlers & {
  onSearch: (query: string) => Promise<Place[]>;
  onPlace: (place: Place) => void;
  onSize: (size: number) => void;
  onUseArea: () => void;
};

export class FindStep implements Step {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly areas: SavedAreas;
  readonly #size: HTMLInputElement;
  readonly #settings: SettingsStore;
  readonly #sizeValue = el("output", { class: "size-field__value", attributes: { for: "area-size" } });
  readonly #useArea: HTMLButtonElement;

  constructor(handlers: FindHandlers, preferences: SettingsStore) {
    this.#settings = preferences;
    preferences.onChange(() => this.#showSize());
    const { minSizeM, maxSizeM } = services.area;
    this.areas = new SavedAreas(handlers, preferences);
    this.#size = el("input", {
      class: "slider",
      attributes: { type: "range", id: "area-size", min: String(minSizeM), max: String(maxSizeM), step: String(settings.sizeStepM) },
    });
    this.#size.addEventListener("input", () => {
      this.#showSize();
      handlers.onSize(this.#size.valueAsNumber);
    });
    const sizeField = el("section", { class: "size-field" }, [
      el("div", { class: "size-field__row" }, [
        el("label", { class: "field-label", text: text.find.sizeLabel, attributes: { for: "area-size" } }),
        this.#sizeValue,
      ]),
      this.#size,
      el("p", { class: "hint", text: text.find.sizeHint }),
    ]);
    this.body = el("div", { class: "step" }, [new PlaceSearch(handlers).element, sizeField, this.areas.element]);
    this.#useArea = el("button", {
      class: "button button--primary button--one-line",
      text: text.find.useArea,
      attributes: { type: "button" },
      on: { click: handlers.onUseArea },
    });
    this.footer = el("div", { class: "actions" }, [el("p", { class: "hint", text: text.find.manyCourses }), this.#useArea]);
  }

  set size(size: number) {
    this.#size.value = String(size);
    this.#showSize();
  }

  set framed(known: AreaGroup | undefined) {
    this.#useArea.textContent = known ? fill(text.find.returnTo, { name: known.name ?? text.areas.unnamed }) : text.find.useArea;
    this.areas.mark(({ area }) => known !== undefined && isSameSquare(area, known.area));
  }

  #showSize(): void {
    this.#sizeValue.textContent = formatDistance(this.#size.valueAsNumber, this.#settings.units);
    const { min, max, valueAsNumber } = this.#size;
    const share = (valueAsNumber - Number(min)) / (Number(max) - Number(min));
    this.#size.style.setProperty("--slider-share", String(share));
  }
}
