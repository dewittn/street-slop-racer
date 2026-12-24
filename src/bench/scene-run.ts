import bench from "../../config/bench.json";
import text from "../../config/text/app.json";
import { Cockpit, type Venue } from "../app/cockpit";
import type { RaceRequest } from "../course/types";
import { RaceTape } from "../replay/race-tape";
import { Race } from "../sim/race";
import { timedRunFor, type TimedRun } from "../sim/timed-run";
import type { RaceEvent } from "../sim/types";
import { NO_INPUT } from "../sim/vehicle";
import { GraphicsWatch } from "./graphics-watch";
import { spreadOf, type SceneReport } from "./report";
import type { Scene } from "./scene-request";

type FrameTimes = { simulation: number; page: number; graphicsWait: number; frame: number };

const FRAME_SECONDS = 1 / bench.framesPerSecond;

export class SceneRun {
  readonly #scene: Scene;
  readonly #venue: Venue;
  readonly #race: Race;
  readonly #tape = new RaceTape(true);
  readonly #run?: TimedRun;
  readonly #cockpit: Cockpit;
  readonly #graphics: GraphicsWatch;

  constructor(scene: Scene, request: RaceRequest, venue: Venue) {
    this.#scene = scene;
    this.#venue = venue;
    const { route, setup, draft } = request;
    const streets = { route, setup, closedEdges: draft.closedEdges };
    this.#race = new Race({ ...streets, city: venue.loaded.city, playerName: text.playerName });
    this.#run = timedRunFor(request);
    const ignore = () => undefined;
    this.#cockpit = new Cockpit({ ...venue, ...streets, race: this.#race, menu: { onQuit: ignore }, onRespawn: ignore, run: this.#run });
    this.#graphics = new GraphicsWatch(this.canvas);
  }

  get canvas(): HTMLCanvasElement {
    return this.#cockpit.renderer.canvas;
  }

  get graphicsName(): string {
    return this.#graphics.name;
  }

  measure(): SceneReport {
    this.#skipAhead();
    for (let i = 0; i < bench.warmUpFrames; i++) this.#timeFrame();
    const times = Array.from({ length: bench.timedFrames }, () => this.#timeFrame());
    const { calls, triangles } = this.#graphics.countDraws(() => {
      for (let i = 0; i < bench.countedFrames; i++) this.#timeFrame();
    });
    const spread = (part: keyof FrameTimes) => spreadOf(times.map((time) => time[part]));
    return {
      name: this.#scene.name,
      frame: spread("frame"),
      simulation: spread("simulation"),
      page: spread("page"),
      graphicsWait: spread("graphicsWait"),
      draws: { calls: Math.round(calls / bench.countedFrames), triangles: Math.round(triangles / bench.countedFrames) },
      raceState: this.#raceState,
    };
  }

  dispose(): void {
    this.#cockpit.dispose();
  }

  #skipAhead(): void {
    const { renderer } = this.#cockpit;
    const frames = this.#scene.skipSeconds * bench.framesPerSecond;
    for (let i = 0; i < frames; i++) renderer.rehearse(FRAME_SECONDS, this.#advance());
    this.#venue.loaded.view.moveTo(this.#race.player.vehicle);
    renderer.settle(FRAME_SECONDS);
  }

  #advance(): RaceEvent[] {
    const events = this.#tape.drive(this.#race, FRAME_SECONDS, NO_INPUT);
    return this.#run ? this.#run.follow(this.#race, events) : events;
  }

  #timeFrame(): FrameTimes {
    const startedAt = performance.now();
    const events = this.#advance();
    const simulatedAt = performance.now();
    this.#cockpit.draw(events, { dt: FRAME_SECONDS });
    this.#venue.root.getBoundingClientRect();
    const submittedAt = performance.now();
    this.#graphics.waitUntilDrawn();
    const drawnAt = performance.now();
    return {
      simulation: simulatedAt - startedAt,
      page: submittedAt - simulatedAt,
      graphicsWait: drawnAt - submittedAt,
      frame: drawnAt - startedAt,
    };
  }

  get #raceState(): string {
    const { worldTime, racers, traffic } = this.#race;
    const cars = [...racers.map(({ vehicle }) => vehicle), ...traffic];
    const sum = (pick: (car: (typeof cars)[number]) => number) => cars.reduce((total, car) => total + pick(car), 0);
    return [worldTime, cars.length, sum(({ x }) => x), sum(({ z }) => z), sum(({ heading }) => heading)].join(" ");
  }
}
