import settings from "../../config/buildings.json";
import { boxOf, isInsideRing, type Polygon } from "../geo/polygon";
import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { isShed, type BuildingShape } from "./building-kind";

type Plot = BuildingShape & { polygon: Polygon };

const CELL_M = 25;
const { probeM, stepM, mostTouching, mostHeightM, mostFootprintM2 } = settings.detached;

export class Attachment {
  readonly #plots = new SpatialGrid<Plot>(CELL_M);

  constructor(plots: readonly Plot[]) {
    for (const plot of plots) if (!isShed(plot)) this.#plots.insert(plot, boxOf(plot.polygon.ring));
  }

  isDetached(plot: Plot): boolean {
    const { footprint, height = 0, polygon } = plot;
    if (footprint > mostFootprintM2 || height > mostHeightM || isShed(plot)) return false;
    const { ring } = polygon;
    let [around, touching] = [0, 0];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = distance(a, b);
      if (length === 0) return;
      const probes = Math.ceil(length / stepM);
      const [outX, outZ] = [((b.z - a.z) / length) * probeM, ((a.x - b.x) / length) * probeM];
      for (let probe = 0; probe < probes; probe++) {
        const share = (probe + 0.5) / probes;
        const [x, z] = [a.x + (b.x - a.x) * share, a.z + (b.z - a.z) * share];
        around += length / probes;
        if (this.#isBuiltAt({ x: x + outX, z: z + outZ }, plot) || this.#isBuiltAt({ x: x - outX, z: z - outZ }, plot)) touching += length / probes;
      }
    });
    return touching / around <= mostTouching;
  }

  #isBuiltAt(point: Point, self: Plot): boolean {
    let isBuilt = false;
    this.#plots.forEachNear(point.x, point.z, 0, (plot) => (isBuilt ||= plot !== self && isInsideRing(point, plot.polygon.ring)));
    return isBuilt;
  }
}
