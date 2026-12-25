import text from "../config/text/app.json";
import derbyText from "../config/text/derby.json";
import onlineText from "../config/text/online.json";
import rushText from "../config/text/rush.json";
import { Cinema } from "./app/cinema";
import { OnlinePlay } from "./app/online-play";
import { RaceSession, type BestResult, type RaceSessionOptions } from "./app/race-session";
import { newSeed, requestRush } from "./app/rush-request";
import { findRoot, orderFor, reasonFor, ShowRunner } from "./app/show-runner";
import { SoundCard } from "./audio/sound-card";
import { AreaBook } from "./course/area-book";
import { CourseStore } from "./course/course-store";
import { requestDerby } from "./course/derby";
import { DerbyScores, type DerbyRecord } from "./course/derby-scores";
import { requestFreeDrive } from "./course/free-drive";
import { RushScores, type RushRecord } from "./course/rush-scores";
import type { RaceRequest, RunChoice, RunId } from "./course/types";
import type { Ghost } from "./ghost/ghost-run";
import { GhostStore } from "./ghost/ghost-store";
import { PlayerMemory } from "./online/player-memory";
import { RoomClient } from "./online/room-client";
import { roomUrl } from "./online/room-link";
import type { Film } from "./replay/film";
import { ReplayStore } from "./replay/replay-store";
import { routeOn, stageOf, type ReplayResult, type SavedReplay } from "./replay/saved-replay";
import { Sharpness } from "./render/race/picture/sharpness";
import { SettingsStore } from "./settings/settings-store";
import type { CrashRules } from "./sim/contacts";
import type { DerbyScore } from "./sim/derby-run";
import type { RushScore } from "./sim/rush-run";
import { fill } from "./ui/dom";
import { MapScreen } from "./ui/map/map-screen";
import { WorldApi } from "./world/api";
import { NO_PARKED_CARS } from "./world/parked-cars";
import type { SurveySource } from "./world/survey-sources";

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
  readonly #player = new PlayerMemory(localStorage);
  readonly #room = new RoomClient(roomUrl(location), this.#player);
  readonly #runner = new ShowRunner({
    api: this.#api,
    raceRoot: this.#raceRoot,
    loadingRoot: findRoot("loading-screen"),
    onCancel: () => void (this.#online.leaveRace() || this.#backToMap()),
    onCurtain: (isRaceShown) => (isRaceShown ? this.#map.hide() : this.#map.show()),
    onProblem: (message) => this.#map.showProblem(message),
  });
  readonly #map = new MapScreen(findRoot("map-screen"), {
    api: this.#api,
    store: this.#store,
    areas: this.#areas,
    settings: this.#settings,
    rushScores: this.#rushScores,
    derbyScores: this.#derbyScores,
    ghosts: this.#ghosts,
    replays: this.#replays,
    room: this.#room,
    player: this.#player,
    onWatch: (replay) => void this.#watch(replay),
    onRace: (request) => this.#race(request),
    runs: {
      rush: (choice) => void (this.#playTogether("rush", choice) || this.#startRush(choice)),
      derby: (choice) => void (this.#playTogether("derby", choice) || this.#startDerby(choice)),
      free: (choice) => void (this.#playTogether("free", choice) || this.#startFreeDrive(choice)),
    },
  });
  readonly #online = new OnlinePlay({
    room: this.#room,
    runner: this.#runner,
    api: this.#api,
    root: this.#raceRoot,
    settings: this.#settings,
    sharpness: this.#sharpness,
    soundCard: this.#soundCard,
    onProblem: (message) => this.#map.showProblem(message),
  });

  open(): void {
    this.#map.show();
  }

  #race(request: RaceRequest): void {
    if (!this.#room.hasCompany) return void this.#startRace(request);
    const course = this.#store.list().find(({ id }) => id === request.courseId);
    if (!course) return this.#map.showProblem(onlineText.problems.notSaved);
    this.#online.start({ type: "race", course, rules: this.#crashRules });
  }

  #playTogether(game: RunId, { area, setup, start, startHeading, closedEdges }: RunChoice): boolean {
    if (!this.#room.hasCompany) return false;
    const streets = { area, setup, start, startHeading, closedEdges: [...closedEdges] };
    this.#online.start({ type: "run", game, streets, seed: newSeed(), rules: this.#crashRules });
    return true;
  }

  get #crashRules(): CrashRules {
    const { wallCrashes: canWreck, carBounces: bouncesOffCars } = this.#settings;
    return { canWreck, bouncesOffCars };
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
    await this.#runner.present({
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
        onSaveReplay: (result, film) => this.#saveReplay(request, loaded.city.surveyed, result, film),
        onRestart,
        rush,
        derby,
        onQuit: () => this.#backToMap(),
      }),
    });
  }

  async #watch(replay: SavedReplay): Promise<void> {
    const { id, area, stage } = replay;
    let film: Film;
    await this.#runner.present({
      title: replay.name,
      failure: text.problems.replayFailed,
      order: async () => {
        film = await this.#replays.filmOf(id);
        return orderFor(this.#api, area, stage);
      },
      stage: (loaded) => new Cinema({
        root: this.#raceRoot,
        replay,
        film,
        route: routeOn(stage),
        closedEdges: new Set(stage.closedEdges),
        loaded: stage.hasParkedCars ? loaded : { ...loaded, city: { ...loaded.city, parked: NO_PARKED_CARS } },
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

  async #saveReplay(request: RaceRequest, surveyed: readonly SurveySource[], result: ReplayResult, film: Film): Promise<void> {
    const { area, setup, courseName: name } = request;
    await this.#replays.add({ name, area, areaName: this.#areas.find(area)?.name, setup, result, stage: stageOf(request, surveyed) }, film);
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
    this.#runner.leave();
  }
}

new Game().open();
