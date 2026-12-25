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
import type { CourseEditor } from "./course-editor";
import type { SignMessage } from "./guide-panel";
import { RaceChoices } from "./race-choices";
import type { DialValues } from "./race-dials";
import { SetupStep, type WorldStatus } from "./setup-step";
import { describeStart } from "./start-line";

export type RaceTabOptions = {
  storage: Storage;
  scores: Scores;
  ghosts: GhostStore;
  settings: SettingsStore;
  sessionNow: () => CourseSession | undefined;
  onChange: () => void;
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
    const { storage, scores, onOpenCar, onOpenPlayers, onDone, onRace, room, player } = options;
    this.#options = options;
    this.choices = new RaceChoices(storage, scores.store);
    this.carPage = new CarPage((changes) => this.#change(changes), onDone);
    this.playersPage = new PlayersPage(room, player, onDone);
    this.step = new SetupStep({
      onOpenCar,
      onOpenPlayers,
      onDials: (changes) => this.#turnDials(changes),
      onRace,
    });
  }

  get needsCourse(): boolean {
    return this.choices.game.startsOn === "course";
  }

  editorOf({ editor, runEditor }: CourseSession): CourseEditor {
    return this.needsCourse ? editor : runEditor;
  }

  startOf(session: CourseSession): StartPose | undefined {
    const { draft, start } = this.editorOf(session);
    return this.choices.game.startsOn === "any-corner" && !draft.start ? undefined : start;
  }

  signFor(session: CourseSession): SignMessage {
    const { gameId, game, setup } = this.choices;
    if (this.needsCourse && session.raceProblem) return text.setup.notReady;
    const best = bestLine(gameId, session, setup, this.#options.scores);
    if (this.needsCourse) return { ...session.sign, best };
    const start = this.startOf(session);
    return { title: game.name, detail: start ? describeStart(text.setup.startsOn, start, session.network) : text.setup.startsAnywhere, best };
  }

  runChoice(session: CourseSession): RunChoice {
    const { area, network } = session;
    const { closedEdges } = this.editorOf(session).draft;
    const start = this.startOf(session);
    const from = start && { start: startAnchorOf(network, start), startHeading: start.heading };
    return { area, network, setup: this.choices.setup, closedEdges, ...from };
  }

  show(session: CourseSession, world: WorldStatus): void {
    const { gameId, setup } = this.choices;
    const { settings, room } = this.#options;
    this.step.update({
      gameId,
      setup,
      draft: session.editor.draft,
      players: this.playersPage,
      problem: this.#problemWith(session),
      world,
      settings,
      ghostSeconds: this.#ghostSeconds(session),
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

  #problemWith(session: CourseSession): string | undefined {
    if (this.needsCourse) return session.raceProblem;
    return this.choices.game.startsOn === "main-street" && !this.startOf(session) ? appText.problems.noStart : undefined;
  }

  #change(changes: Partial<RaceSetup>): void {
    this.choices.change(changes);
    this.#options.onChange();
  }

  #turnDials({ laps, checkpoints, carHits, wallHits, ghost, ...changes }: Partial<DialValues>): void {
    const { settings } = this.#options;
    const editor = this.#options.sessionNow()?.editor;
    if (laps) editor?.setLaps(laps);
    if (checkpoints) editor?.setUsesStops(checkpoints === "on");
    if (carHits) settings.change({ carHits });
    if (wallHits) settings.change({ wallCrashes: wallHits === "wreck" });
    if (ghost) settings.change({ ghost: ghost === "on" });
    if (Object.keys(changes).length > 0) this.#change(changes);
  }
}
