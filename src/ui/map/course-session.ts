import settings from "../../../config/map.json";
import race from "../../../config/race.json";
import text from "../../../config/text/map.json";
import type { CourseDetails, CourseStore, SavedCourse } from "../../course/course-store";
import { snapToRoad } from "../../course/planner";
import { rulesOf } from "../../course/race-rules";
import { isSameArea } from "../../course/same-area";
import { readHorn } from "../../course/horns";
import { readTimeOfDay } from "../../course/time-of-day";
import type { Anchor, RaceSetup, Route, RouteProblem } from "../../course/types";
import type { Area, Point } from "../../geo/projection";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance, type Units } from "../../settings/units";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { fill } from "../dom";
import { CourseEditor, emptyDraft } from "./course-editor";
import { countOf, unusedName } from "./format";
import type { SignMessage } from "./guide-panel";
import { hasSameLayout, restoreDraft, toCourseDetails } from "./saved-draft";
import { defaultCourseName, streetName } from "./street-names";

type SessionOptions = {
  area: Area;
  network: RoadNetwork;
  setup: RaceSetup;
  settings: SettingsStore;
  course?: SavedCourse;
  onChange: () => void;
};

const ALARMS: Partial<Record<RouteProblem, string>> = text.build.alarm;

export class CourseSession {
  readonly area: Area;
  readonly network: RoadNetwork;
  readonly editor: CourseEditor;
  readonly lostPoints: number;
  setup: RaceSetup;
  typedName = "";
  readonly #settings: SettingsStore;
  #saved?: SavedCourse;

  constructor({ area, network, setup, settings: preferences, course, onChange }: SessionOptions) {
    this.#settings = preferences;
    const { draft, lostPoints } = course ? restoreDraft(network, course) : { draft: emptyDraft(), lostPoints: 0 };
    this.area = area;
    this.network = network;
    this.lostPoints = lostPoints;
    this.setup = course?.setup ?? setup;
    this.#saved = course;
    this.editor = new CourseEditor(network, draft, onChange);
  }

  get name(): string {
    return this.typedName || this.defaultName;
  }

  get defaultName(): string {
    return this.#nameFrom(this.#unchangedCourse);
  }

  get isSaved(): boolean {
    const saved = this.#unchangedCourse;
    if (!saved || saved.name !== this.name || rulesOf(saved) !== this.editor.rules) return false;
    const { traffic, speed, rivals, carId, timeOfDay, horn } = saved.setup;
    if (speed !== this.setup.speed || readTimeOfDay(timeOfDay) !== readTimeOfDay(this.setup.timeOfDay)) return false;
    if (readHorn(horn) !== readHorn(this.setup.horn)) return false;
    return traffic === this.setup.traffic && rivals === this.setup.rivals && carId === this.setup.carId;
  }

  get savedId(): string | undefined {
    return this.#unchangedCourse?.id;
  }

  get hasUnsavedWork(): boolean {
    return this.#saved ? !this.isSaved : !this.editor.isEmpty || this.typedName !== "";
  }

  get problem(): string | undefined {
    const { problem } = this.editor.plan;
    return problem && fill(text.problems[problem], { min: formatDistance(race.minRouteM, this.#settings.units) });
  }

  get doublesBackOn(): string | undefined {
    const turn = this.editor.plan.route?.turns.find(({ angle }) => Math.abs(angle) > settings.doublesBackAngle);
    return turn && this.snap(turn, settings.maxSnapM)?.street;
  }

  get sign(): SignMessage {
    const { route, problem } = this.editor.plan;
    if (route?.isFree) {
      const street = streetName(this.network.edges[route.gates[0].edgeId]);
      return { title: this.name, detail: fill(text.route.free, { street }) };
    }
    if (route) return { title: this.name, detail: describeRoute(route, this.#settings.units) };
    const alarm = ALARMS[problem];
    return { title: alarm ?? text.build.title, detail: this.problem ?? "", isAlarm: alarm !== undefined };
  }

  snap(point: Point, maxDistance: number): { anchor: Anchor; edge: RoadEdge; street: string } | undefined {
    const anchor = snapToRoad(this.network, point, maxDistance);
    if (!anchor) return undefined;
    const edge = this.network.edges[anchor.edgeId];
    return { anchor, edge, street: streetName(edge) };
  }

  save(store: CourseStore): SavedCourse {
    const details = this.#details;
    if (!details) throw new Error("a course without a route cannot be saved");
    const known = this.#unchangedCourse ?? store.list().find((course) => hasSameLayout(course, details));
    const name = this.typedName || (known ? this.#nameFrom(known) : unusedName(details.name, this.#namesIn(store)));
    this.#saved = store.save({ ...details, name, id: known?.id });
    return this.#saved;
  }

  noteRenamed(course: SavedCourse): void {
    if (this.#saved?.id !== course.id) return;
    this.#saved = course;
    this.typedName = "";
  }

  noteRemoved(id: string): void {
    if (this.#saved?.id === id) this.#saved = undefined;
  }

  #nameFrom(saved: SavedCourse | undefined): string {
    const { draft } = this.editor;
    const wasTyped = saved && saved.name !== defaultCourseName(this.network, { ...draft, isOpen: saved.isOpen });
    return wasTyped ? saved.name : defaultCourseName(this.network, draft);
  }

  #namesIn(store: CourseStore): string[] {
    return store.list().filter(({ area }) => isSameArea(area, this.area)).map(({ name }) => name);
  }

  get #details(): CourseDetails | undefined {
    const { plan, draft } = this.editor;
    if (!plan.route) return undefined;
    const { area, network, setup } = this;
    const name = defaultCourseName(network, draft);
    return toCourseDetails({ name, area, network, draft, route: plan.route, setup });
  }

  get #unchangedCourse(): SavedCourse | undefined {
    const details = this.#details;
    return this.#saved && details && hasSameLayout(this.#saved, details) ? this.#saved : undefined;
  }
}

function describeRoute({ isCircuit, isOpen, laps, lapLength, turns }: Route, units: Units): string {
  const length = formatDistance(lapLength, units);
  if (isOpen) return fill(text.route.open, { length });
  return fill(isCircuit ? text.route.circuit : text.route.sprint, {
    laps: countOf(laps, text.route.laps),
    length,
    turns: countOf(turns.length, text.route.turns),
  });
}
