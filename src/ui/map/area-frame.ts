import type { Map as MapLibreMap } from "maplibre-gl";
import type { Area } from "../../geo/projection";
import type { SettingsStore } from "../../settings/settings-store";
import { formatDistance } from "../../settings/units";
import { el } from "../dom";
import settings from "../../../config/map.json";
import { pixelsPerMetre, zoomForPixelsPerMetre } from "./map-layers";

const COORDINATE_DECIMALS = 5;
const { frame: LIMITS } = settings;

export class AreaFrame {
  readonly element = el("div", { class: "area-frame", attributes: { "aria-hidden": "true" } });
  readonly #label = el("span", { class: "area-frame__label" });
  readonly #map: MapLibreMap;
  readonly #settings: SettingsStore;
  #size: number;
  #pinned?: Area;

  constructor(map: MapLibreMap, size: number, settings: SettingsStore) {
    this.#map = map;
    this.#settings = settings;
    this.#size = size;
    this.element.append(this.#label);
    map.on("move", () => this.#draw());
    map.on("resize", () => this.#draw());
    settings.onChange(() => this.#draw());
    this.#draw();
  }

  get area(): Area {
    const { lat, lng } = this.#map.getCenter().wrap();
    return { lat: roundCoordinate(lat), lon: roundCoordinate(lng), size: this.#size };
  }

  set size(size: number) {
    this.#size = size;
    this.#keepInView();
    this.#draw();
  }

  pin(area: Area | undefined): void {
    this.#pinned = area;
    this.#draw();
  }

  zoomToFit(area: Area, share = LIMITS.comfortable): number {
    return zoomForPixelsPerMetre(area.lat, (this.#viewportPx * share) / area.size);
  }

  get #viewportPx(): number {
    const { clientWidth, clientHeight } = this.#map.getContainer();
    return Math.max(1, Math.min(clientWidth, clientHeight));
  }

  #keepInView(): void {
    const { area } = this;
    const share = (area.size * pixelsPerMetre(area.lat, this.#map.getZoom())) / this.#viewportPx;
    const wanted = Math.min(LIMITS.largest, Math.max(LIMITS.smallest, share));
    if (wanted !== share) this.#map.jumpTo({ zoom: this.zoomToFit(area, wanted) });
  }

  #draw(): void {
    const area = this.#pinned ?? this.area;
    const px = area.size * pixelsPerMetre(area.lat, this.#map.getZoom());
    const centre = this.#pinned ? this.#map.project([area.lon, area.lat]) : undefined;
    this.element.style.width = `${px}px`;
    this.element.style.height = `${px}px`;
    this.element.style.left = centre ? `${centre.x}px` : "50%";
    this.element.style.top = centre ? `${centre.y}px` : "50%";
    this.#label.textContent = formatDistance(area.size, this.#settings.units);
  }
}

function roundCoordinate(value: number): number {
  return Number(value.toFixed(COORDINATE_DECIMALS));
}
