import text from "../../config/text/app.json";
import raceText from "../../config/text/race.json";
import rushText from "../../config/text/rush.json";
import type { DerbyRecord } from "../course/derby-scores";
import { planRivalRoutes } from "../course/rival-routes";
import type { RushRecord } from "../course/rush-scores";
import type { RaceRequest } from "../course/types";
import type { Ghost, GhostRun } from "../ghost/ghost-run";
import type { Film } from "../replay/film";
import { RaceTape } from "../replay/race-tape";
import type { ReplayResult } from "../replay/saved-replay";
import { DerbyRun, type DerbyScore } from "../sim/derby-run";
import { Race } from "../sim/race";
import { RushRun, type RushScore } from "../sim/rush-run";
import type { RaceEvent } from "../sim/types";
import { BestRun } from "./best-run";
import { Cockpit, type Venue } from "./cockpit";
import { Replay } from "./replay";
import { SlowMotion } from "./slow-motion";

export type BestResult = { seconds: number; isNew: boolean };
export type RushHandlers = { onOver: (score: Readonly<RushScore>) => RushRecord | undefined; onSameCorners: () => void };
export type DerbyHandlers = { onOver: (score: Readonly<DerbyScore>) => DerbyRecord | undefined };
export type RaceSessionOptions = Venue & {
  request: RaceRequest;
  isDemo: boolean;
  ghost?: GhostRun;
  onFinish: (seconds: number, run?: Ghost) => BestResult | undefined;
  onSaveReplay: (result: ReplayResult, film: Film) => Promise<void>;
  onRestart: () => void;
  onQuit: () => void;
  rush?: RushHandlers;
  derby?: DerbyHandlers;
};

export const RESULTS_DELAY_SECONDS = 2.2;

export class RaceSession {
  readonly race: Race;
  readonly #options: RaceSessionOptions;
  readonly #cockpit: Cockpit;
  readonly #slowMotion = new SlowMotion();
  readonly #rush?: RushRun;
  readonly #derby?: DerbyRun;
  readonly #bestRun: BestRun;
  readonly #tape: RaceTape;
  readonly #makeRace: () => Race;
  #sinceFinish = 0;
  #replay?: Replay;
  #isReplaySaved = false;
  #saving?: Promise<void>;

  constructor(options: RaceSessionOptions) {
    this.#options = options;
    const { request, loaded, onRestart, onQuit } = options;
    const { route, setup, draft, network } = request;
    const rivalRoutes = route.isOpen && !route.isFree ? planRivalRoutes(network, draft, setup.rivals) : [];
    const course = { city: loaded.city, route, rivalRoutes, closedEdges: draft.closedEdges };
    this.#makeRace = () => new Race({ ...course, setup, playerName: text.playerName });
    this.race = this.#makeRace();
    this.#tape = new RaceTape(options.isDemo, route.isFree && !route.isDerby ? 0 : undefined);
    this.#bestRun = new BestRun(options.ghost, route);
    this.#rush = request.rush && new RushRun(request.rush, setup.speed);
    this.#derby = route.isDerby ? new DerbyRun() : undefined;
    const restartLabel = route.isFree ? raceText.freeDrive.restart : this.#rush && rushText.results.restart;
    this.#cockpit = new Cockpit({
      ...options,
      route,
      closedEdges: draft.closedEdges,
      setup,
      race: this.race,
      menu: { onRestart, onQuit, restartLabel },
      onRespawn: () => this.#tape.respawn(this.race),
      onHide: () => this.#replay?.pause(),
      ghostCarId: this.#bestRun.carId,
      run: this.#rush ?? this.#derby,
    });
  }

  start(): void {
    this.#cockpit.start((dt, sinceLastFrame) => this.#frame(dt, sinceLastFrame));
  }

  dispose(): void {
    this.#replay?.dispose();
    this.#cockpit.dispose();
  }

  #frame(dt: number, sinceLastFrame: number): void {
    const { renderer, audio, isPaused } = this.#cockpit;
    const input = this.#cockpit.read(dt);
    if (this.#replay) {
      renderer.keepPace(sinceLastFrame);
      this.#replay.frame(dt);
      return;
    }
    if (isPaused) return;

    renderer.keepPace(sinceLastFrame);
    this.race.canWreck = this.#options.settings.wallCrashes;
    this.race.bouncesOffCars = this.#options.settings.carBounces;
    const raceDt = this.#slowMotion.scale(dt);
    const events = this.#followRun(this.#tape.drive(this.race, raceDt, input));
    this.#slowMotion.watch(events);
    this.#bestRun.update(this.race, events, this.#options.settings.ghost);
    audio.followPace(this.#slowMotion.pace);
    this.#cockpit.draw(events, { dt, raceDt, rivalry: this.#bestRun });
    this.#showResultsWhenDone(dt);
  }

  #followRun(events: RaceEvent[]): RaceEvent[] {
    const run = this.#rush ?? this.#derby;
    if (!run) return events;
    const news = run.follow(this.race, events);
    if (run.isOver) this.#tape.stop(this.race);
    const { route } = this.#options.request;
    this.#cockpit.guide.wanted = route.gates.at(this.race.player.nextGate)?.corner?.streets ?? [];
    return news;
  }

  #showResultsWhenDone(dt: number): void {
    const { player, phase } = this.race;
    if (phase !== "finished" || player.finishTime === undefined || this.#cockpit.hasResults) return;
    this.#sinceFinish += dt;
    if (this.#sinceFinish < RESULTS_DELAY_SECONDS) return;
    this.#cockpit.hasResults = true;
    const { hud } = this.#cockpit;
    const { rush, derby, onFinish } = this.#options;
    const onReplay = this.#tape.isCutShort ? undefined : () => this.#watchReplay();
    if (this.#rush && rush) hud.showRushResults(this.#rush, { onSameCorners: rush.onSameCorners, onReplay, record: rush.onOver(this.#rush.score) });
    else if (this.#derby) hud.showDerbyResults(this.#derby, this.race.style, { onReplay, record: derby?.onOver(this.#derby.score) });
    else hud.showResults(this.race, { best: onFinish(player.finishTime, this.#bestRun.record(this.race)), onReplay });
  }

  #watchReplay(): void {
    if (this.#replay) return;
    const { hud, renderer, audio } = this.#cockpit;
    hud.setHidden(true);
    this.#cockpit.isAway = true;
    this.#replay = new Replay({
      root: this.#options.root,
      tape: this.#tape,
      race: this.#makeRace(),
      loaded: this.#options.loaded,
      renderer,
      audio,
      onLeave: () => this.#leaveReplay(),
      onSave: this.#isReplaySaved ? undefined : (film) => this.#saveReplay(film),
    });
  }

  #saveReplay(film: Film): Promise<void> {
    this.#saving ??= this.#options.onSaveReplay(this.#result, film).then(
      () => void (this.#isReplaySaved = true),
      (error: unknown) => {
        this.#saving = undefined;
        throw error;
      },
    );
    return this.#saving;
  }

  get #result(): ReplayResult {
    if (this.#rush) return { game: "rush", points: this.#rush.score.points, corners: this.#rush.score.corners };
    if (this.#derby) return { game: "derby", cars: this.#derby.score.cars };
    const { player, racers, time } = this.race;
    return { game: "race", seconds: player.finishTime ?? time, place: player.place, racers: racers.length };
  }

  #leaveReplay(): void {
    const { hud, renderer, audio } = this.#cockpit;
    this.#replay?.dispose();
    this.#replay = undefined;
    this.#cockpit.isAway = false;
    this.#options.loaded.view.moveTo(this.race.player.vehicle);
    renderer.perform(this.race);
    audio.listenFrom(0);
    audio.setPaused(false);
    hud.setHidden(false);
  }
}
