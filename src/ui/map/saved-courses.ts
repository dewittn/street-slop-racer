import text from "../../../config/text/map.json";
import { RACE_STYLES, timeKey, timesFor, type SavedCourse } from "../../course/course-store";
import { rulesOf } from "../../course/race-rules";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance, type Units } from "../../settings/units";
import { el, fill } from "../dom";
import { formatTime } from "./format";

export type SavedCourseHandlers = {
  onOpen: (course: SavedCourse) => void;
  onRename: (course: SavedCourse, name: string) => void;
  onDelete: (course: SavedCourse) => void;
};

type RowMode = "idle" | "renaming" | "deleting";

export class SavedCourses {
  readonly element = el("section", { class: "saved" });
  readonly #handlers: SavedCourseHandlers;
  readonly #settings: SettingsStore;
  readonly #heading = el("h2", { class: "field-label", text: text.saved.heading });

  constructor(handlers: SavedCourseHandlers, settings: SettingsStore) {
    this.#handlers = handlers;
    this.#settings = settings;
  }

  show(courses: SavedCourse[]): void {
    const content =
      courses.length === 0
        ? el("p", { class: "hint", text: text.saved.empty })
        : el("ul", { class: "saved__list" }, courses.map((course) => this.#row(course)));
    this.element.replaceChildren(this.#heading, content);
  }

  showProblem(message: string): void {
    this.element.replaceChildren(this.#heading, el("p", { class: "problem", text: message, attributes: { role: "alert" } }));
  }

  #row(course: SavedCourse): HTMLElement {
    const row = el("li", { class: "saved-course" });
    const show = (mode: RowMode) => {
      row.replaceChildren(...this.#rowContent(course, mode, show));
      row.querySelector<HTMLElement>("[data-focus]")?.focus();
    };
    row.append(...this.#rowContent(course, "idle", show));
    return row;
  }

  #rowContent(course: SavedCourse, mode: RowMode, show: (mode: RowMode) => void): HTMLElement[] {
    if (mode === "renaming") return [this.#renameForm(course, () => show("idle"))];
    const description = [
      el("p", { class: "saved-course__name", text: course.name }),
      el("p", { class: "saved-course__detail", text: describeCourse(course, this.#settings.units) }),
      ...describeTimes(course).map((line) => el("p", { class: "saved-course__time", text: line })),
    ];
    if (mode === "deleting") {
      return [
        ...description,
        el("div", { class: "saved-course__actions" }, [
          action(text.saved.confirmDelete, () => this.#handlers.onDelete(course), "button--danger"),
          action(text.saved.keep, () => show("idle"), "button--quiet", true),
        ]),
      ];
    }
    return [
      ...description,
      el("div", { class: "saved-course__actions" }, [
        action(text.saved.load, () => this.#handlers.onOpen(course)),
        action(text.saved.rename, () => show("renaming"), "button--quiet"),
        action(text.saved.delete, () => show("deleting"), "button--quiet"),
      ]),
    ];
  }

  #renameForm(course: SavedCourse, close: () => void): HTMLElement {
    const label = fill(text.saved.nameLabel, { name: course.name });
    const input = el("input", {
      class: "text-field",
      attributes: { type: "text", value: course.name, "aria-label": label, required: "", maxlength: "60", "data-focus": "" },
    });
    const form = el("form", { class: "saved-course__rename" }, [
      input,
      el("div", { class: "saved-course__actions" }, [
        el("button", { class: "button button--small", text: text.saved.saveName, attributes: { type: "submit" } }),
        action(text.saved.cancel, close, "button--quiet"),
      ]),
    ]);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) this.#handlers.onRename(course, input.value.trim());
    });
    return form;
  }
}

function action(label: string, onClick: () => void, className = "", isFocused = false): HTMLElement {
  return el("button", {
    class: `button button--small ${className}`.trim(),
    text: label,
    attributes: { type: "button", ...(isFocused ? { "data-focus": "" } : {}) },
    on: { click: onClick },
  });
}

function describeCourse(course: SavedCourse, units: Units): string {
  const { raceLength, area } = course;
  const sizes = { length: formatDistance(raceLength, units), size: formatDistance(area.size, units) };
  return fill(text.saved.places[rulesOf(course)], sizes);
}

function describeTimes(course: SavedCourse): string[] {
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
