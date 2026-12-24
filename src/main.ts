import text from "../config/text/app.json";
import derbyText from "../config/text/derby.json";
import rushText from "../config/text/rush.json";
import { Cinema } from "./app/cinema";
import { CityLoader, type CityOrder, type LoadedCity } from "./app/city-loader";
import { LoadingScreen } from "./app/loading-screen";
import { RaceSession, type BestResult, type RaceSessionOptions } from "./app/race-session";
import { newSeed, requestRush } from "./app/rush-request";
import { SoundCard } from "./audio/sound-card";
import { AreaBook } from "./course/area-book";
import { CourseStore } from "./course/course-store";
import { requestDerby } from "./course/derby";
import { DerbyScores, type DerbyRecord } from "./course/derby-scores";
import { requestFreeDrive } from "./course/free-drive";
import { RushScores, type RushRecord } from "./course/rush-scores";
import type { RaceRequest, RunChoice } from "./course/types";
import type { Ghost } from "./ghost/ghost-run";
import { GhostStore } from "./ghost/ghost-store";
import type { Film } from "./replay/film";
import { ReplayStore } from "./replay/replay-store";
import { routeOn, stageOf, type ReplayResult, type SavedReplay } from "./replay/saved-replay";
import { Sharpness } from "./render/race/picture/sharpness";
import { SettingsStore } from "./settings/settings-store";
import type { DerbyScore } from "./sim/derby-run";
import type { RushScore } from "./sim/rush-run";
import { fill } from "./ui/dom";
import { MapScreen } from "./ui/map/map-screen";
import { WorldApi } from "./world/api";
import { buildRoadNetwork } from "./world/road-network";

type Show = { title: string; failure: string; order: () => CityOrder | Promise<CityOrder>; stage: (loaded: LoadedCity) => RaceSession | Cinema };
type RerunOptions = Partial<Pick<RaceSessionOptions, "onRestart" | "rush" | "derby">>;

const IS_DEMO = new URLSearchParams(location.search).has("demo");

class Game {
  readonly #raceRoot = findRoot("race-screen");
  readonly #rushScores = new RushScores(localStorage);
  readonly #derbyScores = new DerbyScores(localStorage);
  readonly #ghosts = new GhostStore(localStorage);
  readonly #store = new CourseStore(localStorage, undefined, this.#ghosts);
  readonly #areas = new AreaBook(localStorage, { courses: this.#store, rushScores: this.#rushScores });
  readonly #replays = new ReplayStore(indexedDB);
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
    derbyScores: this.#derbyScores,
    ghosts: this.#ghosts,
    replays: this.#replays,
    onWatch: (replay) => void this.#watch(replay),
    onRace: (request) => void this.#startRace(request),
    runs: {
      rush: (choice) => this.#startRush(choice),
      derby: (choice) => this.#startDerby(choice),
      free: (choice) => this.#startFreeDrive(choice),
    },
  });
  #session?: RaceSession | Cinema;
  #attempt = 0;

  open(): void {
    this.#map.show();
  }

  #startRush(choice: RunChoice, seed = newSeed()): void {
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

  #startDerby(choice: RunChoice): void {
    const request = requestDerby(choice);
    if (!request) return this.#map.showProblem(text.problems.noStart);
    void this.#startRace(request, { derby: { onOver: (score) => this.#recordDerby(request, score) } });
  }

  #startFreeDrive(choice: RunChoice): void {
    const request = requestFreeDrive(choice);
    if (!request) return this.#map.showProblem(text.problems.noStart);
    void this.#startRace(request);
  }

  async #startRace(request: RaceRequest, rerun: RerunOptions = {}): Promise<void> {
    const { onRestart = () => void this.#startRace(request, rerun), rush, derby } = rerun;
    await this.#present({
      title: request.courseName,
      failure: text.problems.raceFailed,
      order: () => request,
      stage: (loaded) => new RaceSession({
        root: this.#raceRoot,
        request,
        loaded,
        settings: this.#settings,
        sharpness: this.#sharpness,
        soundCard: this.#soundCard,
        isDemo: IS_DEMO,
        ghost: request.courseId ? this.#ghosts.find({ ...request.setup, courseId: request.courseId, rules: request.rules }) : undefined,
        onFinish: (seconds, run) => this.#recordResult(request, seconds, run),
        onSaveReplay: (result, film) => this.#saveReplay(request, result, film),
        onRestart,
        rush,
        derby,
        onQuit: () => this.#backToMap(),
      }),
    });
  }

  async #watch(replay: SavedReplay): Promise<void> {
    const { id, area, stage } = replay;
    const closedEdges = new Set(stage.closedEdges);
    const route = routeOn(stage);
    let film: Film;
    await this.#present({
      title: replay.name,
      failure: text.problems.replayFailed,
      order: async () => {
        film = await this.#replays.filmOf(id);
        return { area, route, network: buildRoadNetwork(await this.#api.loadStreets(area), area), draft: { closedEdges } };
      },
      stage: (loaded) => new Cinema({
        root: this.#raceRoot,
        replay,
        film,
        route,
        closedEdges,
        loaded,
        settings: this.#settings,
        sharpness: this.#sharpness,
        soundCard: this.#soundCard,
        onLeave: () => {
          this.#backToMap();
          this.#map.showReplays();
        },
      }),
    });
  }

  async #present({ title, failure, order, stage }: Show): Promise<void> {
    const attempt = ++this.#attempt;
    this.#session?.dispose();
    this.#session = undefined;
    this.#loading.show(title);
    try {
      const loaded = await this.#cities.load(await order(), {
        announce: (step) => this.#loading.announce(step),
        onUnknownDrivingSide: () => this.#map.showProblem(text.problems.drivingSide),
      });
      if (attempt !== this.#attempt) return;
      this.#map.hide();
      this.#raceRoot.hidden = false;
      this.#session = stage(loaded);
      this.#loading.hide();
      this.#session.start();
    } catch (error) {
      if (attempt !== this.#attempt) return;
      this.#backToMap();
      this.#map.showProblem(fill(failure, { reason: reasonFor(error) }));
    }
  }

  async #saveReplay(request: RaceRequest, result: ReplayResult, film: Film): Promise<void> {
    const { area, setup, courseName: name } = request;
    await this.#replays.add({ name, area, areaName: this.#areas.find(area)?.name, setup, result, stage: stageOf(request) }, film);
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

  #recordRush({ area, setup }: RunChoice, score: Readonly<RushScore>): RushRecord | undefined {
    try {
      return this.#rushScores.record(area, setup, score);
    } catch (error) {
      this.#map.showProblem(fill(rushText.problems.scoreNotSaved, { reason: reasonFor(error) }));
      return undefined;
    }
  }

  #recordDerby({ area, setup }: RaceRequest, score: Readonly<DerbyScore>): DerbyRecord | undefined {
    try {
      return this.#derbyScores.record(area, setup, score);
    } catch (error) {
      this.#map.showProblem(fill(derbyText.problems.scoreNotSaved, { reason: reasonFor(error) }));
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
