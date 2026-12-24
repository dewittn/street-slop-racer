import appText from "../../../config/text/app.json";
import text from "../../../config/text/map.json";
import { readHorn } from "../../course/horns";
import { startAnchorOf, type StartPose } from "../../course/start-pose";
import type { RaceSetup, RunChoice } from "../../course/types";
import type { GhostStore } from "../../ghost/ghost-store";
import type { PlayerMemory } from "../../online/player-memory";
import type { RoomClient } from "../../online/room-client";
import type { SettingsStore } from "../../settings/settings-store";
import { bestLine, type Scores } from "./best-line";
import { CarPage } from "./car-page";
import { PlayersPage } from "./players-page";
import type { CourseSession } from "./course-session";
import { isBlank } from "./courses-page";
import type { SignMessage } from "./guide-panel";
import { RaceChoices } from "./race-choices";
import type { DialValues } from "./race-dials";
import { SetupStep, type WorldStatus } from "./setup-step";

export type RaceTabOptions = {
  storage: Storage;
  scores: Scores;
  ghosts: GhostStore;
  settings: SettingsStore;
  sessionNow: () => CourseSession | undefined;
  onChange: () => void;
  onOpenCourses: () => void;
  onOpenCar: () => void;
  onOpenPlayers: () => void;
  room: RoomClient;
  player: PlayerMemory;
  onDone: () => void;
  onRace: () => void;
};

export class RaceTab {
  readonly choices: RaceChoices;
  readonly step: SetupStep;
  readonly carPage: CarPage;
  readonly playersPage: PlayersPage;
  readonly #options: RaceTabOptions;

  constructor(options: RaceTabOptions) {
    const { storage, scores, onChange, onOpenCourses, onOpenCar, onOpenPlayers, onDone, onRace, room, player } = options;
    this.#options = options;
    this.choices = new RaceChoices(storage, scores.store);
    this.carPage = new CarPage((changes) => this.#change(changes), onDone);
    this.playersPage = new PlayersPage(room, player, onDone);
    this.step = new SetupStep({
      onGame: (gameId) => {
        this.choices.gameId = gameId;
        onChange();
      },
      onOpenCourses,
      onOpenCar,
      onOpenPlayers,
      onDials: (changes) => this.#turnDials(changes),
      onTurnStart: () => this.turnStart(),
      onRace,
    });
  }

  get needsCourse(): boolean {
    return this.choices.game.startsOn === "course";
  }

  startOf({ editor, runStart }: CourseSession): StartPose | undefined {
    const { startsOn } = this.choices.game;
    if (startsOn === "course") return editor.start;
    return startsOn === "any-corner" && !editor.draft.start ? undefined : runStart;
  }

  turnStart(): void {
    const session = this.#options.sessionNow();
    if (this.needsCourse) return session?.editor.turnStart();
    session?.turnRun();
    this.#options.onChange();
  }

  signFor(session: CourseSession): SignMessage {
    const { gameId, game, setup } = this.choices;
    if (this.needsCourse && session.raceProblem) return text.setup.notReady;
    return { title: game.name, detail: game.pitch, best: bestLine(gameId, session, setup, this.#options.scores) };
  }

  runChoice(session: CourseSession): RunChoice {
    const { area, network, editor } = session;
    const start = this.startOf(session);
    const from = start && { start: startAnchorOf(network, start), startHeading: start.heading };
    return { area, network, setup: this.choices.setup, closedEdges: editor.draft.closedEdges, ...from };
  }

  show(session: CourseSession, world: WorldStatus): void {
    const { gameId, setup } = this.choices;
    const { editor, network } = session;
    const { settings, room } = this.#options;
    const start = this.startOf(session);
    this.step.update({
      gameId,
      setup,
      draft: editor.draft,
      course: courseLine(session),
      players: this.playersPage,
      start,
      network,
      problem: this.#problemWith(session, start),
      world,
      units: settings.units,
      ghost: { isShown: settings.ghost, seconds: this.#ghostSeconds(session) },
    });
    this.carPage.show(setup);
    room.pickCar(setup.carId, readHorn(setup.horn));
    room.aimAt(session.area);
    this.playersPage.refresh();
  }

  #ghostSeconds({ savedId, editor }: CourseSession): number | undefined {
    if (!savedId || !this.needsCourse) return undefined;
    return this.#options.ghosts.find({ ...this.choices.setup, courseId: savedId, rules: editor.rules })?.seconds;
  }

  #problemWith(session: CourseSession, start: StartPose | undefined): string | undefined {
    if (this.needsCourse) return session.raceProblem;
    return this.choices.game.startsOn === "main-street" && !start ? appText.problems.noStart : undefined;
  }

  #change(changes: Partial<RaceSetup>): void {
    this.choices.change(changes);
    this.#options.onChange();
  }

  #turnDials({ laps, checkpoints, ghost, ...changes }: Partial<DialValues>): void {
    const editor = this.#options.sessionNow()?.editor;
    if (laps) editor?.setLaps(laps);
    if (checkpoints) editor?.setUsesStops(checkpoints === "on");
    if (ghost) this.#options.settings.change({ ghost: ghost === "on" });
    if (Object.keys(changes).length > 0) this.#change(changes);
  }
}

function courseLine(session: CourseSession): { name: string; note: string } {
  if (isBlank(session)) return text.setup.noCourse;
  return { name: session.name, note: session.editor.plan.route ? session.sign.detail : text.setup.unfinished };
}
