import settings from "../../config/areas.json";
import text from "../../config/text/map.json";
import type { Area } from "../geo/projection";
import { fill } from "../ui/dom";
import { readLayout, type CourseLayout } from "./course-store";
import { readFields, readList } from "./read-fields";
import { isSameSquare } from "./same-area";

const { storageKey, mostRemembered } = settings.runPlaces;
const FORMAT_VERSION = 1;

export class RunPlaces {
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  find(area: Area): CourseLayout | undefined {
    return this.#read().find((place) => isSameSquare(place.area, area));
  }

  remember(place: CourseLayout): void {
    this.#write([place, ...this.#without(place.area)].slice(0, mostRemembered));
  }

  forget(area: Area): void {
    if (this.find(area)) this.#write(this.#without(area));
  }

  #without(area: Area): CourseLayout[] {
    return this.#read().filter((place) => !isSameSquare(place.area, area));
  }

  #read(): CourseLayout[] {
    try {
      const { version, places } = readFields(JSON.parse(this.#storage.getItem(storageKey) ?? ""), "file");
      return version === FORMAT_VERSION ? readList(places, "places", readLayout) : [];
    } catch {
      return [];
    }
  }

  #write(places: CourseLayout[]): void {
    try {
      this.#storage.setItem(storageKey, JSON.stringify({ version: FORMAT_VERSION, places }));
    } catch (error) {
      throw new Error(fill(text.store.blocked, { detail: String(error) }));
    }
  }
}
