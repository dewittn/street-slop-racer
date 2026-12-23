import * as THREE from "three";
import type { Route } from "../../../course/types";
import type { RaceView } from "../../../sim/types";
import type { City } from "../../../world/city";
import { Gantry } from "./gantry";
import { GateArches } from "./gate-arches";
import { RoadGuide } from "./road-guide";
import { RouteProfile } from "./route-profile";
import { TargetBeacon } from "./target-beacon";
import { TurnBoards } from "./turn-boards";

export class CourseFurniture {
  readonly group = new THREE.Group();
  readonly #gantries: Gantry[];
  readonly #arches: GateArches;
  readonly #boards: TurnBoards;
  readonly #guide?: RoadGuide;
  readonly #beacon: TargetBeacon;
  #hasHints = true;

  constructor(route: Route, city: City) {
    const profile = new RouteProfile(route, city.ground);
    const lines = route.gates.filter(({ kind }) => kind === "finish" || (kind === "start" && !route.isCircuit));
    this.#gantries = lines.map((gate) => new Gantry(gate, profile));
    this.#arches = new GateArches(profile);
    this.#boards = new TurnBoards(profile, city);
    this.#beacon = new TargetBeacon(profile);
    const gantries = this.#gantries.map(({ group }) => group);
    this.group.add(...gantries, this.#arches.group, this.#boards.group, this.#beacon.mesh);
    if (route.isOpen) return;
    this.#guide = new RoadGuide(profile);
    this.group.add(this.#guide.mesh);
  }

  showHints(isShown: boolean): void {
    this.#hasHints = isShown;
    this.#beacon.mesh.visible = isShown;
    if (this.#guide) this.#guide.mesh.visible = isShown;
  }

  update(race: RaceView, dt: number): void {
    this.#arches.update(race.player, dt);
    if (!this.#hasHints) return;
    this.#guide?.update(race.player, dt);
    this.#beacon.update(race.player, dt);
  }

  dispose(): void {
    for (const part of [...this.#gantries, this.#arches, this.#boards, this.#guide, this.#beacon]) part?.dispose();
  }
}
