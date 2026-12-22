import * as THREE from "three";
import look from "../../../config/race-look.json";
import type { Route } from "../../course/types";
import type { RaceEvent, RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { CameraRig } from "./camera-rig";
import { CarFleet } from "./cars/car-fleet";
import { CourseFurniture } from "./course/course-furniture";
import { RaceEffects } from "./effects/race-effects";
import { SpeedLines } from "./effects/speed-lines";
import { Sky } from "./stage/sky";
import { Sunlight } from "./stage/sunlight";

export type SceneryView = {
  group: THREE.Group;
  update(view: { worldTime: number; brokenProps: ReadonlySet<number> }, dt: number): void;
};

export class RaceRenderer {
  readonly #canvas: HTMLCanvasElement;
  readonly #race: RaceView;
  readonly #scenery: SceneryView;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #sky = new Sky();
  readonly #sunlight = new Sunlight();
  readonly #environment: THREE.WebGLRenderTarget;
  readonly #fleet: CarFleet;
  readonly #effects: RaceEffects;
  readonly #speedLines = new SpeedLines();
  readonly #furniture: CourseFurniture;
  readonly #cameraRig: CameraRig;
  readonly #view = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, city: City, route: Route, scenery: SceneryView, race: RaceView) {
    this.#canvas = canvas;
    this.#race = race;
    this.#scenery = scenery;
    this.#renderer = createRenderer(canvas);
    this.#environment = this.#sky.bakeEnvironment(this.#renderer);
    this.#fleet = new CarFleet(race, city.ground, this.#environment.texture);
    this.#effects = new RaceEffects(city, race);
    this.#furniture = new CourseFurniture(route, city);
    this.#cameraRig = new CameraRig(city, 1);
    this.#scene.fog = this.#sky.fog;
    this.#scene.add(
      this.#sky.dome,
      this.#sunlight.group,
      scenery.group,
      this.#fleet.group,
      this.#effects.group,
      this.#furniture.group,
      this.#speedLines.mesh,
    );
    this.resize();
    this.frame(0, []);
  }

  frame(dt: number, events: readonly RaceEvent[]): void {
    const { player } = this.#race;
    const { vehicle } = player;
    this.#fleet.update(this.#race, dt);
    this.#cameraRig.react(events);
    this.#cameraRig.update(vehicle, this.#fleet.rigFor(player), dt);
    const { camera } = this.#cameraRig;
    camera.getWorldDirection(this.#view).setY(0).normalize();
    this.#sunlight.follow(vehicle.x, vehicle.y, vehicle.z, this.#view.x, this.#view.z);
    this.#effects.update(this.#race, events, this.#fleet, camera, dt);
    this.#speedLines.update(vehicle.isBoosting, camera.aspect, dt);
    this.#furniture.update(this.#race, dt);
    this.#scenery.update(this.#race, dt);
    this.#sky.drift(dt);
    this.#renderer.render(this.#scene, camera);
  }

  cycleCamera(): void {
    this.#cameraRig.cycle();
  }

  resize(): void {
    const { clientWidth, clientHeight } = this.#canvas;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.#renderer.setPixelRatio(Math.min(window.devicePixelRatio, look.renderer.maxPixelRatio));
    this.#renderer.setSize(clientWidth, clientHeight, false);
    this.#cameraRig.camera.aspect = clientWidth / clientHeight;
    this.#cameraRig.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.#scene.remove(this.#scenery.group);
    const parts = [this.#fleet, this.#effects, this.#speedLines, this.#furniture, this.#sunlight, this.#sky];
    for (const part of parts) part.dispose();
    this.#environment.dispose();
    this.#renderer.resetState();
    this.#renderer.dispose();
    this.#renderer.forceContextLoss();
  }
}

function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = look.renderer.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  return renderer;
}
