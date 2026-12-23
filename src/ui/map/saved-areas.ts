import text from "../../../config/text/map.json";
import type { AreaGroup } from "../../course/area-book";
import { RACE_STYLES, timeKey, timesFor, type SavedCourse } from "../../course/course-store";
import { rulesOf } from "../../course/race-rules";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance, type Units } from "../../settings/units";
import { el, fill } from "../dom";
import { countOf, formatTime } from "./format";
import { ManagedRow } from "./managed-row";

export type SavedAreaHandlers = {
  onOpenArea: (group: AreaGroup) => void;
  onRenameArea: (group: AreaGroup, name: string) => void;
  onRemoveArea: (group: AreaGroup) => void;
  onOpen: (course: SavedCourse) => void;
  onRename: (course: SavedCourse, name: string) => void;
  onDelete: (course: SavedCourse) => void;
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
    const head = new ManagedRow({
      name,
      class: "saved-area__head",
      manageLabel: text.areas.manage,
      content: [
        el("div", { class: "saved-area__title" }, [
          el("h3", { class: "saved-area__name", text: name }),
          el("p", { class: "saved-area__detail", text: describeArea(area, this.#settings.units) }),
        ]),
        el("button", {
          class: "button button--small",
          text: text.areas.open,
          attributes: { type: "button", "aria-label": fill(text.areas.openLabel, { name }) },
          on: { click: () => onOpenArea(area) },
        }),
      ],
      onRename: (typed) => onRenameArea(area, typed),
      ...(area.courses.length === 0 ? { removal } : {}),
    });
    const courses = el("ul", { class: "saved-area__courses" }, area.courses.map((course) => el("li", {}, [this.#course(course)])));
    return el("li", { class: "saved-area" }, area.courses.length > 0 ? [head.element, courses] : [head.element]);
  }

  #course(course: SavedCourse): HTMLElement {
    const { name } = course;
    const { onOpen, onRename, onDelete } = this.#handlers;
    const detail = describeCourse(course, this.#settings.units);
    const open = el("button", { class: "saved-course__open", attributes: { type: "button", title: fill(text.saved.open, { name }) } }, [
      el("span", { class: "saved-course__name", text: name }),
      ...(detail === name ? [] : [el("span", { class: "saved-course__detail", text: detail })]),
      ...describeTimes(course).map((line) => el("span", { class: "saved-course__time", text: line })),
    ]);
    open.addEventListener("click", () => onOpen(course));
    return new ManagedRow({
      name,
      class: "saved-course",
      manageLabel: text.saved.manage,
      content: [open],
      onRename: (typed) => onRename(course, typed),
      removal: { label: text.saved.delete, confirm: text.saved.confirmDelete, onRemove: () => onDelete(course) },
    }).element;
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

function describeCourse(course: SavedCourse, units: Units): string {
  const { types } = text.saved;
  const parts = { length: formatDistance(course.raceLength, units), laps: countOf(course.laps, text.route.laps) };
  if (course.isFree) return types.free;
  return fill(course.isCircuit ? types.circuit : types[rulesOf(course)], parts);
}

function describeTimes(course: SavedCourse): string[] {
  if (course.isFree) return [];
  const times = timesFor(course, rulesOf(course));
  const described = RACE_STYLES.flatMap(({ traffic, speed }) => {
    const seconds = times[timeKey({ traffic, speed })];
    if (seconds === undefined) return [];
    const template = speed === "street" ? text.saved.bestTime : text.saved.bestFastTime;
    const { label } = text.setup.speed[speed];
    return [fill(template, { time: formatTime(seconds), traffic: text.saved.traffic[traffic], speed: label })];
  });
  return described.length > 0 ? described : [text.saved.noTime];
}
