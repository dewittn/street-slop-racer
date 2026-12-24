import text from "../../../config/text/map.json";
import type { AreaGroup } from "../../course/area-book";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance, type Units } from "../../settings/units";
import { el, fill } from "../dom";
import { countOf } from "./format";
import { ManagedRow } from "./managed-row";

export type SavedAreaHandlers = {
  onOpenArea: (group: AreaGroup) => void;
  onRenameArea: (group: AreaGroup, name: string) => void;
  onRemoveArea: (group: AreaGroup) => void;
};
export type ListedArea = AreaGroup & { unsaved: number };

export class SavedAreas {
  readonly element = el("section", { class: "saved" });
  readonly #handlers: SavedAreaHandlers;
  readonly #settings: SettingsStore;
  readonly #heading = el("h2", { class: "field-label", text: text.saved.heading });
  readonly #rows = new Map<AreaGroup, HTMLElement>();

  constructor(handlers: SavedAreaHandlers, settings: SettingsStore) {
    this.#handlers = handlers;
    this.#settings = settings;
  }

  show(areas: readonly ListedArea[]): void {
    this.#rows.clear();
    for (const area of areas) this.#rows.set(area, this.#area(area));
    const list = el("ul", { class: "saved__list" }, [...this.#rows.values()]);
    const content = areas.length === 0 ? el("p", { class: "hint", text: text.saved.empty }) : list;
    this.element.replaceChildren(this.#heading, content);
  }

  showProblem(message: string): void {
    this.#rows.clear();
    this.element.replaceChildren(this.#heading, el("p", { class: "problem", text: message, attributes: { role: "alert" } }));
  }

  mark(isFramed: (area: AreaGroup) => boolean): void {
    for (const [area, row] of this.#rows) row.classList.toggle("is-framed", isFramed(area));
  }

  #area(area: ListedArea): HTMLElement {
    const { onOpenArea, onRenameArea, onRemoveArea } = this.#handlers;
    const name = area.name ?? text.areas.unnamed;
    const removal = { label: text.areas.remove, confirm: text.areas.confirmRemove, onRemove: () => onRemoveArea(area) };
    const open = el("button", {
      class: "saved-area__open",
      attributes: { type: "button", title: fill(text.areas.open, { name }) },
      on: { click: () => onOpenArea(area) },
    }, [
      el("span", { class: "saved-area__name", text: name }),
      el("span", { class: "saved-area__detail", text: describeArea(area, this.#settings.units) }),
    ]);
    const row = new ManagedRow({
      name,
      class: "saved-area__row",
      manageLabel: text.areas.manage,
      content: [open],
      onRename: (typed) => onRenameArea(area, typed),
      ...(area.courses.length === 0 ? { removal } : {}),
    });
    return el("li", { class: "saved-area" }, [row.element]);
  }
}

function describeArea({ area, courses, unsaved }: ListedArea, units: Units): string {
  const parts = [
    fill(text.areas.square, { size: formatDistance(area.size, units) }),
    ...(courses.length > 0 ? [countOf(courses.length, text.areas.courses)] : []),
    ...(unsaved > 0 ? [fill(text.areas.unsaved, { count: unsaved })] : []),
    ...(courses.length + unsaved === 0 ? [text.areas.noCourses] : []),
  ];
  return parts.join(", ");
}
