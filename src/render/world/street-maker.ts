import type { Mesh } from "three";
import type { City } from "../../world/city";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import type { ResourceBin } from "./resource-bin";
import { MarkingsPainter } from "./street-markings";
import { StreetMesher } from "./street-mesh";
import type { StreetPlan } from "./street-plan";
import type { SurfaceMaterials } from "./surface/surface-material";

const { streetsPerStep } = look.stream;
const LAYERS = [
  { name: "sidewalks", kind: "sidewalk", isSolid: true },
  { name: "asphalt", kind: "road", isSolid: true },
  { name: "markings", kind: "markings", isSolid: false },
] as const;

export class StreetMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #looks: readonly MeshLook[];
  readonly #plan: StreetPlan;
  readonly #mesher: StreetMesher;
  readonly #painter: MarkingsPainter;

  constructor(city: City, plan: StreetPlan, surfaces: SurfaceMaterials, bin: ResourceBin) {
    this.#plan = plan;
    this.#mesher = new StreetMesher(city, plan);
    this.#painter = new MarkingsPainter(city, plan);
    this.#looks = LAYERS.map(({ name, kind, isSolid }, i) => {
      const bias = -(i + 1);
      const offset = { polygonOffset: true, polygonOffsetFactor: bias, polygonOffsetUnits: bias * 2 };
      return { name, material: bin.keep(surfaces.create(kind, offset)), receiveShadow: true, renderOrder: i + 1, isSolid };
    });
    this.primers = this.#looks.map(primerOf);
  }

  stepsFor(key: number, show: Show): Step[] {
    const spans = this.#plan.spansAt(key);
    const junctions = this.#plan.junctionsAt(key);
    if (spans.length + junctions.length === 0) return [];
    const [sidewalk, asphalt, markings] = LAYERS.map(() => new MeshBuilder());
    const builders = { sidewalk, asphalt };
    return [
      ...inBatches(spans, streetsPerStep, (span) => this.#mesher.layStreet(span, builders)),
      ...inBatches(junctions, streetsPerStep, ({ id }) => this.#mesher.fillJunction(id, builders)),
      ...inBatches(spans, streetsPerStep, (span) => this.#painter.paintStreet(span, markings)),
      ...[sidewalk, asphalt, markings].map((builder, i) => showing(show, builder, this.#looks[i])),
    ];
  }
}
