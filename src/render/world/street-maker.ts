import type { Mesh } from "three";
import type { City } from "../../world/city";
import { SOLID_ORDER } from "../draw-order";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { PathMesher } from "./path-mesher";
import type { ResourceBin } from "./resource-bin";
import { MarkingsPainter } from "./street-markings";
import { StreetMesher } from "./street-mesh";
import type { StreetPlan } from "./street-plan";
import type { SurfaceMaterials } from "./surface/surface-material";

const { streetsPerStep } = look.stream;
const LAYERS = [
  { name: "sidewalks", kind: "sidewalk", isSolid: true, renderOrder: SOLID_ORDER.sidewalks },
  { name: "asphalt", kind: "road", isSolid: true, renderOrder: SOLID_ORDER.asphalt },
  { name: "markings", kind: "markings", isSolid: false, renderOrder: SOLID_ORDER.markings },
] as const;

export class StreetMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #looks: readonly MeshLook[];
  readonly #plan: StreetPlan;
  readonly #mesher: StreetMesher;
  readonly #painter: MarkingsPainter;
  readonly #paths: PathMesher;

  constructor(city: City, plan: StreetPlan, surfaces: SurfaceMaterials, bin: ResourceBin) {
    this.#plan = plan;
    this.#mesher = new StreetMesher(city, plan);
    this.#painter = new MarkingsPainter(city, plan);
    this.#paths = new PathMesher(city);
    this.#looks = LAYERS.map(({ name, kind, isSolid, renderOrder }, i) => {
      const bias = -(i + 1);
      const offset = { polygonOffset: true, polygonOffsetFactor: bias, polygonOffsetUnits: bias * 2 };
      return { name, material: bin.keep(surfaces.create(kind, offset)), receiveShadow: true, renderOrder, isSolid };
    });
    this.primers = this.#looks.map(primerOf);
  }

  stepsFor(key: number, show: Show): Step[] {
    const spans = this.#plan.spansAt(key);
    const junctions = this.#plan.junctionsAt(key);
    const paths = this.#plan.pathsAt(key);
    if (spans.length + junctions.length + paths.length === 0) return [];
    const [sidewalk, asphalt, markings] = LAYERS.map(() => new MeshBuilder());
    const builders = { sidewalk, asphalt };
    return [
      ...inBatches(spans, streetsPerStep, (span) => this.#mesher.layStreet(span, builders)),
      ...inBatches(junctions, streetsPerStep, ({ id }) => this.#mesher.fillJunction(id, builders)),
      ...inBatches(paths, streetsPerStep, (span) => {
        this.#paths.lay(span, asphalt);
        this.#paths.markStalls(span, markings);
      }),
      ...inBatches(spans, streetsPerStep, (span) => this.#painter.paintStreet(span, markings)),
      ...[sidewalk, asphalt, markings].map((builder, i) => showing(show, builder, this.#looks[i])),
    ];
  }
}
