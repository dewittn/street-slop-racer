import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import text from "../../../config/text/map.json";
import type { StartPose } from "../../course/start-pose";
import type { Projection } from "../../geo/projection";
import type { CarSpec } from "../../sim/cars";
import type { RoadNetwork } from "../../world/road-network";
import { el } from "../dom";
import { carIcon, headingArrow } from "./sign-shapes";
import { describeStart } from "./start-line";

export type StartView = { pose: StartPose; car: Pick<CarSpec, "id" | "paint" | "hasSiren"> };

const TURN_KEYS = new Set(["Enter", " "]);
const ICON_FACES_DEGREES = 90;

export class StartCar {
  readonly #map: MapLibreMap;
  readonly #body = el("div", { class: "start-car__body" });
  readonly #element = el("div", { class: "start-car", attributes: { role: "button", tabindex: "0", title: text.build.turnAround } }, [this.#body]);
  readonly #marker = new Marker({ element: this.#element, anchor: "center" });
  #carId = "";
  #isShown = false;

  constructor(map: MapLibreMap, onTurn: () => void) {
    this.#map = map;
    this.#element.addEventListener("click", (event) => {
      event.stopPropagation();
      onTurn();
    });
    this.#element.addEventListener("keydown", (event) => {
      if (!TURN_KEYS.has(event.key)) return;
      event.preventDefault();
      onTurn();
    });
  }

  draw(view: StartView | undefined, network: RoadNetwork, projection: Projection): void {
    if (!view) {
      this.#marker.remove();
      this.#isShown = false;
      return;
    }
    const { pose, car } = view;
    const { lat, lon } = projection.toLatLon(pose);
    if (car.id !== this.#carId) this.#body.replaceChildren(carIcon(car.paint, car.hasSiren), headingArrow());
    this.#carId = car.id;
    this.#body.style.rotate = `${(pose.facing * 180) / Math.PI - ICON_FACES_DEGREES}deg`;
    this.#element.setAttribute("aria-label", describeStart(text.build.carLabel, pose, network));
    this.#marker.setLngLat([lon, lat]);
    if (!this.#isShown) this.#marker.addTo(this.#map);
    this.#isShown = true;
  }
}
