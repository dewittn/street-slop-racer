import text from "../config/text/app.json";
import { CityLoader } from "./app/city-loader";
import { LoadingScreen } from "./app/loading-screen";
import { RaceSession, type BestResult } from "./app/race-session";
import { CourseStore } from "./course/course-store";
import type { RaceRequest } from "./course/types";
import type { Ghost } from "./ghost/ghost-run";
import { GhostStore } from "./ghost/ghost-store";
import { Sharpness } from "./render/race/picture/sharpness";
import { SettingsStore } from "./settings/settings-store";
import { fill } from "./ui/dom";
import { MapScreen } from "./ui/map/map-screen";
import { WorldApi } from "./world/api";

const IS_DEMO = new URLSearchParams(location.search).has("demo");

class Game {
  readonly #raceRoot = findRoot("race-screen");
  readonly #ghosts = new GhostStore(localStorage);
  readonly #store = new CourseStore(localStorage, undefined, this.#ghosts);
  readonly #settings = new SettingsStore(localStorage, navigator.language);
  readonly #sharpness = new Sharpness();
  readonly #api = new WorldApi();
  readonly #cities = new CityLoader(this.#api);
  readonly #loading = new LoadingScreen(findRoot("loading-screen"), () => this.#backToMap());
  readonly #map = new MapScreen(findRoot("map-screen"), {
    api: this.#api,
    store: this.#store,
    settings: this.#settings,
    onRace: (request) => void this.#startRace(request),
  });
  #session?: RaceSession;
  #attempt = 0;

  open(): void {
    this.#map.show();
  }

  async #startRace(request: RaceRequest): Promise<void> {
    const attempt = ++this.#attempt;
    this.#session?.dispose();
    this.#session = undefined;
    this.#loading.show(request.courseName);
    try {
      const loaded = await this.#cities.load(request, {
        announce: (step) => this.#loading.announce(step),
        onUnknownDrivingSide: () => this.#map.showProblem(text.problems.drivingSide),
      });
      if (attempt !== this.#attempt) return;
      this.#map.hide();
      this.#raceRoot.hidden = false;
      this.#session = new RaceSession({
        root: this.#raceRoot,
        request,
        loaded,
        settings: this.#settings,
        sharpness: this.#sharpness,
        isDemo: IS_DEMO,
        ghost: request.courseId ? this.#ghosts.find({ ...request.setup, courseId: request.courseId, rules: request.rules }) : undefined,
        onFinish: (seconds, run) => this.#recordResult(request, seconds, run),
        onRestart: () => void this.#startRace(request),
        onQuit: () => this.#backToMap(),
      });
      this.#loading.hide();
      this.#session.start();
    } catch (error) {
      if (attempt !== this.#attempt) return;
      this.#backToMap();
      this.#map.showProblem(fill(text.problems.raceFailed, { reason: reasonFor(error) }));
    }
  }

  #recordResult({ courseId, setup, rules }: RaceRequest, seconds: number, run?: Ghost): BestResult | undefined {
    if (!courseId) return undefined;
    try {
      const previous = this.#store.bestTime(courseId, setup, rules);
      this.#store.recordResult(courseId, { seconds, traffic: setup.traffic, speed: setup.speed, rules });
      if (run) this.#ghosts.keepIfFastest({ ...setup, courseId, rules }, run);
      const isNew = previous === undefined || seconds < previous;
      return { seconds: isNew ? seconds : previous, isNew };
    } catch (error) {
      this.#map.showProblem(fill(text.problems.resultNotSaved, { reason: reasonFor(error) }));
      return undefined;
    }
  }

  #backToMap(): void {
    this.#attempt++;
    this.#session?.dispose();
    this.#session = undefined;
    this.#loading.hide();
    this.#raceRoot.hidden = true;
    this.#map.show();
  }
}

function findRoot(id: string): HTMLElement {
  const root = document.getElementById(id);
  if (!root) throw new Error(`index.html has no #${id} element.`);
  return root;
}

function reasonFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

new Game().open();
