import text from "../config/text/app.json";
import rushText from "../config/text/rush.json";
import { CityLoader } from "./app/city-loader";
import { LoadingScreen } from "./app/loading-screen";
import { RaceSession, type BestResult, type RaceSessionOptions } from "./app/race-session";
import { newSeed, requestRush, type RushChoice } from "./app/rush-request";
import { SoundCard } from "./audio/sound-card";
import { AreaBook } from "./course/area-book";
import { CourseStore } from "./course/course-store";
import { RushScores } from "./course/rush-scores";
import type { RaceRequest } from "./course/types";
import type { Ghost } from "./ghost/ghost-run";
import { GhostStore } from "./ghost/ghost-store";
import { Sharpness } from "./render/race/picture/sharpness";
import { SettingsStore } from "./settings/settings-store";
import type { RushScore } from "./sim/rush-run";
import { fill } from "./ui/dom";
import type { RushRecord } from "./ui/hud/rush-results";
import { MapScreen } from "./ui/map/map-screen";
import { WorldApi } from "./world/api";

type RerunOptions = Partial<Pick<RaceSessionOptions, "onRestart" | "rush">>;

const IS_DEMO = new URLSearchParams(location.search).has("demo");

class Game {
  readonly #raceRoot = findRoot("race-screen");
  readonly #rushScores = new RushScores(localStorage);
  readonly #ghosts = new GhostStore(localStorage);
  readonly #store = new CourseStore(localStorage, undefined, this.#ghosts);
  readonly #areas = new AreaBook(localStorage, { courses: this.#store, rushScores: this.#rushScores });
  readonly #settings = new SettingsStore(localStorage, navigator.language);
  readonly #sharpness = new Sharpness();
  readonly #soundCard = new SoundCard(window);
  readonly #api = new WorldApi();
  readonly #cities = new CityLoader(this.#api);
  readonly #loading = new LoadingScreen(findRoot("loading-screen"), () => this.#backToMap());
  readonly #map = new MapScreen(findRoot("map-screen"), {
    api: this.#api,
    store: this.#store,
    areas: this.#areas,
    settings: this.#settings,
    rushScores: this.#rushScores,
    onRace: (request) => void this.#startRace(request),
    onRush: (choice) => this.#startRush(choice),
  });
  #session?: RaceSession;
  #attempt = 0;

  open(): void {
    this.#map.show();
  }

  #startRush(choice: RushChoice, seed = newSeed()): void {
    const request = requestRush(choice, seed);
    if (!request) {
      this.#backToMap();
      this.#map.showProblem(rushText.problems.noCorners);
      return;
    }
    void this.#startRace(request, {
      onRestart: () => this.#startRush(choice),
      rush: { onSameCorners: () => this.#startRush(choice, seed), onOver: (score) => this.#recordRush(choice, score) },
    });
  }

  async #startRace(request: RaceRequest, { onRestart = () => void this.#startRace(request), rush }: RerunOptions = {}): Promise<void> {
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
        soundCard: this.#soundCard,
        isDemo: IS_DEMO,
        ghost: request.courseId ? this.#ghosts.find({ ...request.setup, courseId: request.courseId, rules: request.rules }) : undefined,
        onFinish: (seconds, run) => this.#recordResult(request, seconds, run),
        onRestart,
        rush,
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

  #recordRush({ area, setup }: RushChoice, score: Readonly<RushScore>): RushRecord | undefined {
    try {
      return this.#rushScores.record(area, setup, score);
    } catch (error) {
      this.#map.showProblem(fill(rushText.problems.scoreNotSaved, { reason: reasonFor(error) }));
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
