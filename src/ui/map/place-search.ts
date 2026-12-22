import text from "../../../config/text/map.json";
import type { Place } from "../../world/api";
import { el, fill } from "../dom";

type PlaceSearchHandlers = { onSearch: (query: string) => Promise<Place[]>; onPlace: (place: Place) => void };

export class PlaceSearch {
  readonly element: HTMLElement;
  readonly #handlers: PlaceSearchHandlers;
  readonly #input = el("input", {
    class: "text-field",
    attributes: { type: "search", id: "place-search", placeholder: text.find.searchPlaceholder, autocomplete: "off", required: "" },
  });
  readonly #results = el("ul", { class: "places" });
  readonly #status = el("p", { class: "hint", attributes: { role: "status" } });
  #latest = 0;

  constructor(handlers: PlaceSearchHandlers) {
    this.#handlers = handlers;
    const form = el("form", { class: "place-search" }, [
      el("label", { class: "field-label", text: text.find.searchLabel, attributes: { for: "place-search" } }),
      el("div", { class: "place-search__row" }, [
        this.#input,
        el("button", { class: "button", text: text.find.searchButton, attributes: { type: "submit" } }),
      ]),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.#search(this.#input.value.trim());
    });
    this.element = el("section", {}, [form, this.#status, this.#results]);
    this.#report("");
  }

  async #search(query: string): Promise<void> {
    if (!query) return;
    const turn = ++this.#latest;
    this.#results.replaceChildren();
    this.#report(text.find.searching);
    try {
      const places = await this.#handlers.onSearch(query);
      if (turn !== this.#latest) return;
      this.#report(places.length > 0 ? "" : fill(text.find.noResults, { query }));
      this.#results.replaceChildren(...places.map((place) => this.#result(place)));
    } catch (error) {
      if (turn !== this.#latest) return;
      this.#report(fill(text.find.searchFailed, { reason: error instanceof Error ? error.message : String(error) }));
    }
  }

  #report(message: string): void {
    this.#status.textContent = message;
    this.#status.hidden = message === "";
  }

  #result(place: Place): HTMLElement {
    const [name, ...region] = place.name.split(", ");
    const pick = () => {
      this.#handlers.onPlace(place);
      this.#results.replaceChildren();
      this.#input.value = name;
    };
    return el("li", {}, [
      el("button", { class: "place", attributes: { type: "button" }, on: { click: pick } }, [
        el("span", { class: "place__name", text: name }),
        el("span", { class: "place__region", text: region.join(", ") }),
      ]),
    ]);
  }
}
