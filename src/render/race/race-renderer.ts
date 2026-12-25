import * as THREE from "three";
import look from "../../../config/race-look.json";
import type { Route } from "../../course/types";
import type { GhostPose } from "../../ghost/ghost-run";
import type { StreetGuide } from "../../sim/street-guide";
import type { DamageEvent, RaceEvent, RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { showDepthTwins } from "../depth-twin";
import type { CityLights } from "../lights/city-lights";
import type { LightsLook, Mood } from "../mood";
import { CameraRig } from "./camera-rig";
import { CarFleet } from "./cars/car-fleet";
import { GhostCar } from "./cars/ghost-car";
import { NameTags } from "./cars/name-tags";
import { CourseFurniture } from "./course/course-furniture";
import { RaceEffects } from "./effects/race-effects";
import { SpeedLines } from "./effects/speed-lines";
import { startShadowsEarly } from "./early-start";
import type { Look } from "./look-around";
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

type Stage = { city: City; route: Route; scenery: SceneryView; race: RaceView; guide: StreetGuide; mood: Mood };
type RacePart = { readonly group: THREE.Group; dispose(): void };
type Options = Stage & { sharpness: Sharpness; ghostCarId?: string; isLive?: boolean; tagged?: readonly number[] };

export class RaceRenderer {
  readonly #canvas: HTMLCanvasElement;
  #race: RaceView;
  #guestCamera?: THREE.PerspectiveCamera;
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
  readonly #ghost?: GhostCar;
  readonly #tags: NameTags;
  readonly #parts: readonly RacePart[];

  constructor(canvas: HTMLCanvasElement, { city, route, scenery, race, guide, mood, sharpness, ghostCarId, isLive, tagged = [] }: Options) {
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
    this.#cameraRig = new CameraRig(city, 1, !isLive);
    if (ghostCarId) this.#ghost = new GhostCar(ghostCarId);
    this.#tags = new NameTags(race.racers, tagged);
    this.#parts = [this.#fleet, this.#effects, this.#furniture, this.#speedLines, this.#tags, ...(this.#ghost ? [this.#ghost] : [])];
    const groups = this.#parts.map(({ group }) => group);
    this.#scene.add(this.#sunlight.group, scenery.group, ...groups);
    this.#surroundings = new Surroundings(this.#renderer, this.#scene, groups);
    this.#fleet.reflect(this.#surroundings.texture);
    this.resize();
    this.#picture.prepare(this.#renderer, this.#scene, this.#cameraRig.camera);
    this.frame(0, []);
    const { x, y, z } = race.player.vehicle;
    this.#surroundings.lookAround(x, y, z);
  }

  frame(dt: number, events: readonly RaceEvent[], ghost?: GhostPose): void {
    const { player } = this.#race;
    const { vehicle } = player;
    const camera = this.#camera;
    this.#fleet.update(this.#race, events, camera, dt);
    if (!this.#guestCamera) {
      this.#cameraRig.react(events, this.#race);
      this.#cameraRig.update(player, this.#fleet.rigFor(player), dt);
    }
    this.#ghost?.update(ghost, vehicle, camera.position, dt);
    this.#tags.update(this.#race.racers, camera);
    this.#effects.update(this.#race, events, this.#fleet, camera, dt);
    this.#speedLines.update(vehicle.isBoosting && !this.#guestCamera && !this.#cameraRig.isLookingAside, camera.aspect, dt);
    this.#furniture.update(this.#race, camera, dt);
    this.#scenery.update(this.#race, dt);
    this.#sky.light(this.#scene, this.#renderer);
    showDepthTwins(camera);
    this.#picture.draw(this.#renderer, this.#scene, camera);
    this.#surroundings.look(vehicle.x, vehicle.y, vehicle.z);
    this.#renderer.getContext().flush();
  }

  keepPace(frameSeconds: number): void {
    if (this.#sharpness.watch(frameSeconds)) this.#fitPicture();
  }

  perform(race: RaceView, guestCamera?: THREE.PerspectiveCamera): void {
    this.#race = race;
    this.#guestCamera = guestCamera;
    this.#furniture.showHints(!guestCamera);
    this.clear();
    this.resize();
  }

  clear(): void {
    this.#fleet.clear();
    this.#effects.clear();
  }

  get canvas(): HTMLCanvasElement {
    return this.#canvas;
  }

  settle(seconds: number): void {
    this.#scenery.update(this.#race, seconds);
  }

  restore(damage: readonly DamageEvent[]): void {
    this.#fleet.restore(this.#race, damage);
  }

  rehearse(dt: number, events: readonly RaceEvent[]): void {
    this.#fleet.update(this.#race, events, this.#camera, dt);
    this.#effects.update(this.#race, events, this.#fleet, this.#camera, dt);
  }

  lookAround(look: Look): void {
    this.#cameraRig.lookAround(look);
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
    this.#camera.aspect = clientWidth / clientHeight;
    this.#camera.updateProjectionMatrix();
  }

  get #camera(): THREE.PerspectiveCamera {
    return this.#guestCamera ?? this.#cameraRig.camera;
  }

  #fitPicture(): void {
    const { width, height } = this.#canvas;
    const { share } = this.#sharpness;
    this.#picture.resize(Math.round(width * share), Math.round(height * share));
  }

  dispose(): void {
    this.#scene.remove(this.#scenery.group);
    for (const part of [...this.#parts, this.#sunlight, this.#sky, this.#picture, this.#surroundings]) part.dispose();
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
  startShadowsEarly(renderer);
  return renderer;
}
