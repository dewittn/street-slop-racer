import { Map as MapLibreMap, NavigationControl, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import text from "../../../config/text/map.json";
import type { SettingsStore } from "../../settings/settings-store";
import type { Route } from "../../course/types";
import { boundsOf, Projection, type Area, type LatLon, type Point } from "../../geo/projection";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { AreaFrame } from "./area-frame";
import type { PlacedMarker } from "./course-editor";
import { CourseMarkers, type MarkerHandlers } from "./course-markers";
import {
  ARROW_IMAGE,
  EMPTY,
  MapShapes,
  SOURCES,
  courseLayers,
  drawArrow,
  isStreetLabel,
  pixelsPerMetre,
  plainStyle,
  tintBaseStyle,
  type BaseStyle,
  type MapColors,
  type SourceName,
} from "./map-layers";
import settings from "../../../config/map.json";
import { StartCar, type StartView } from "./start-car";
import { StreetBlade } from "./street-blade";

export type StreetMapHandlers = MarkerHandlers & {
  onPoint: (point: Point) => void;
  onHover: (point: Point | undefined) => void;
  onFrameMoved: () => void;
  onProblem: (message: string) => void;
  onTurnStart: () => void;
};
export type CourseView = { markers: PlacedMarker[]; closedEdges: Set<number>; route?: Route; start?: StartView };

type Ground = { area: Area; network: RoadNetwork; projection: Projection; shapes: MapShapes };

const WORKER_URL = "/vendor/maplibre-gl-worker.mjs";
const COLOR_VARIABLES: Record<keyof MapColors, string> = {
  land: "--map-land",
  park: "--map-park",
  water: "--map-water",
  building: "--map-building",
  street: "--map-street",
  asphalt: "--color-asphalt",
  white: "--color-sign-white",
  yellow: "--color-lane-yellow",
  orange: "--color-detour-orange",
  green: "--color-sign-green-bright",
};

export class StreetMap {
  readonly frame: AreaFrame;
  readonly #map: MapLibreMap;
  readonly #container: HTMLElement;
  readonly #handlers: StreetMapHandlers;
  readonly #colors: MapColors;
  readonly #markers: CourseMarkers;
  readonly #startCar: StartCar;
  readonly #blade = new StreetBlade();
  readonly #data = new Map<SourceName, GeoJSON.FeatureCollection>(SOURCES.map((name) => [name, EMPTY]));
  #ground?: Ground;
  #isBuilding = false;
  #areLayersReady = false;
  #hasReportedTiles = false;

  constructor(container: HTMLElement, startArea: Area, settings: SettingsStore, handlers: StreetMapHandlers) {
    setWorkerUrl(WORKER_URL);
    this.#container = container;
    this.#handlers = handlers;
    this.#colors = readColors(container);
    this.#map = new MapLibreMap({
      container,
      center: [startArea.lon, startArea.lat],
      zoom: 14,
      attributionControl: { compact: false, customAttribution: text.attribution },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
    });
    this.#map.touchZoomRotate.disableRotation();
    this.#map.keyboard.disableRotation();
    this.#map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    this.#markers = new CourseMarkers(this.#map, handlers);
    this.#startCar = new StartCar(this.#map, handlers.onTurnStart);
    this.frame = new AreaFrame(this.#map, startArea.size, settings);
    container.append(this.frame.element, this.#blade.element);
    this.#listen();
    void this.#loadStyle();
  }

  get metresPerPixel(): number {
    return 1 / pixelsPerMetre(this.#map.getCenter().lat, this.#map.getZoom());
  }

  resize(): void {
    this.#map.resize();
  }

  lookAt(area: Area, { isAnimated = true } = {}): void {
    const view = { center: [area.lon, area.lat] as [number, number], zoom: this.frame.zoomToFit(area) };
    if (isAnimated) this.#map.flyTo({ ...view, maxDuration: settings.longestFlightMs });
    else this.#map.jumpTo(view);
  }

  flyToPlace({ lat, lon }: LatLon): void {
    this.#map.flyTo({ center: [lon, lat], zoom: this.frame.zoomToFit({ ...this.frame.area, lat, lon }) });
  }

  showFrame(): void {
    this.#isBuilding = false;
    this.#map.doubleClickZoom.enable();
    this.#applyMode();
  }

  showStreets(area: Area, network: RoadNetwork): void {
    if (this.#isBuilding && this.#ground?.network === network) return;
    if (this.#ground?.network !== network) {
      const shapes = new MapShapes(area);
      this.#ground = { area, network, projection: new Projection(area), shapes };
      this.#setData("mask", shapes.mask());
      this.#setData("streets", shapes.streets(network));
    }
    this.#isBuilding = true;
    this.#map.doubleClickZoom.disable();
    this.#applyMode();
    const { west, south, east, north } = boundsOf(area);
    this.#map.fitBounds([west, south, east, north], { padding: settings.courseFitPaddingPx, maxDuration: settings.longestFlightMs });
  }

  drawCourse({ markers, closedEdges, route, start }: CourseView): void {
    if (!this.#ground) return;
    const { shapes, network, projection } = this.#ground;
    this.#setData("closures", shapes.closures(network, closedEdges));
    this.#setData("route", shapes.route(route));
    this.#markers.draw(markers, network, projection);
    this.#startCar.draw(start, network, projection);
  }

  highlight(edge: RoadEdge, at: Point, label: string, isClosure: boolean): void {
    if (!this.#ground) return;
    const { lat, lon } = this.#ground.projection.toLatLon(at);
    this.#setData("hover", this.#ground.shapes.street(edge, isClosure ? this.#colors.orange : this.#colors.green));
    this.#blade.show(label, this.#map.project([lon, lat]), isClosure);
  }

  clearHighlight(): void {
    this.#blade.hide();
    this.#setData("hover", EMPTY);
  }

  #listen(): void {
    this.#map.on("click", (event) => this.#withGround(event, this.#handlers.onPoint));
    this.#map.on("mousemove", (event) => this.#withGround(event, this.#handlers.onHover));
    this.#map.on("mouseout", () => this.#handlers.onHover(undefined));
    this.#map.on("movestart", () => this.#handlers.onHover(undefined));
    this.#map.on("moveend", () => this.#handlers.onFrameMoved());
    this.#map.on("error", () => this.#reportTiles());
    this.#map.on("style.load", () => this.#addLayers());
  }

  #withGround(event: MapMouseEvent, handle: (point: Point) => void): void {
    if (!this.#isBuilding || !this.#ground) return;
    const { lat, lng } = event.lngLat;
    handle(this.#ground.projection.toLocal({ lat, lon: lng }));
  }

  async #loadStyle(): Promise<void> {
    try {
      const response = await fetch(settings.styleUrl);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.#map.setStyle(tintBaseStyle((await response.json()) as BaseStyle, this.#colors));
    } catch {
      this.#hasReportedTiles = true;
      this.#handlers.onProblem(text.notice.mapFailed);
      this.#map.setStyle(plainStyle(this.#colors));
    }
  }

  #reportTiles(): void {
    if (this.#hasReportedTiles) return;
    this.#hasReportedTiles = true;
    this.#handlers.onProblem(text.notice.tilesFailed);
  }

  #addLayers(): void {
    this.#map.addImage(ARROW_IMAGE, drawArrow(this.#colors.asphalt), { pixelRatio: 1 });
    for (const [name, data] of this.#data) this.#map.addSource(name, { type: "geojson", data });
    for (const layer of courseLayers(this.#colors)) this.#map.addLayer(layer);
    this.#areLayersReady = true;
    this.#applyMode();
  }

  #setData(name: SourceName, data: GeoJSON.FeatureCollection): void {
    if (this.#data.get(name) === data) return;
    this.#data.set(name, data);
    if (this.#areLayersReady) this.#map.getSource<GeoJSONSource>(name)?.setData(data);
  }

  #applyMode(): void {
    this.#container.classList.toggle("is-building", this.#isBuilding);
    this.frame.element.hidden = this.#isBuilding;
    if (!this.#isBuilding) this.clearHighlight();
    if (!this.#areLayersReady) return;
    for (const { id } of courseLayers(this.#colors)) this.#setVisible(id, this.#isBuilding);
    for (const { id } of this.#map.getStyle().layers) if (isStreetLabel(id)) this.#setVisible(id, !this.#isBuilding);
  }

  #setVisible(layerId: string, isVisible: boolean): void {
    this.#map.setLayoutProperty(layerId, "visibility", isVisible ? "visible" : "none");
  }
}

function readColors(element: HTMLElement): MapColors {
  const style = getComputedStyle(element);
  const read = ([name, variable]: [string, string]) => [name, style.getPropertyValue(variable).trim()];
  return Object.fromEntries(Object.entries(COLOR_VARIABLES).map(read)) as MapColors;
}
