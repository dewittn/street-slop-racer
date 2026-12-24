import settings from "../../../config/big-map.json";
import text from "../../../config/text/big-map.json";
import type { Route } from "../../course/types";
import type { Box } from "../../geo/polygon";
import { distance, type Polyline } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import { MapInput, type MapAction, type MapDevice } from "../../input/map-input";
import type { Trip } from "../../navigation/trip";
import type { SettingsStore } from "../../settings/settings-store";
import type { RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { el } from "../dom";
import { signFont } from "../hud/map-signs";
import { FreeSpace } from "./free-space";
import { GoalPanel, goalFor, type Goal } from "./goal-panel";
import { MapControls } from "./map-controls";
import { MapGround } from "./map-ground";
import { blockMarks, collectMarks, gatesAhead, placeTags } from "./map-marks";
import { MapPainter } from "./map-painter";
import { readMapColours, type MapColours } from "./map-colours";
import { MapView } from "./map-view";
import { layOutNames } from "./name-layout";
import { joinNamedStreets, type NameRun } from "./name-runs";
import { StreetSheet } from "./street-sheet";

type Options = {
  root: HTMLElement;
  city: City;
  route: Route;
  closedEdges: ReadonlySet<number>;
  race: RaceView;
  trip: Trip;
  settings: SettingsStore;
  isLive?: boolean;
  onClose: () => void;
};
type Drawn = { colours: MapColours; ground: MapGround; streets: StreetSheet; names: readonly NameRun[] };

const { buttonStep, keyPanPx, keyZoomPerSecond } = settings.view;
const { haloPx, way: { arrowEveryPx } } = settings.marks;

export class BigMap {
  readonly #options: Options;
  readonly #canvas = el("canvas", { class: "big-map__canvas" });
  readonly #context = this.#canvas.getContext("2d", { alpha: false })!;
  readonly #goal = new GoalPanel(() => this.#act("clear"));
  readonly #controls: MapControls;
  readonly #element: HTMLElement;
  readonly #view: MapView;
  #drawn?: Drawn;
  #input?: MapInput;
  #device: MapDevice = "keyboard";
  #isFromDriving = false;
  #isStale = false;
  #ratio = 1;

  constructor(options: Options) {
    this.#options = options;
    this.#view = new MapView(options.city.half);
    this.#controls = new MapControls({
      onClose: options.onClose,
      onZoomIn: () => this.#zoom(buttonStep),
      onZoomOut: () => this.#zoom(1 / buttonStep),
      onCentre: () => this.#act("centre"),
    });
    this.#element = el("div", { class: "big-map", attributes: { role: "dialog", "aria-label": text.title, tabindex: "-1" } }, [this.#canvas, this.#goal.element, ...this.#controls.elements]);
  }

  get isOpen(): boolean {
    return this.#input !== undefined;
  }

  open(device: MapDevice, isFromDriving: boolean): void {
    const { root, route, race, trip } = this.#options;
    root.append(this.#element);
    this.#element.focus();
    this.#isFromDriving = isFromDriving;
    this.#device = device;
    this.#input = new MapInput(this.#canvas, device, {
      onAction: (action) => this.#act(action),
      onDrag: (right, down) => this.#change(() => this.#view.panBy(-right, -down)),
      onZoom: (factor, at) => this.#zoom(factor, at),
      onTap: (at) => this.#pick(at),
    });
    trip.plan(race.player);
    this.#fit();
    this.#view.openAt(race.player.vehicle, trip.destination ? [trip.destination] : gatesAhead(route, race.player).map(({ gate }) => gate));
    this.#showPanels();
    this.#draw();
  }

  close(): void {
    this.#input?.dispose();
    this.#input = undefined;
    this.#element.remove();
    this.#canvas.width = this.#canvas.height = 0;
  }

  frame(dt: number): void {
    if (!this.#input) return;
    const { right, down, zoom } = this.#input.read();
    if (right || down) this.#change(() => this.#view.panBy(right * keyPanPx * dt, down * keyPanPx * dt));
    if (zoom) this.#zoom(Math.exp(zoom * keyZoomPerSecond * dt));
    if (this.#input && this.#input.device !== this.#device) {
      this.#device = this.#input.device;
      this.#showPanels();
    }
    if (this.isOpen && (this.#fit() || this.#isStale || this.#options.isLive)) this.#draw();
  }

  #act(action: MapAction): void {
    const { race, trip, onClose } = this.#options;
    const actions: Record<MapAction, () => void> = {
      pick: () => this.#pick({ x: this.#view.size.width / 2, z: this.#view.size.height / 2 }),
      centre: () => this.#change(() => this.#view.centreOn(race.player.vehicle)),
      clear: () => trip.clear(),
      close: onClose,
    };
    actions[action]();
    if (action === "clear") this.#showPanels();
  }

  #pick(at: Point): void {
    const { route, race, trip, settings: { units } } = this.#options;
    if (!route.isFree) return;
    const isFound = trip.headTo(this.#view.toWorld(at), race.player);
    this.#showPanels();
    if (!isFound) this.#goal.show({ note: text.goal.noStreet, canClear: trip.destination !== undefined }, units);
  }

  #zoom(factor: number, at?: Point): void {
    this.#change(() => this.#view.zoomBy(factor, at));
  }

  #change(move: () => void): void {
    move();
    this.#isStale = true;
  }

  #showPanels(): void {
    const { route, race, trip, settings: { units } } = this.#options;
    const goal: Goal | undefined = goalFor(route, race.player, trip, this.#device);
    this.#goal.show(goal, units);
    this.#controls.show(this.#device, { isFromDriving: this.#isFromDriving, canClear: goal?.canClear ?? false });
    this.#isStale = true;
  }

  #fit(): boolean {
    const { clientWidth: width, clientHeight: height } = this.#element;
    const ratio = Math.min(settings.view.mostPixelRatio, window.devicePixelRatio || 1);
    const { size } = this.#view;
    if (size.width === width && size.height === height && this.#ratio === ratio && this.#canvas.width > 0) return false;
    this.#view.size = { width, height };
    this.#ratio = ratio;
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    return true;
  }

  #boxOf(panel: HTMLElement): Box {
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    return { minX: left, maxX: right, minZ: top, maxZ: bottom };
  }

  #prepare(): Drawn {
    const { city, closedEdges } = this.#options;
    const colours = readMapColours(this.#element);
    return {
      colours,
      ground: new MapGround(city, colours.ground),
      streets: new StreetSheet(city.network.edges, closedEdges, colours.streets),
      names: joinNamedStreets(city.network),
    };
  }

  #draw(): void {
    this.#drawn ??= this.#prepare();
    this.#isStale = false;
    const { ground, streets, colours } = this.#drawn;
    const context = this.#context;
    const { size, scale, centre, box } = this.#view;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = colours.beyond;
    context.fillRect(0, 0, this.#canvas.width, this.#canvas.height);
    const zoom = scale * this.#ratio;
    context.setTransform(zoom, 0, 0, zoom, (size.width / 2 - centre.x * scale) * this.#ratio, (size.height / 2 - centre.z * scale) * this.#ratio);
    ground.draw(context, 1 / scale);
    streets.draw(context, box, scale);
    context.setTransform(this.#ratio, 0, 0, this.#ratio, 0, 0);
    this.#drawJourney(this.#drawn);
  }

  #drawJourney({ colours, names }: Drawn): void {
    const { route, race, trip } = this.#options;
    const view = this.#view;
    const context = this.#context;
    const painter = new MapPainter(context, colours.ink);
    const measure = (words: string, fontPx: number) => {
      context.font = signFont(fontPx);
      return context.measureText(words).width;
    };
    const way = route.isOpen ? trip.way : route.line;
    if (way) {
      painter.way(way.points.map((point) => view.toScreen(point)));
      painter.wayArrows(arrowsAlong(way, view));
    }
    if (trip.isOffCourse && trip.way) painter.way(trip.way.points.map((point) => view.toScreen(point)), "back");
    const { vehicle, nextGate } = race.player;
    const car = view.toScreen(vehicle);
    const space = new FreeSpace();
    for (const panel of [this.#goal.element, ...this.#controls.elements]) space.blockBox(this.#boxOf(panel));
    const marks = collectMarks({ route, race, destination: trip.destination }, view);
    blockMarks(marks, car, space);
    const tags = placeTags(marks.tags, view, space, measure);
    const wanted = route.isRush ? (route.gates.at(nextGate)?.corner?.streets ?? []) : [];
    painter.names(layOutNames(names, { view, space, wanted, measure }));
    painter.marks(marks, tags);
    painter.car({ ...car, heading: vehicle.heading });
    const middle = { x: view.size.width / 2, z: view.size.height / 2 };
    const isAiming = route.isFree && this.#device === "gamepad" && distance(car, middle) > haloPx;
    if (isAiming) painter.aim(middle);
  }
}

function arrowsAlong(way: Polyline, view: MapView): (Point & { angle: number })[] {
  const stepM = 2 ** Math.ceil(Math.log2(arrowEveryPx / view.scale));
  const count = Math.floor(way.length / stepM);
  const { width, height } = view.size;
  return Array.from({ length: count }, (_, i) => way.at((i + 0.5) * stepM))
    .map((pose) => ({ ...view.toScreen(pose), angle: Math.atan2(pose.dirZ, pose.dirX) }))
    .filter(({ x, z }) => x > 0 && x < width && z > 0 && z < height);
}
