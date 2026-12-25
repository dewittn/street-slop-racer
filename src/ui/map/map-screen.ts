import "maplibre-gl/dist/maplibre-gl.css";
import "../../styles/map.css";
import text from "../../../config/text/map.json";
import settingsText from "../../../config/text/settings.json";
import type { CityPlan } from "../../app/city-loader";
import type { AreaBook, AreaGroup } from "../../course/area-book";
import type { CourseStore, SavedCourse } from "../../course/course-store";
import type { DerbyScores } from "../../course/derby-scores";
import { RunPlaces } from "../../course/run-places";
import type { RushScores } from "../../course/rush-scores";
import { isSameArea } from "../../course/same-area";
import type { RaceRequest, RunChoice, RunId } from "../../course/types";
import type { Area, Point } from "../../geo/projection";
import type { GhostStore } from "../../ghost/ghost-store";
import type { ReplayStore } from "../../replay/replay-store";
import type { SavedReplay } from "../../replay/saved-replay";
import type { PlayerMemory } from "../../online/player-memory";
import type { RoomClient } from "../../online/room-client";
import type { SettingsStore } from "../../settings/settings-store";
import { findCar } from "../../sim/cars";
import type { Place, WorldApi } from "../../world/api";
import { buildRoadNetwork, type RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import { SettingsPanel } from "../settings-panel";
import { AreaNamer } from "./area-namer";
import { BuildStep } from "./build-step";
import type { CourseEditor, MarkerRef, Tool } from "./course-editor";
import { CourseDesk } from "./course-desk";
import type { CourseSession } from "./course-session";
import { CoursesPage } from "./courses-page";
import { FindStep } from "./find-step";
import { GuidePanel, type SignMessage, type Step, type StepName } from "./guide-panel";
import { readLastArea, rememberArea } from "./last-area";
import { LoadProgress } from "./load-progress";
import settings from "../../../config/map.json";
import { MapDialog } from "./map-dialog";
import { Notice } from "./notice";
import type { Page, PageName } from "./page";
import type { PickRow } from "./pick-row";
import { RaceTab } from "./race-tab";
import { SavedReplays } from "./saved-replays";
import type { WorldStatus } from "./setup-step";
import { slidersIcon } from "./sign-shapes";
import { StreetMap } from "./street-map";

export type MapScreenOptions = {
  api: WorldApi;
  store: CourseStore;
  areas: AreaBook;
  rushScores: RushScores;
  derbyScores: DerbyScores;
  ghosts: GhostStore;
  replays: ReplayStore;
  settings: SettingsStore;
  room: RoomClient;
  player: PlayerMemory;
  onWatch: (replay: SavedReplay) => void;
  onPlan: (plan: CityPlan) => void;
  onRace: (request: RaceRequest) => void;
  runs: Record<RunId, (choice: RunChoice) => void>;
};

type AreaRequest = { area: Area; name?: string; course?: SavedCourse; step?: StepName };

const TOOL_KEYS = new Map(Object.entries(text.build.keys).map(([tool, key]) => [key.toLowerCase(), tool as Tool]));
const TYPING_TARGETS = "input[type=text], input[type=search], textarea, select";

export class MapScreen {
  readonly #options: MapScreenOptions;
  readonly #element: HTMLElement;
  readonly #panel: GuidePanel;
  readonly #map: StreetMap;
  readonly #notice = new Notice();
  readonly #progress: LoadProgress;
  readonly #find: FindStep;
  readonly #build: BuildStep;
  readonly #race: RaceTab;
  readonly #courses: CoursesPage;
  readonly #settings: MapDialog;
  readonly #replays: SavedReplays;
  readonly #startArea = readLastArea(localStorage);
  #step: StepName = "find";
  #page?: PageName;
  readonly #runPlaces = new RunPlaces(localStorage);
  readonly #desk: CourseDesk;
  readonly #namer: AreaNamer;
  #group?: AreaGroup;
  #searched?: Place;
  #world: WorldStatus = "loading";
  #loading?: AreaRequest;
  #hoverPoint?: Point;
  #hasBeenShown = false;

  constructor(root: HTMLElement, options: MapScreenOptions) {
    this.#options = options;
    this.#desk = new CourseDesk(options.settings, this.#runPlaces, () => this.#refresh());
    const settingsPanel = new SettingsPanel(options.settings, ["ghost"]);
    this.#settings = new MapDialog({ id: "map-settings", title: settingsText.title, icon: slidersIcon(), content: settingsPanel.element });
    this.#replays = new SavedReplays(options.replays, options.onWatch);
    this.#namer = new AreaNamer({ ...options, onNamed: () => this.#showAreas(), onProblem: (message) => this.#notice.show(message) });
    this.#panel = new GuidePanel((step) => this.#goTo(step));
    this.#progress = new LoadProgress({ onCancel: () => this.#cancelLoading(), onRetry: () => this.#retryLoading() });
    this.#find = this.#createFindStep();
    this.#build = this.#createBuildStep();
    this.#race = this.#createRaceTab();
    this.#courses = this.#createCoursesPage();
    const view = el("div", { class: "map-view" });
    const mapArea = el("main", { class: "map-area", attributes: { "aria-label": text.mapLabel } }, [
      view,
      el("div", { class: "map-buttons" }, [this.#settings.button, this.#replays.dialog.button]),
      this.#notice.element,
    ]);
    const dialogs = [this.#settings.element, this.#replays.dialog.element];
    this.#element = el("div", { class: "map-screen", attributes: { hidden: "" } }, [this.#panel.element, mapArea, ...dialogs]);
    root.append(this.#element);
    this.#map = this.#createMap(view);
    this.#find.size = this.#startArea.size;
    options.room.onChange(() => this.#refresh());
    options.settings.onChange(() => {
      this.#refresh();
      this.#showAreas();
    });
  }

  get #session(): CourseSession | undefined {
    return this.#desk.current;
  }

  get #editor(): CourseEditor | undefined {
    return this.#session && this.#race.editorOf(this.#session);
  }

  show(): void {
    this.#element.hidden = false;
    this.#map.resize();
    if (!this.#hasBeenShown) this.#map.lookAt(this.#startArea, { isAnimated: false });
    this.#hasBeenShown = true;
    window.addEventListener("keydown", this.#onKey);
    this.#showAreas();
    if (!this.#loading) this.#goTo(this.#step);
  }

  hide(): void {
    window.removeEventListener("keydown", this.#onKey);
    this.#element.hidden = true;
  }

  showProblem(message: string): void {
    this.#notice.show(message);
  }

  showReplays(): void {
    this.#replays.dialog.open();
  }

  #createMap(view: HTMLElement): StreetMap {
    return new StreetMap(view, this.#startArea, this.#options.settings, {
      onPoint: (point) => this.#useTool(point),
      onHover: (point) => this.#hover(point),
      onFrameMoved: () => this.#showFramed(),
      onProblem: (message) => this.#notice.show(message),
      onPick: (ref) => this.#pickMarker(ref),
      onRemove: (ref) => this.#editor?.remove(ref),
      onMoveStart: () => this.#editor?.beginMove(),
      onMove: (ref, point) => this.#moveMarker(ref, point),
      onMoveEnd: () => this.#refresh(),
      onTurnStart: () => this.#editor?.turnStart(),
    });
  }

  #createFindStep(): FindStep {
    return new FindStep({
      onSearch: (query) => this.#options.api.searchPlaces(query),
      onPlace: (place) => {
        this.#searched = place;
        this.#map.flyToPlace(place);
      },
      onSize: (size) => {
        this.#map.frame.size = size;
        this.#showFramed();
      },
      onUseArea: () => this.#useArea(this.#map.frame.area),
      onOpenArea: ({ area, name }) => this.#openArea(area, name),
      onRenameArea: ({ area }, name) => this.#showAreas(({ areas }) => areas.name(area, name)),
      onRemoveArea: ({ area }) => this.#showAreas(({ areas }) => areas.forget(area)),
    }, this.#options.settings);
  }

  #createBuildStep(): BuildStep {
    return new BuildStep({
      onGame: (gameId) => {
        this.#race.choices.gameId = gameId;
        this.#refresh();
      },
      onOpenCourses: () => this.#openPage("courses"),
      onShape: (shape) => this.#editor?.setShape(shape),
      onTool: (tool) => this.#editor?.pickTool(tool),
      onUndo: () => this.#editor?.undo(),
      onClear: () => this.#editor?.clear(),
      onRemove: (ref) => this.#editor?.remove(ref),
      onReopen: (edgeId) => this.#editor?.toggleClosure(edgeId),
      onNext: () => this.#goTo("setup"),
      onTurnStart: () => this.#editor?.turnStart(),
    });
  }

  #createRaceTab(): RaceTab {
    return new RaceTab({
      storage: localStorage,
      scores: this.#options,
      ghosts: this.#options.ghosts,
      settings: this.#options.settings,
      sessionNow: () => this.#session,
      onChange: () => this.#refresh(),
      onOpenCar: () => this.#openPage("car"),
      onOpenPlayers: () => this.#openPage("players"),
      room: this.#options.room,
      player: this.#options.player,
      onDone: () => this.#closePage(),
      onRace: () => this.#play(),
    });
  }

  #createCoursesPage(): CoursesPage {
    return new CoursesPage({
      onPickCourse: (course) => void this.#load({ area: course.area, course, step: "build" }),
      onPickUnsaved: (session) => this.#work(this.#desk.resume(session), "build"),
      onNewCourse: () => this.#session && this.#work(this.#desk.start(this.#session), "build"),
      onRenameCourse: ({ id }, name) => this.#showAreas(({ store }) => this.#desk.noteRenamed(store.rename(id, name))),
      onRenameUnsaved: (session, name) => {
        session.typedName = name;
        this.#refresh();
      },
      onDeleteCourse: ({ id }) =>
        this.#showAreas(({ store }) => {
          store.remove(id);
          this.#desk.noteRemoved(id);
        }),
    }, () => this.#closePage());
  }

  #openPage(page: PageName): void {
    this.#page = page;
    this.#showPanel();
    this.#refresh();
  }

  #closePage(): void {
    this.#goTo(this.#step);
  }

  get #pageOpener(): PickRow | undefined {
    if (!this.#page) return undefined;
    if (this.#page === "car") return this.#race.step.car;
    return this.#page === "players" ? this.#race.step.players : this.#build.courses;
  }

  get #openedPage(): Page | undefined {
    return this.#page && { courses: this.#courses, car: this.#race.carPage, players: this.#race.playersPage }[this.#page];
  }

  #showPanel(): void {
    const steps: Record<StepName, Step> = { find: this.#find, build: this.#build, setup: this.#race.step };
    this.#element.dataset.step = this.#step;
    this.#element.classList.toggle("has-page", this.#page !== undefined);
    this.#panel.showStep(this.#step, this.#openedPage ?? steps[this.#step]);
  }

  #useArea(area: Area): void {
    const known = this.#options.areas.find(area);
    this.#openArea(known?.area ?? area, known?.name);
  }

  #openArea(area: Area, name?: string): void {
    const current = this.#session;
    const [begun] = this.#desk.unsavedIn(area);
    const latest = this.#options.areas.find(area)?.courses.find(({ isFree }) => !isFree);
    if (current && isSameArea(current.area, area)) this.#goTo("build");
    else if (begun) this.#work(this.#desk.resume(begun), "build");
    else void this.#load({ area: latest?.area ?? area, course: latest, name });
  }

  async #load(request: AreaRequest): Promise<void> {
    this.#notice.hide();
    const loaded = this.#desk.networkOf(request.area);
    if (loaded) return this.#open(request, loaded);
    this.#loading = request;
    this.#options.api.preload(request.area);
    this.#find.size = request.area.size;
    this.#map.showFrame();
    this.#map.frame.pin(request.area);
    this.#map.lookAt(request.area);
    this.#progress.start();
    this.#panel.showStep("find", this.#progress);
    this.#refresh();
    const network = await this.#loadNetwork(request.area).catch((error: unknown) => {
      if (this.#loading === request) this.#showLoadFailure(messageOf(error));
      return undefined;
    });
    if (network && this.#loading === request) this.#open(request, network);
  }

  async #loadNetwork(area: Area): Promise<RoadNetwork> {
    const network = buildRoadNetwork(await this.#options.api.loadStreets(area), area);
    if (network.edges.length === 0) throw new Error(text.loading.noStreets);
    return network;
  }

  #showLoadFailure(reason: string): void {
    this.#progress.fail(reason);
    this.#panel.setSign({ title: text.loading.failedTitle, detail: "", isAlarm: true });
  }

  #open({ area, course, step }: AreaRequest, network: RoadNetwork): void {
    const session = course ? this.#desk.open(course, network) : this.#desk.start({ area, network });
    const { lostPoints } = session;
    if (course && step) this.#race.choices.gameId = course.isFree ? "free" : "race";
    this.#work(session, step ?? "build");
    if (lostPoints > 0) this.#notice.show(fill(text.saved.lostPoints, { count: lostPoints }));
  }

  #work(session: CourseSession, step: StepName): void {
    const { area } = session;
    this.#endLoading();
    this.#map.frame.size = area.size;
    this.#find.size = area.size;
    void this.#loadWorld(session);
    rememberArea(localStorage, area);
    this.#goTo(step);
    this.#showAreas(({ areas }) => areas.remember(area));
    void this.#namer.nameOpened(session, this.#searched);
  }

  async #loadWorld(session: CourseSession): Promise<void> {
    const { api } = this.#options;
    this.#world = "loading";
    api.preload(session.area);
    const status = await Promise.all([api.loadScenery(session.area), api.loadTerrain(session.area)]).then(
      () => "ready" as const,
      () => "failed" as const,
    );
    if (session !== this.#session) return;
    this.#world = status;
    this.#refresh();
  }

  #endLoading(): void {
    this.#loading = undefined;
    this.#progress.stop();
    this.#map.frame.pin(undefined);
  }

  #cancelLoading(): void {
    this.#endLoading();
    this.#goTo("find");
  }

  #retryLoading(): void {
    if (this.#loading) void this.#load({ ...this.#loading });
  }

  #goTo(step: StepName): void {
    if (this.#loading) this.#endLoading();
    const cameFrom = this.#step;
    if (step === "setup" && cameFrom !== "setup") this.#keepWork();
    const opener = step === cameFrom ? this.#pageOpener : undefined;
    this.#step = step;
    this.#page = undefined;
    this.#showPanel();
    if (step === "find") {
      this.#showAreas();
      this.#map.showFrame();
      if (this.#session && cameFrom !== "find") this.#map.lookAt(this.#session.area);
    } else if (this.#session) this.#map.showStreets(this.#session.area, this.#session.network);
    this.#refresh();
    opener?.element.focus();
  }

  #refresh(): void {
    const session = this.#session;
    this.#panel.setReachable(session !== undefined);
    if (session) this.#showSession(session);
    this.#panel.setSign(this.#signMessage());
  }

  #showSession(session: CourseSession): void {
    this.#drawCourse(session);
    if (this.#step === "build") this.#showBuild(session);
    if (this.#step === "setup") this.#race.show(session, this.#world);
    if (this.#page === "courses") this.#showCourses(session);
    this.#hover(this.#hoverPoint);
    if (this.#world === "ready") this.#options.onPlan({ area: session.area, network: session.network, start: this.#race.startOf(session) });
  }

  #drawCourse(session: CourseSession): void {
    const { draft, plan, markers } = this.#race.editorOf(session);
    const { closedEdges, isFree } = draft;
    const start = this.#race.startOf(session);
    this.#map.drawCourse({
      markers,
      closedEdges,
      route: isFree ? undefined : plan.route,
      start: start && { pose: start, car: findCar(this.#race.choices.setup.carId) },
    });
  }

  #showBuild(session: CourseSession): void {
    const saved = this.#group?.courses ?? [];
    const drafts = this.#desk.unsavedIn(session.area).filter(({ savedId }) => savedId === undefined);
    this.#build.update({
      gameId: this.#race.choices.gameId,
      editor: this.#race.editorOf(session),
      start: this.#race.startOf(session),
      doublesBackOn: this.#race.needsCourse ? session.doublesBackOn : undefined,
      areaName: this.#group?.name,
      courseCount: saved.length + drafts.length,
    });
  }

  #showCourses(session: CourseSession): void {
    this.#courses.show({
      areaName: this.#group?.name,
      current: session,
      saved: this.#group?.courses ?? [],
      unsaved: this.#desk.unsavedIn(session.area),
      style: this.#race.choices.setup,
      units: this.#options.settings.units,
    });
  }

  #signMessage(): SignMessage {
    if (this.#loading) {
      const name = this.#loading.name ?? this.#loading.course?.name;
      const title = name ? fill(text.loading.openingTitle, { name }) : text.loading.title;
      return { title, detail: "" };
    }
    if (this.#openedPage) return this.#openedPage.sign;
    if (this.#step === "find" || !this.#session) return { title: text.find.title, detail: text.find.subtitle };
    const { name, pitch } = this.#race.choices.game;
    if (this.#step === "build") return this.#race.needsCourse ? this.#session.sign : { title: name, detail: pitch };
    try {
      return this.#race.signFor(this.#session);
    } catch (error) {
      this.#notice.show(messageOf(error));
      return { title: name, detail: pitch };
    }
  }

  #useTool(point: Point): void {
    const editor = this.#editor;
    if (this.#step !== "build" || this.#page || !this.#session || !editor) return;
    const hit = this.#session.snap(point, this.#snapDistance);
    if (!hit) return this.#notice.showBriefly(text.build.noStreetNearby);
    const { anchor, street } = hit;
    if (editor.tool === "erase") return editor.toggleClosure(anchor.edgeId);
    if (editor.draft.closedEdges.has(anchor.edgeId)) {
      return this.#notice.showBriefly(fill(text.build.streetIsClosed, { street }));
    }
    this.#hoverPoint = undefined;
    editor.place(anchor, settings.insertOnRoutePx * this.#map.metresPerPixel);
  }

  #hover(point: Point | undefined): void {
    this.#hoverPoint = point;
    const hit = point && this.#step !== "find" ? this.#session?.snap(point, this.#snapDistance) : undefined;
    const editor = this.#editor;
    if (!hit || !editor) return this.#map.clearHighlight();
    const { tool, draft } = editor;
    const { anchor, edge, street } = hit;
    const isErasing = this.#step === "build" && tool === "erase";
    const isClosed = draft.closedEdges.has(edge.id);
    const eraseLabel = isClosed ? text.build.reopen : text.build.closeStreet;
    this.#map.highlight(edge, anchor, isErasing ? fill(eraseLabel, { street }) : street, isErasing && !isClosed);
  }

  #moveMarker(ref: MarkerRef, point: Point): void {
    const hit = this.#session?.snap(point, settings.maxSnapM);
    if (!hit || this.#editor?.draft.closedEdges.has(hit.edge.id)) return;
    this.#editor?.move(ref, hit.anchor);
    this.#hover(point);
  }

  #pickMarker(ref: MarkerRef): void {
    const editor = this.#editor;
    if (this.#step === "build" && editor?.tool === "erase") editor.remove(ref);
  }

  get #snapDistance(): number {
    return Math.min(settings.maxSnapM, settings.snapPx * this.#map.metresPerPixel);
  }

  #keepWork(): SavedCourse | undefined {
    const session = this.#session;
    if (!session) return undefined;
    this.#store(() => this.#keepRunPlace(session));
    if (!session.editor.plan.route) return undefined;
    const saved = this.#store(() => session.save(this.#options.store, this.#race.choices.setup));
    this.#showAreas();
    return saved;
  }

  #keepRunPlace({ area, runPlace }: CourseSession): void {
    if (runPlace) this.#runPlaces.remember(runPlace);
    else if (!this.#race.needsCourse) this.#runPlaces.forget(area);
  }

  #store<T>(save: () => T): T | undefined {
    try {
      return save();
    } catch (error) {
      this.#notice.show(fill(text.notice.notSaved, { reason: messageOf(error) }));
      return undefined;
    }
  }

  #play(): void {
    const session = this.#session;
    if (!session) return;
    this.#notice.hide();
    if (this.#world === "failed") void this.#loadWorld(session);
    const { gameId } = this.#race.choices;
    const courseId = this.#keepWork()?.id;
    if (gameId === "race") this.#raceCourse(session, courseId);
    else this.#options.runs[gameId](this.#race.runChoice(session));
  }

  #raceCourse(session: CourseSession, courseId: string | undefined): void {
    const { route } = session.editor.plan;
    if (!route) return;
    const { area, network, name, editor } = session;
    const { setup } = this.#race.choices;
    this.#options.onRace({ area, network, draft: editor.raced, route, rules: editor.rules, setup, courseId, courseName: name });
  }

  #showAreas(change: (options: MapScreenOptions) => unknown = () => undefined): void {
    try {
      change(this.#options);
    } catch (error) {
      this.#notice.show(messageOf(error));
    }
    this.#group = this.#session && this.#options.areas.find(this.#session.area);
    this.#listAreas();
    this.#showFramed();
    this.#refresh();
  }

  #listAreas(): void {
    try {
      const groups = this.#options.areas.groups();
      this.#find.areas.show(groups.map((group) => ({ ...group, unsaved: this.#desk.unsavedIn(group.area).length })));
      if (this.#step === "find") void this.#namer.nameListed(groups);
    } catch (error) {
      this.#find.areas.showProblem(messageOf(error));
    }
  }

  #showFramed(): void {
    if (this.#step === "find") this.#find.framed = this.#options.areas.find(this.#map.frame.area);
  }

  readonly #onKey = (event: KeyboardEvent): void => {
    const editor = this.#editor;
    if (this.#loading || !editor || this.#settings.isOpen || this.#replays.dialog.isOpen) return;
    if (event.target instanceof Element && event.target.matches(TYPING_TARGETS)) return;
    if (this.#page && event.key === "Escape") return this.#closePage();
    if (this.#step !== "build" || this.#page) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && key === "z" && !event.shiftKey) {
      event.preventDefault();
      return editor.undo();
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tool = TOOL_KEYS.get(key);
    if (tool) editor.pickTool(tool);
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
