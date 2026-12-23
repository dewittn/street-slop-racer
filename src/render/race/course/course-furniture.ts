import * as THREE from "three";
import type { Route } from "../../../course/types";
import type { StreetGuide } from "../../../sim/street-guide";
import type { RaceView } from "../../../sim/types";
import type { City } from "../../../world/city";
import { CornerRing } from "./corner-ring";
import type { CityLights } from "../../lights/city-lights";
import { Gantry } from "./gantry";
import { GateArches } from "./gate-arches";
import { RoadGuide } from "./road-guide";
import { RouteProfile } from "./route-profile";
import { StreetSigns } from "./street-signs";
import { TargetBeacon } from "./target-beacon";
import { TurnBoards } from "./turn-boards";

export class CourseFurniture {
  readonly group = new THREE.Group();
  readonly #gantries: Gantry[] = [];
  readonly #arches?: GateArches | CornerRing;
  readonly #boards?: TurnBoards;
  readonly #guide?: RoadGuide;
  readonly #beacon?: TargetBeacon;
  readonly #signs: StreetSigns;
  #hasHints = true;

  constructor(route: Route, city: City, guide: StreetGuide, lights: CityLights) {
    this.#signs = new StreetSigns(city, guide, lights.look?.signs);
    this.group.add(this.#signs.group);
    if (route.isFree) return;

    const profile = new RouteProfile(route, city.ground);
    const lines = route.gates.filter(({ kind }) => kind === "finish" || (kind === "start" && !route.isCircuit));
    this.#gantries = lines.map((gate) => new Gantry(gate, profile, city.walls, lights));
    this.#arches = route.isRush ? new CornerRing(route, city.ground) : new GateArches(profile);
    this.#boards = new TurnBoards(profile, city, lights);
    this.#beacon = new TargetBeacon(profile);
    const gantries = this.#gantries.map(({ group }) => group);
    this.group.add(...gantries, this.#arches.group, this.#boards.group, this.#beacon.mesh);
    if (route.isOpen) return;
    this.#guide = new RoadGuide(profile);
    this.group.add(this.#guide.mesh);
  }

  showHints(isShown: boolean): void {
    this.#hasHints = isShown;
    if (this.#beacon) this.#beacon.mesh.visible = isShown;
    this.#signs.group.visible = isShown;
    if (this.#guide) this.#guide.mesh.visible = isShown;
  }

  update(race: RaceView, camera: THREE.PerspectiveCamera, dt: number): void {
    this.#arches?.update(race.player, dt);
    if (!this.#hasHints) return;
    this.#signs.update(race.player, camera, dt);
    this.#guide?.update(race.player, dt);
    this.#beacon?.update(race.player, dt);
  }

  dispose(): void {
    for (const part of [...this.#gantries, this.#arches, this.#boards, this.#guide, this.#beacon, this.#signs]) part?.dispose();
  }
}
