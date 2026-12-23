import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import text from "../../../config/text/map.json";
import { Projection, type Point } from "../../geo/projection";
import type { RoadNetwork } from "../../world/road-network";
import { el, fill } from "../dom";
import type { MarkerRef, PlacedMarker } from "./course-editor";
import { signIcon } from "./sign-shapes";
import { streetName } from "./street-names";

export type MarkerHandlers = {
  onPick: (ref: MarkerRef) => void;
  onRemove: (ref: MarkerRef) => void;
  onMoveStart: () => void;
  onMove: (ref: MarkerRef, point: Point) => void;
  onMoveEnd: () => void;
};

const REMOVE_KEYS = new Set(["Delete", "Backspace"]);

export function markerKey(ref: MarkerRef): string {
  return ref.kind === "checkpoint" ? `checkpoint-${ref.index}` : ref.kind;
}

export function markerName(ref: MarkerRef): string {
  return fill(text.build.markers[ref.kind], { number: ref.kind === "checkpoint" ? ref.index + 1 : "" });
}

export function markerIcon(ref: MarkerRef): SVGElement {
  return signIcon(ref.kind, ref.kind === "checkpoint" ? String(ref.index + 1) : text.build.signs[ref.kind]);
}

export class CourseMarkers {
  readonly #map: MapLibreMap;
  readonly #handlers: MarkerHandlers;
  readonly #markers = new Map<string, Marker>();
  #draggedKey?: string;

  constructor(map: MapLibreMap, handlers: MarkerHandlers) {
    this.#map = map;
    this.#handlers = handlers;
  }

  draw(placed: PlacedMarker[], network: RoadNetwork, projection: Projection): void {
    const keys = new Set(placed.map(({ ref }) => markerKey(ref)));
    for (const [key, marker] of this.#markers) {
      if (keys.has(key)) continue;
      marker.remove();
      this.#markers.delete(key);
    }
    for (const { ref, anchor, isSkipped } of placed) {
      const key = markerKey(ref);
      const { lat, lon } = projection.toLatLon(anchor);
      const marker = this.#markers.get(key) ?? this.#create(ref, projection);
      const street = streetName(network.edges[anchor.edgeId]);
      const label = isSkipped ? text.build.skippedMarkerLabel : text.build.markerLabel;
      marker.getElement().setAttribute("aria-label", fill(label, { marker: markerName(ref), street }));
      marker.getElement().classList.toggle("is-skipped", isSkipped);
      if (key !== this.#draggedKey) marker.setLngLat([lon, lat]);
      if (this.#markers.has(key)) continue;
      marker.addTo(this.#map);
      this.#markers.set(key, marker);
    }
  }

  #create(ref: MarkerRef, projection: Projection): Marker {
    const element = el("div", { class: `course-marker course-marker--${ref.kind}`, attributes: { role: "button", tabindex: "0" } }, [
      markerIcon(ref),
      el("span", { class: "course-marker__post" }),
    ]);
    element.addEventListener("click", (event) => {
      event.stopPropagation();
      this.#handlers.onPick(ref);
    });
    element.addEventListener("keydown", (event) => {
      if (REMOVE_KEYS.has(event.key)) this.#handlers.onRemove(ref);
      if (event.key === "Enter") this.#handlers.onPick(ref);
    });
    const marker = new Marker({ element, anchor: "bottom", draggable: true });
    marker.on("dragstart", () => {
      this.#draggedKey = markerKey(ref);
      element.classList.add("is-dragged");
      this.#handlers.onMoveStart();
    });
    marker.on("drag", () => {
      const { lat, lng } = marker.getLngLat();
      this.#handlers.onMove(ref, projection.toLocal({ lat, lon: lng }));
    });
    marker.on("dragend", () => {
      this.#draggedKey = undefined;
      element.classList.remove("is-dragged");
      this.#handlers.onMoveEnd();
    });
    return marker;
  }
}
