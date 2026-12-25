import views from "../../config/views.json";
import type { LoadedCity } from "../app/city-loader";
import { readTimeOfDay } from "../course/time-of-day";
import type { RaceRequest, RaceSetup, SpeedClass, TrafficLevel } from "../course/types";
import { Projection } from "../geo/projection";
import { moodFor } from "../render/mood";
import { Sharpness } from "../render/race/picture/sharpness";
import { RaceRenderer } from "../render/race/race-renderer";
import { ReplayCamera } from "../render/race/replay-camera";
import type { CameraPose } from "../replay/shots";
import { Race } from "../sim/race";
import { StreetGuide } from "../sim/street-guide";
import type { City } from "../world/city";

export type Place = (typeof views.places)[number];
type Spot = Place["spots"][number];
type Stand = { x: number; y: number; z: number; heading: number };

const { street, aerial, slant, settleFrames } = views;
const UP = { x: 0, y: 1, z: 0 };
const NORTH = { x: 0, y: 0, z: -1 };
const SETTLE_SECONDS = 0.5;
const SNAP_M = 120;

export const viewSetup: RaceSetup = {
  ...views.setup,
  traffic: views.setup.traffic as TrafficLevel,
  speed: views.setup.speed as SpeedClass,
  timeOfDay: readTimeOfDay(views.setup.timeOfDay),
};

export class Photographer {
  readonly canvas: HTMLCanvasElement;
  readonly #loaded: LoadedCity;
  readonly #race: Race;
  readonly #renderer: RaceRenderer;
  readonly #camera = new ReplayCamera();

  constructor(canvas: HTMLCanvasElement, { route, setup, draft }: RaceRequest, loaded: LoadedCity) {
    this.canvas = canvas;
    this.#loaded = loaded;
    const { city, view } = loaded;
    const { closedEdges } = draft;
    this.#race = new Race({ city, route, setup, closedEdges, playerName: "" });
    this.#renderer = new RaceRenderer(canvas, {
      city, route, scenery: view, race: this.#race, mood: moodFor(setup.timeOfDay ?? "afternoon"),
      guide: new StreetGuide(city, closedEdges), sharpness: new Sharpness(),
    });
    this.#renderer.perform(this.#race, this.#camera.camera);
  }

  fromAbove(): void {
    const y = this.#loaded.city.ground.terrain.at(0, 0);
    const eye = { x: 0, y: y + aerial.heightM, z: 0 };
    this.#shoot({ x: 0, y, z: 0, heading: 0 }, { eye, aim: { x: 0, y, z: 0 }, up: NORTH, fov: aerial.fov });
  }

  fromSouth(): void {
    const y = this.#loaded.city.ground.terrain.at(0, 0);
    this.#shoot({ x: 0, y, z: 0, heading: 0 }, { eye: { x: 0, y: y + slant.heightM, z: slant.backM }, aim: { x: 0, y, z: 0 }, up: UP, fov: slant.fov });
  }

  fromStreet(spot: Spot): void {
    const stand = standAt(this.#loaded.city, spot);
    const [ahead, across] = [Math.sin(stand.heading), -Math.cos(stand.heading)];
    const eye = { x: stand.x - ahead * street.backM, y: stand.y + street.heightM, z: stand.z - across * street.backM };
    const aim = { x: stand.x + ahead * street.aimAheadM, y: stand.y + street.aimHeightM, z: stand.z + across * street.aimAheadM };
    this.#shoot(stand, { eye, aim, up: UP, fov: street.fov });
  }

  dispose(): void {
    this.#renderer.dispose();
  }

  #shoot(stand: Stand, pose: CameraPose): void {
    const { vehicle } = this.#race.player;
    Object.assign(vehicle, stand);
    this.#loaded.view.moveTo(vehicle);
    this.#camera.point(pose);
    this.#renderer.settle(SETTLE_SECONDS);
    for (let i = 0; i < settleFrames; i++) this.#renderer.frame(0, []);
  }
}

function standAt({ area, roads, ground }: City, { lat, lon, facing }: Spot): Stand {
  const wanted = (facing * Math.PI) / 180;
  const hit = roads.hitsNear(new Projection(area).toLocal({ lat, lon }), SNAP_M).find(({ edge }) => edge.name !== "");
  if (!hit) throw new Error(`There is no named street near ${lat}, ${lon}.`);
  const { x, z, dirX, dirZ } = hit.edge.line.at(hit.s);
  const isForward = dirX * Math.sin(wanted) - dirZ * Math.cos(wanted) >= 0;
  const heading = isForward ? Math.atan2(dirX, -dirZ) : Math.atan2(-dirX, dirZ);
  return { x, z, y: ground.heightAt(x, z, Infinity), heading };
}
