import * as THREE from "three";
import look from "../../../config/race-look.json";
import type { Route } from "../../course/types";
import type { StreetGuide } from "../../sim/street-guide";
import type { RaceEvent, RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import type { CityLights } from "../lights/city-lights";
import type { LightsLook, Mood } from "../mood";
import { CameraRig } from "./camera-rig";
import { CarFleet } from "./cars/car-fleet";
import { CourseFurniture } from "./course/course-furniture";
import { RaceEffects } from "./effects/race-effects";
import { SpeedLines } from "./effects/speed-lines";
import { Picture } from "./picture/picture";
import type { Sharpness } from "./picture/sharpness";
import { installHaze } from "./stage/haze";
import { Sky } from "./stage/sky";
import { Sunlight } from "./stage/sunlight";
import { Surroundings } from "./stage/surroundings";

export type SceneryView = {
  group: THREE.Group;
  lights: CityLights;
  light(look: LightsLook | undefined): void;
  update(view: Pick<RaceView, "worldTime" | "brokenProps" | "player">, dt: number): void;
};

export type RaceStage = { city: City; route: Route; scenery: SceneryView; race: RaceView; guide: StreetGuide; mood: Mood; sharpness: Sharpness };

export class RaceRenderer {
  readonly #canvas: HTMLCanvasElement;
  readonly #race: RaceView;
  readonly #scenery: SceneryView;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #sky: Sky;
  readonly #sunlight: Sunlight;
  readonly #picture: Picture;
  readonly #surroundings: Surroundings;
  readonly #fleet: CarFleet;
  readonly #effects: RaceEffects;
  readonly #speedLines = new SpeedLines();
  readonly #furniture: CourseFurniture;
  readonly #cameraRig: CameraRig;
  readonly #sharpness: Sharpness;

  constructor(canvas: HTMLCanvasElement, { city, route, scenery, race, guide, mood, sharpness }: RaceStage) {
    this.#canvas = canvas;
    this.#sharpness = sharpness;
    this.#race = race;
    this.#scenery = scenery;
    this.#renderer = createRenderer(canvas);
    scenery.light(mood.lights);
    this.#scene.fog = installHaze(mood.look);
    this.#sky = new Sky(mood);
    this.#sunlight = new Sunlight(mood.look);
    this.#picture = new Picture(mood.look, (mood.lights?.rain ?? 0) > 0);
    this.#sky.light(this.#scene, this.#renderer);
    this.#fleet = new CarFleet(race, city, mood.look, scenery.lights);
    this.#effects = new RaceEffects(city, race, mood.look, scenery.lights);
    this.#furniture = new CourseFurniture(route, city, guide, scenery.lights);
    this.#cameraRig = new CameraRig(city, 1);
    this.#scene.add(
      this.#sunlight.group,
      scenery.group,
      this.#fleet.group,
      this.#effects.group,
      this.#furniture.group,
      this.#speedLines.mesh,
    );
    const { group: cars } = this.#fleet;
    const nearCars = [cars, this.#effects.group, this.#furniture.group, this.#speedLines.mesh];
    this.#surroundings = new Surroundings(this.#renderer, this.#scene, nearCars);
    this.#fleet.reflect(this.#surroundings.texture);
    this.resize();
    this.#picture.prepare(this.#renderer, this.#scene, this.#cameraRig.camera);
    this.frame(0, []);
    const { x, y, z } = race.player.vehicle;
    this.#surroundings.lookAround(x, y, z);
  }

  frame(dt: number, events: readonly RaceEvent[]): void {
    const { player } = this.#race;
    const { vehicle } = player;
    const { camera } = this.#cameraRig;
    this.#fleet.update(this.#race, events, camera.position, dt);
    this.#cameraRig.react(events, vehicle);
    this.#cameraRig.update(player, this.#fleet.rigFor(player), dt);
    this.#effects.update(this.#race, events, this.#fleet, camera, dt);
    this.#speedLines.update(vehicle.isBoosting, camera.aspect, dt);
    this.#furniture.update(this.#race, camera, dt);
    this.#scenery.update(this.#race, dt);
    this.#sky.light(this.#scene, this.#renderer);
    this.#picture.draw(this.#renderer, this.#scene, camera);
    this.#surroundings.look(vehicle.x, vehicle.y, vehicle.z);
  }

  keepPace(frameSeconds: number): void {
    if (this.#sharpness.watch(frameSeconds)) this.#fitPicture();
  }

  cycleCamera(): void {
    this.#cameraRig.cycle();
  }

  resize(): void {
    const { clientWidth, clientHeight } = this.#canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, look.renderer.maxPixelRatio));
    this.#renderer.setSize(clientWidth, clientHeight, false);
    this.#fitPicture();
    this.#cameraRig.camera.aspect = clientWidth / clientHeight;
    this.#cameraRig.camera.updateProjectionMatrix();
  }

  #fitPicture(): void {
    const { width, height } = this.#canvas;
    const { share } = this.#sharpness;
    this.#picture.resize(Math.round(width * share), Math.round(height * share));
  }

  dispose(): void {
    this.#scene.remove(this.#scenery.group);
    const parts = [this.#fleet, this.#effects, this.#speedLines, this.#furniture, this.#sunlight, this.#sky, this.#picture, this.#surroundings];
    for (const part of parts) part.dispose();
    this.#renderer.resetState();
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
  }
}

function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}
