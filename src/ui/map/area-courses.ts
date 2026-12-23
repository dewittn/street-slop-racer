import text from "../../../config/text/map.json";
import type { SavedCourse } from "../../course/course-store";
import { formatDistance, type Units } from "../../settings/units";
import { el, fill } from "../dom";
import type { CourseSession } from "./course-session";

export type AreaCoursesHandlers = {
  onPickCourse: (course: SavedCourse) => void;
  onPickUnsaved: (session: CourseSession) => void;
  onNewCourse: () => void;
};
export type AreaCoursesView = {
  areaName?: string;
  current: CourseSession;
  saved: readonly SavedCourse[];
  unsaved: readonly CourseSession[];
  units: Units;
};
export type CourseRow = { name: string; note: string; isCurrent: boolean; isUnsaved: boolean; pick: () => void };

export function courseRows({ current, saved, unsaved, units }: AreaCoursesView, handlers: AreaCoursesHandlers): CourseRow[] {
  const savedIds = new Set(saved.map(({ id }) => id));
  const isListed = ({ savedId }: CourseSession) => savedId !== undefined && savedIds.has(savedId);
  const loose = unsaved.filter((session) => !isListed(session));
  const drafts = isListed(current) || loose.includes(current) ? loose : [current, ...loose];
  return [
    ...drafts.map((session) => ({
      name: nameOf(session),
      note: session.hasUnsavedWork ? text.build.notSaved : "",
      isCurrent: session === current,
      isUnsaved: session.hasUnsavedWork,
      pick: () => handlers.onPickUnsaved(session),
    })),
    ...saved.map((course) => {
      const isUnsaved = unsaved.some(({ savedId }) => savedId === course.id);
      const length = course.isFree ? "" : formatDistance(course.raceLength, units);
      return {
        name: course.name,
        note: isUnsaved ? text.build.notSaved : length,
        isCurrent: current.savedId === course.id,
        isUnsaved,
        pick: () => handlers.onPickCourse(course),
      };
    }),
  ];
}

export class AreaCourses {
  readonly element: HTMLElement;
  readonly #handlers: AreaCoursesHandlers;
  readonly #heading = el("h2", { class: "field-label" });
  readonly #list = el("ul", { class: "area-courses__list" });
  readonly #add: HTMLButtonElement;
  #shown = "";
  #rows: CourseRow[] = [];

  constructor(handlers: AreaCoursesHandlers) {
    this.#handlers = handlers;
    this.#add = el("button", {
      class: "button button--small button--quiet area-courses__add",
      text: text.build.addCourse,
      attributes: { type: "button" },
      on: { click: handlers.onNewCourse },
    });
    this.element = el("section", { class: "area-courses" }, [
      el("div", { class: "area-courses__header" }, [this.#heading, this.#add]),
      this.#list,
    ]);
  }

  update(view: AreaCoursesView): void {
    this.#heading.textContent = view.areaName ? fill(text.build.coursesIn, { area: view.areaName }) : text.build.coursesHere;
    this.#add.hidden = !view.current.savedId && !view.current.hasUnsavedWork;
    this.#rows = courseRows(view, this.#handlers);
    const shown = JSON.stringify(this.#rows);
    if (shown === this.#shown) return;
    this.#shown = shown;
    this.#draw();
  }

  #draw(): void {
    const hadFocus = this.#list.contains(document.activeElement);
    this.#list.replaceChildren(...this.#rows.map((row, i) => el("li", {}, [this.#button(row, i)])));
    const current = this.#list.querySelector<HTMLElement>("[aria-current]");
    current?.scrollIntoView({ block: "nearest" });
    if (hadFocus) current?.focus();
  }

  #button({ name, note, isCurrent, isUnsaved }: CourseRow, i: number): HTMLElement {
    const attributes = { type: "button", title: name, ...(isCurrent ? { "aria-current": "true" } : {}) };
    return el("button", { class: "area-course", attributes, on: { click: () => this.#rows[i].pick() } }, [
      el("span", { class: "area-course__name", text: name }),
      el("span", { class: isUnsaved ? "area-course__note is-unsaved" : "area-course__note", text: note }),
    ]);
  }
}

function nameOf(session: CourseSession): string {
  return session.editor.isEmpty && session.editor.shape !== "free" && !session.typedName ? text.build.newCourse : session.name;
}
