import services from "../../../config/services.json";
import text from "../../../config/text/map.json";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance } from "../../settings/units";
import type { Place } from "../../world/api";
import { el } from "../dom";
import type { Step } from "./guide-panel";
import settings from "../../../config/map.json";
import { PlaceSearch } from "./place-search";
import { SavedCourses, type SavedCourseHandlers } from "./saved-courses";

export type FindHandlers = SavedCourseHandlers & {
  onSearch: (query: string) => Promise<Place[]>;
  onPlace: (place: Place) => void;
  onSize: (size: number) => void;
  onUseArea: () => void;
};

export class FindStep implements Step {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly courses: SavedCourses;
  readonly #size: HTMLInputElement;
  readonly #settings: SettingsStore;
  readonly #sizeValue = el("output", { class: "size-field__value", attributes: { for: "area-size" } });
  readonly #replaceHint = el("p", { class: "hint", text: text.find.replaceHint, attributes: { hidden: "" } });

  constructor(handlers: FindHandlers, preferences: SettingsStore) {
    this.#settings = preferences;
    preferences.onChange(() => this.#showSize());
    const { minSizeM, maxSizeM } = services.area;
    this.courses = new SavedCourses(handlers, preferences);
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
    this.body = el("div", { class: "step" }, [new PlaceSearch(handlers).element, sizeField, this.courses.element]);
    this.footer = el("div", { class: "actions" }, [
      this.#replaceHint,
      el("button", {
        class: "button button--primary",
        text: text.find.useArea,
        attributes: { type: "button" },
        on: { click: handlers.onUseArea },
      }),
    ]);
  }

  set size(size: number) {
    this.#size.value = String(size);
    this.#showSize();
  }

  set willReplaceCourse(willReplace: boolean) {
    this.#replaceHint.hidden = !willReplace;
  }

  #showSize(): void {
    this.#sizeValue.textContent = formatDistance(this.#size.valueAsNumber, this.#settings.units);
    const { min, max, valueAsNumber } = this.#size;
    const share = (valueAsNumber - Number(min)) / (Number(max) - Number(min));
    this.#size.style.setProperty("--slider-share", String(share));
  }
}
