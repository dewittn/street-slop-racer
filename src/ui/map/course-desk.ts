import type { SavedCourse } from "../../course/course-store";
import type { RunPlaces } from "../../course/run-places";
import { isSameArea, isSameSquare } from "../../course/same-area";
import type { Area } from "../../geo/projection";
import type { SettingsStore } from "../../settings/settings-store";
import type { RoadNetwork } from "../../world/road-network";
import { CourseSession } from "./course-session";

type Square = { area: Area; network: RoadNetwork };

export class CourseDesk {
  readonly #settings: SettingsStore;
  readonly #runPlaces: RunPlaces;
  readonly #onChange: () => void;
  #current?: CourseSession;
  #sessions: CourseSession[] = [];

  constructor(preferences: SettingsStore, runPlaces: RunPlaces, onChange: () => void) {
    this.#settings = preferences;
    this.#runPlaces = runPlaces;
    this.#onChange = onChange;
  }

  get current(): CourseSession | undefined {
    return this.#current;
  }

  networkOf(area: Area): RoadNetwork | undefined {
    return this.#sessions.find((session) => isSameSquare(session.area, area))?.network;
  }

  unsavedIn(area: Area): CourseSession[] {
    return this.#sessions.filter((session) => session.hasUnsavedWork && isSameArea(area, session.area));
  }

  start(square: Square): CourseSession {
    return this.#switchTo(this.#createSession(square));
  }

  open(course: SavedCourse, network: RoadNetwork): CourseSession {
    const begun = this.#sessions.find(({ savedId }) => savedId === course.id);
    if (!begun) for (const session of this.#sessions) session.keepApart(course.id);
    return this.#switchTo(begun ?? this.#createSession({ area: course.area, network }, course));
  }

  resume(session: CourseSession): CourseSession {
    return this.#switchTo(session);
  }

  noteRenamed(course: SavedCourse): void {
    for (const session of this.#sessions) session.noteRenamed(course);
  }

  noteRemoved(id: string): void {
    const current = this.#current;
    this.#sessions = this.#sessions.filter(({ savedId }) => savedId !== id);
    if (current?.savedId === id) this.start(current);
    for (const session of this.#sessions) session.noteRemoved(id);
  }

  #switchTo(session: CourseSession): CourseSession {
    const kept = this.#sessions.filter((other) => other === session || other.hasUnsavedWork);
    this.#sessions = kept.includes(session) ? kept : [session, ...kept];
    this.#current = session;
    return session;
  }

  #createSession({ area, network }: Square, course?: SavedCourse): CourseSession {
    const runPlace = this.networkOf(area) ? undefined : this.#runPlaces.find(area);
    return new CourseSession({ area, network, settings: this.#settings, course, runPlace, onChange: this.#onChange });
  }
}
