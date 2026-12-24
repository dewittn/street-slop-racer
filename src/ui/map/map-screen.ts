import "maplibre-gl/dist/maplibre-gl.css";
import "../../styles/map.css";
import text from "../../../config/text/map.json";
import type { AreaBook, AreaGroup } from "../../course/area-book";
import type { CourseStore, SavedCourse } from "../../course/course-store";
import { derbySetup } from "../../course/derby";
import type { DerbyScores } from "../../course/derby-scores";
import type { RushScores } from "../../course/rush-scores";
import { isSameArea } from "../../course/same-area";
import type { RaceRequest, RunChoice } from "../../course/types";
import type { Area, Point } from "../../geo/projection";
import type { SettingsStore } from "../../settings/settings-store";
import { findCar } from "../../sim/cars";
import type { Place, WorldApi } from "../../world/api";
import { buildRoadNetwork, type RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import { AreaNamer } from "./area-namer";
import { BuildStep } from "./build-step";
import type { MarkerRef, Tool } from "./course-editor";
import { CourseDesk } from "./course-desk";
import type { CourseSession } from "./course-session";
import { FindStep } from "./find-step";
import { GuidePanel, type SignMessage, type StepName } from "./guide-panel";
import { readLastArea, rememberArea } from "./last-area";
import { LoadProgress } from "./load-progress";
import settings from "../../../config/map.json";
import { Notice } from "./notice";
import type { RunBests } from "./run-cards";
import { SetupStep, type WorldStatus } from "./setup-step";
import { StreetMap } from "./street-map";

export type MapScreenOptions = {
  api: WorldApi;
  store: CourseStore;
  areas: AreaBook;
  rushScores: RushScores;
  derbyScores: DerbyScores;
  settings: SettingsStore;
  onRace: (request: RaceRequest) => void;
  onRush: (choice: RunChoice) => void;
  onDerby: (choice: RunChoice) => void;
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
  readonly #setup: SetupStep;
  readonly #startArea = readLastArea(localStorage);
  #step: StepName = "find";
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
    this.#desk = new CourseDesk(options.settings, () => this.#refresh());
    this.#namer = new AreaNamer({ ...options, onNamed: () => this.#showAreas(), onProblem: (message) => this.#notice.show(message) });
    this.#panel = new GuidePanel((step) => this.#goTo(step));
    this.#progress = new LoadProgress({ onCancel: () => this.#cancelLoading(), onRetry: () => this.#retryLoading() });
    this.#find = this.#createFindStep();
    this.#build = this.#createBuildStep();
    this.#setup = this.#createSetupStep();
    const view = el("div", { class: "map-view" });
    const mapArea = el("main", { class: "map-area", attributes: { "aria-label": text.mapLabel } }, [view, this.#notice.element]);
    this.#element = el("div", { class: "map-screen", attributes: { hidden: "" } }, [this.#panel.element, mapArea]);
    root.append(this.#element);
    this.#map = this.#createMap(view);
    this.#find.size = this.#startArea.size;
    options.settings.onChange(() => {
      this.#refresh();
      this.#showAreas();
    });
  }

  get #session(): CourseSession | undefined {
    return this.#desk.current;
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

  #createMap(view: HTMLElement): StreetMap {
    return new StreetMap(view, this.#startArea, this.#options.settings, {
      onPoint: (point) => this.#useTool(point),
      onHover: (point) => this.#hover(point),
      onFrameMoved: () => this.#showFramed(),
      onProblem: (message) => this.#notice.show(message),
      onPick: (ref) => this.#pickMarker(ref),
      onRemove: (ref) => this.#session?.editor.remove(ref),
      onMoveStart: () => this.#session?.editor.beginMove(),
      onMove: (ref, point) => this.#moveMarker(ref, point),
      onMoveEnd: () => this.#refresh(),
      onTurnStart: () => this.#session?.editor.turnStart(),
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
      onOpen: (course) => void this.#load({ area: course.area, course }),
      onRename: ({ id }, name) => this.#showAreas(({ store }) => this.#desk.noteRenamed(store.rename(id, name))),
      onDelete: ({ id }) =>
        this.#showAreas(({ store }) => {
          store.remove(id);
          this.#desk.noteRemoved(id);
        }),
    }, this.#options.settings);
  }

  #createBuildStep(): BuildStep {
    return new BuildStep({
      onPickCourse: (course) => void this.#load({ area: course.area, course, step: "build" }),
      onPickUnsaved: (session) => this.#work(this.#desk.resume(session), "build"),
      onNewCourse: () => this.#session && this.#work(this.#desk.start(this.#session), "build"),
      onShape: (shape) => this.#session?.editor.setShape(shape),
      onLaps: (laps) => this.#session?.editor.setLaps(laps),
      onTool: (tool) => this.#session?.editor.pickTool(tool),
      onUndo: () => this.#session?.editor.undo(),
      onClear: () => this.#session?.editor.clear(),
      onRemove: (ref) => this.#session?.editor.remove(ref),
      onReopen: (edgeId) => this.#session?.editor.toggleClosure(edgeId),
      onNext: () => this.#goTo("setup"),
      onDrive: () => this.#race(),
      onTurnStart: () => this.#session?.editor.turnStart(),
      onRush: () => this.#playRun(this.#options.onRush),
      onDerby: () => this.#playRun(this.#options.onDerby),
      onRunSetup: () => this.#goTo("setup"),
    });
  }

  #createSetupStep(): SetupStep {
    const change = (apply: (session: CourseSession) => void) => {
      if (!this.#session) return;
      apply(this.#session);
      this.#refresh();
    };
    return new SetupStep({
      onName: (name) => change((session) => { session.typedName = name; }),
      onSetup: (changes) => change((session) => { session.setup = { ...session.setup, ...changes }; }),
      onLaps: (laps) => this.#session?.editor.setLaps(laps),
      onUsesStops: (usesStops) => this.#session?.editor.setUsesStops(usesStops),
      onSave: () => {
        this.#saveCourse();
        this.#refresh();
      },
      onRace: () => this.#race(),
      onTurnStart: () => this.#session?.editor.turnStart(),
      onRush: () => this.#playRun(this.#options.onRush),
      onDerby: () => this.#playRun(this.#options.onDerby),
    }, this.#options.settings);
  }

  #useArea(area: Area): void {
    const known = this.#options.areas.find(area);
    this.#openArea(known?.area ?? area, known?.name);
  }

  #openArea(area: Area, name?: string): void {
    const current = this.#session;
    const [begun] = this.#desk.unsavedIn(area);
    if (current && isSameArea(current.area, area)) this.#goTo("build");
    else if (begun) this.#work(this.#desk.resume(begun), "build");
    else void this.#load({ area, name });
  }

  async #load(request: AreaRequest): Promise<void> {
    this.#notice.hide();
    const loaded = this.#desk.networkOf(request.area);
    if (loaded) return this.#open(request, loaded);
    this.#loading = request;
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
    const { lostPoints, editor } = session;
    this.#work(session, step ?? (course && editor.plan.route ? "setup" : "build"));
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
    this.#step = step;
    this.#element.dataset.step = step;
    this.#panel.showStep(step, { find: this.#find, build: this.#build, setup: this.#setup }[step]);
    if (step === "find") {
      this.#showAreas();
      this.#map.showFrame();
      if (this.#session && cameFrom !== "find") this.#map.lookAt(this.#session.area);
    } else if (this.#session) this.#map.showStreets(this.#session.area, this.#session.network);
    this.#refresh();
  }

  #refresh(): void {
    const session = this.#session;
    this.#panel.setSign(this.#signMessage());
    this.#panel.setReachable(session !== undefined);
    if (!session) return;
    const { editor, setup, typedName, defaultName, problem, isSaved } = session;
    const { draft, plan, markers, start } = editor;
    const { closedEdges, isFree } = draft;
    this.#map.drawCourse({ markers, closedEdges, route: isFree ? undefined : plan.route, start: start && { pose: start, car: findCar(setup.carId) } });
    this.#build.update(editor, session.doublesBackOn);
    this.#build.courses.update({
      areaName: this.#group?.name,
      current: session,
      saved: this.#group?.courses ?? [],
      unsaved: this.#desk.unsavedIn(session.area),
      units: this.#options.settings.units,
    });
    this.#build.runs.update(setup, this.#runBests(session));
    this.#setup.update({ setup, draft, start, network: session.network, typedName, defaultName, problem, world: this.#world, isSaved });
    this.#hover(this.#hoverPoint);
  }

  #signMessage(): SignMessage {
    if (this.#loading) {
      const name = this.#loading.course?.name ?? this.#loading.name;
      const title = name ? fill(text.loading.openingTitle, { name }) : text.loading.title;
      return { title, detail: "" };
    }
    if (this.#step === "find" || !this.#session) return { title: text.find.title, detail: text.find.subtitle };
    const isBlocked = this.#step === "setup" && this.#session.problem !== undefined;
    return isBlocked ? text.setup.notReady : this.#session.sign;
  }

  #useTool(point: Point): void {
    if (this.#step !== "build" || !this.#session) return;
    const { editor } = this.#session;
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
    if (!hit || !this.#session) return this.#map.clearHighlight();
    const { tool, draft } = this.#session.editor;
    const { anchor, edge, street } = hit;
    const isErasing = this.#step === "build" && tool === "erase";
    const isClosed = draft.closedEdges.has(edge.id);
    const eraseLabel = isClosed ? text.build.reopen : text.build.closeStreet;
    this.#map.highlight(edge, anchor, isErasing ? fill(eraseLabel, { street }) : street, isErasing && !isClosed);
  }

  #moveMarker(ref: MarkerRef, point: Point): void {
    const hit = this.#session?.snap(point, settings.maxSnapM);
    if (!hit || this.#session?.editor.draft.closedEdges.has(hit.edge.id)) return;
    this.#session?.editor.move(ref, hit.anchor);
    this.#hover(point);
  }

  #pickMarker(ref: MarkerRef): void {
    const editor = this.#session?.editor;
    if (this.#step === "build" && editor?.tool === "erase") editor.remove(ref);
  }

  get #snapDistance(): number {
    return Math.min(settings.maxSnapM, settings.snapPx * this.#map.metresPerPixel);
  }

  #saveCourse(): SavedCourse | undefined {
    try {
      const saved = this.#session?.save(this.#options.store);
      this.#showAreas();
      return saved;
    } catch (error) {
      this.#notice.show(fill(text.notice.notSaved, { reason: messageOf(error) }));
      return undefined;
    }
  }

  #race(): void {
    const session = this.#session;
    const route = session?.editor.plan.route;
    if (!session || !route) return;
    this.#notice.hide();
    if (this.#world === "failed") void this.#loadWorld(session);
    const { area, network, setup, name, editor } = session;
    const courseId = this.#saveCourse()?.id;
    this.#refresh();
    this.#options.onRace({ area, network, draft: editor.raced, route, rules: editor.rules, setup, courseId, courseName: name });
  }

  #playRun(play: (choice: RunChoice) => void): void {
    const session = this.#session;
    if (!session) return;
    this.#notice.hide();
    if (this.#world === "failed") void this.#loadWorld(session);
    const { area, network, setup, editor } = session;
    const { closedEdges, start, startHeading } = editor.draft;
    play({ area, network, setup, closedEdges, start, startHeading });
  }

  #runBests({ area, setup }: CourseSession): RunBests {
    const { rushScores, derbyScores } = this.#options;
    try {
      return { rush: rushScores.best(area, setup), derby: derbyScores.best(area, derbySetup(setup)) };
    } catch (error) {
      this.#notice.show(messageOf(error));
      return {};
    }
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
    const editor = this.#session?.editor;
    if (this.#step !== "build" || this.#loading || !editor) return;
    if (event.target instanceof Element && event.target.matches(TYPING_TARGETS)) return;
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
