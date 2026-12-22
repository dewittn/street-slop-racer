import * as THREE from "three";
import type { Route } from "../../../course/types";
import type { RaceView } from "../../../sim/types";
import type { City } from "../../../world/city";
import { Gantry } from "./gantry";
import { GateArches } from "./gate-arches";
import { RoadGuide } from "./road-guide";
import { RouteProfile } from "./route-profile";
import { TurnBoards } from "./turn-boards";

export class CourseFurniture {
  readonly group = new THREE.Group();
  readonly #gantries: Gantry[];
  readonly #arches: GateArches;
  readonly #boards: TurnBoards;
  readonly #guide: RoadGuide;

  constructor(route: Route, city: City) {
    const profile = new RouteProfile(route, city.ground);
    const lines = route.gates.filter(({ kind }) => kind === "finish" || (kind === "start" && !route.isCircuit));
    this.#gantries = lines.map((gate) => new Gantry(gate, profile));
    this.#arches = new GateArches(profile);
    this.#boards = new TurnBoards(profile, city);
    this.#guide = new RoadGuide(profile);
    this.group.add(...this.#gantries.map(({ group }) => group), this.#arches.group, this.#boards.group, this.#guide.mesh);
  }

  update(race: RaceView, dt: number): void {
    this.#arches.update(race.player, dt);
    this.#guide.update(race.player, dt);
  }

  dispose(): void {
    for (const part of [...this.#gantries, this.#arches, this.#boards, this.#guide]) part.dispose();
  }
}
