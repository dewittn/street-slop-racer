import { isInsideBox, pointBox, type Box } from "../geo/polygon";
import { SpatialGrid } from "../geo/spatial-grid";
import type { Prop, PropKind } from "./city";
import type { Bush, Planting } from "./planting";

const CELL_M = 10;

export class CityProps {
  readonly #fixtures: readonly Prop[];
  readonly #planting: Planting;
  readonly #grid = new SpatialGrid<Prop>(CELL_M);

  constructor(fixtures: readonly Prop[], planting: Planting) {
    this.#fixtures = fixtures;
    this.#planting = planting;
    for (const fixture of fixtures) this.#grid.insert(fixture, pointBox(fixture));
  }

  get hasSurveyedTrees(): boolean {
    return this.#planting.isSurveyed;
  }

  forEachNear(x: number, z: number, radius: number, visit: (prop: Prop) => void): void {
    this.#grid.forEachNear(x, z, radius, visit);
    const box = { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius };
    for (const cell of this.#planting.cellsWithin(box)) {
      for (const tree of this.#planting.treesIn(cell)) {
        if (Math.abs(tree.x - x) <= radius && Math.abs(tree.z - z) <= radius) visit(tree);
      }
    }
  }

  kindOf(id: number): PropKind {
    return this.#fixtures[id]?.kind ?? "tree";
  }

  growingSteps(box: Box): (() => void)[] {
    return this.#planting.cellsWithin(box).map((cell) => () => void this.#planting.treesIn(cell));
  }

  fixturesWithin(box: Box): Prop[] {
    return [...this.#grid.within(box)].filter((prop) => isInsideBox(prop, box));
  }

  treesWithin(box: Box): Prop[] {
    return this.#planting.cellsWithin(box).flatMap((cell) => this.#planting.treesIn(cell).filter((tree) => isInsideBox(tree, box)));
  }

  bushCells(box: Box): (() => Bush[])[] {
    return this.#planting.cellsWithin(box).map((cell) => () => this.#planting.bushesIn(cell).filter((bush) => isInsideBox(bush, box)));
  }
}
