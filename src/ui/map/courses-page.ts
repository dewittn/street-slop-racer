import text from "../../../config/text/map.json";
import { timeKey, timesFor, type CourseLayout, type RaceStyle, type SavedCourse } from "../../course/course-store";
import { rulesOf } from "../../course/race-rules";
import { formatDistance, type Units } from "../../settings/units";
import { el, fill } from "../dom";
import type { CourseSession } from "./course-session";
import { countOf, formatTime } from "./format";
import type { SignMessage } from "./guide-panel";
import { ManagedRow } from "./managed-row";
import { doneButton, type Page } from "./page";

export type CoursesHandlers = {
  onPickCourse: (course: SavedCourse) => void;
  onPickUnsaved: (session: CourseSession) => void;
  onNewCourse: () => void;
  onRenameCourse: (course: SavedCourse, name: string) => void;
  onRenameUnsaved: (session: CourseSession, name: string) => void;
  onDeleteCourse: (course: SavedCourse) => void;
};
export type CoursesView = {
  areaName?: string;
  current: CourseSession;
  saved: readonly SavedCourse[];
  unsaved: readonly CourseSession[];
  style: RaceStyle;
  units: Units;
  canManage: boolean;
};
export type CourseRow = {
  name: string;
  detail: string;
  note: string;
  isCurrent: boolean;
  isUnsaved: boolean;
  pick: () => void;
  rename: (name: string) => void;
  remove?: () => void;
};
type Shape = Pick<CourseLayout, "isCircuit" | "isOpen" | "isFree" | "usesStops" | "laps" | "raceLength"> & { stops: readonly unknown[] };

export function courseRows({ current, saved, unsaved, style, units }: CoursesView, handlers: CoursesHandlers): CourseRow[] {
  const savedIds = new Set(saved.map(({ id }) => id));
  const isListed = ({ savedId }: CourseSession) => savedId !== undefined && savedIds.has(savedId);
  const loose = unsaved.filter((session) => !isListed(session));
  const drafts = isListed(current) || loose.includes(current) ? loose : [current, ...loose];
  return [
    ...drafts.map((session) => ({
      name: nameOf(session),
      detail: describeSession(session, units),
      note: session.hasUnsavedWork ? text.build.notSaved : "",
      isCurrent: session === current,
      isUnsaved: session.hasUnsavedWork,
      pick: () => handlers.onPickUnsaved(session),
      rename: (name: string) => handlers.onRenameUnsaved(session, name),
    })),
    ...saved.map((course) => {
      const isUnsaved = unsaved.some(({ savedId }) => savedId === course.id);
      const seconds = timesFor(course, rulesOf(course))[timeKey(style)];
      const best = seconds === undefined ? "" : formatTime(seconds);
      return {
        name: course.name,
        detail: describeCourse(course, units),
        note: isUnsaved ? text.build.notSaved : best,
        isCurrent: current.savedId === course.id,
        isUnsaved,
        pick: () => handlers.onPickCourse(course),
        rename: (name: string) => handlers.onRenameCourse(course, name),
        remove: () => handlers.onDeleteCourse(course),
      };
    }),
  ];
}

export class CoursesPage implements Page {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #handlers: CoursesHandlers;
  readonly #heading = el("h2", { class: "field-label" });
  readonly #list = el("ul", { class: "area-courses__list" });
  readonly #add: HTMLButtonElement;
  #shown = "";
  #rows: CourseRow[] = [];
  #current = "";

  constructor(handlers: CoursesHandlers, onDone: () => void) {
    this.#handlers = handlers;
    this.#add = el("button", {
      class: "button button--small button--quiet area-courses__add",
      text: text.build.addCourse,
      attributes: { type: "button" },
      on: { click: handlers.onNewCourse },
    });
    this.body = el("section", { class: "area-courses" }, [
      el("div", { class: "area-courses__header" }, [this.#heading, this.#add]),
      this.#list,
    ]);
    this.footer = doneButton(onDone);
  }

  get sign(): SignMessage {
    return { title: text.pages.courses, detail: this.#current };
  }

  show(view: CoursesView): void {
    this.#heading.textContent = view.areaName ? fill(text.build.coursesIn, { area: view.areaName }) : text.build.coursesHere;
    this.#add.hidden = isBlank(view.current);
    this.#current = nameOf(view.current);
    this.#rows = courseRows(view, this.#handlers);
    const shown = JSON.stringify([view.canManage, this.#rows]);
    if (shown === this.#shown) return;
    this.#shown = shown;
    this.#draw(view.canManage);
  }

  #draw(canManage: boolean): void {
    const hadFocus = this.#list.contains(document.activeElement);
    this.#list.replaceChildren(...this.#rows.map((row, i) => el("li", {}, [canManage ? this.#managed(row, i) : this.#button(row, i)])));
    if (hadFocus) this.#list.querySelector<HTMLElement>("[aria-current]")?.focus();
  }

  #managed(row: CourseRow, i: number): HTMLElement {
    const removal = { label: text.saved.delete, confirm: text.saved.confirmDelete, onRemove: () => this.#rows[i].remove?.() };
    return new ManagedRow({
      name: row.name,
      class: "course-row",
      manageLabel: row.remove ? text.saved.manage : text.saved.manageUnsaved,
      content: [this.#button(row, i)],
      onRename: (name) => this.#rows[i].rename(name),
      ...(row.remove ? { removal } : {}),
    }).element;
  }

  #button({ name, detail, note, isCurrent, isUnsaved }: CourseRow, i: number): HTMLElement {
    const attributes = { type: "button", title: name, ...(isCurrent ? { "aria-current": "true" } : {}) };
    return el("button", { class: "area-course", attributes, on: { click: () => this.#rows[i].pick() } }, [
      el("span", { class: "area-course__name", text: name }),
      el("span", { class: isUnsaved ? "area-course__note is-unsaved" : "area-course__note", text: note }),
      ...(detail && detail !== name ? [el("span", { class: "area-course__detail", text: detail })] : []),
    ]);
  }
}

export function isBlank({ editor, typedName }: CourseSession): boolean {
  return editor.isEmpty && editor.shape !== "free" && typedName === "";
}

function nameOf(session: CourseSession): string {
  return isBlank(session) ? text.build.newCourse : session.name;
}

function describeSession({ editor }: CourseSession, units: Units): string {
  const { draft, plan } = editor;
  return plan.route ? describeCourse({ ...draft, raceLength: plan.route.raceLength }, units) : "";
}

function describeCourse(course: Shape, units: Units): string {
  const { types } = text.saved;
  if (course.isFree) return types.free;
  const parts = { length: formatDistance(course.raceLength, units), laps: countOf(course.laps, text.route.laps) };
  return fill(course.isCircuit ? types.circuit : types[rulesOf(course)], parts);
}
