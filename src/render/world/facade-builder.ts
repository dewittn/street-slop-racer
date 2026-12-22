import type { Point } from "../../geo/projection";
import { isShopFront, type BuildingPlan } from "./building-plan";
import type { Paintings } from "./ground-floor-tiles";
import { linear, look, type Rgb } from "./look";
import type { MeshBuilder, Surface } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";
import { paintingPattern, windowPattern } from "./surface/surface-material";
import { TILE_PX } from "./tile-painter";

export type WallFrame = { a: Point; length: number; alongX: number; alongZ: number; outX: number; outZ: number };
type Spot = { along: number; out: number };
type Span = { u0: number; u1: number; v0: number; v1: number };

const { buildings: style } = look;
const CELL_INSET = 1 / TILE_PX;
const PLASTER: Surface = { photo: photoLayer("stucco") };
const FOUNDATION: Surface = { photo: photoLayer("concrete") };
const FOOT_SHADE = 0.72;
const BASE_SHADE = 0.8;
const SOFFIT_SHADE = 0.55;
const BAY_HEAD_M = 0.62;
const CORNICE_LIP_M = 0.12;
const CORNICE_TILE_M = 3;
const AWNING_TILE_M = 2.4;
const COLUMN_SINK_M = 0.8;
const TRIM = linear(style.trim);
const NO_SPAN: Span = { u0: 0, u1: 0, v0: 0, v1: 0 };

export class FacadeBuilder {
  readonly #mesh: MeshBuilder;
  readonly #plan: BuildingPlan;
  readonly #paintings: Paintings;

  constructor(mesh: MeshBuilder, plan: BuildingPlan, paintings: Paintings) {
    this.#mesh = mesh;
    this.#plan = plan;
    this.#paintings = paintings;
  }

  plainWall(frame: WallFrame, bottom: number, top: number, footShade = 1): void {
    this.plainPanel(frame, 0, frame.length, bottom, top, footShade);
  }

  plainPanel(frame: WallFrame, left: number, right: number, bottom: number, top: number, footShade = 1): void {
    if (top <= bottom) return;
    this.#paint(this.#plan.wall, this.#plan.tint);
    this.#panel(frame, { along: left, out: 0 }, { along: right, out: 0 }, bottom, top, NO_SPAN, footShade);
  }

  foundation(frame: WallFrame, left: number, right: number, bottom: number, top: number): void {
    if (top <= bottom) return;
    this.#paint(FOUNDATION, linear(style.foundation));
    this.#panel(frame, { along: left, out: 0 }, { along: right, out: 0 }, bottom, top, NO_SPAN, BASE_SHADE);
  }

  column({ x, z }: Point, bottom: number, top: number): void {
    const { widthM } = style.columns;
    this.#paint(PLASTER, this.#plan.tint);
    this.#mesh.box(x, (bottom + top) / 2 - COLUMN_SINK_M / 2, z, widthM, top - bottom + COLUMN_SINK_M, widthM);
  }

  windowWall(frame: WallFrame, left: number, right: number, bottom: number, top: number): void {
    if (top <= bottom) return;
    const bays = Math.max(1, Math.round((right - left) / style.bayWidthM));
    const first = this.#plan.uOffset + Math.round(left / style.bayWidthM);
    this.#paint({ ...this.#plan.wall, pattern: windowPattern(this.#plan.windows) }, this.#plan.tint);
    const span = { u0: first, u1: first + bays, v0: this.#storeyV(bottom), v1: this.#storeyV(top) };
    this.#panel(frame, { along: left, out: 0 }, { along: right, out: 0 }, bottom, top, span);
  }

  groundFloor(frame: WallFrame, left: number, right: number, bottom: number, top: number, design: string): void {
    if (top <= bottom) return;
    const pattern = paintingPattern(this.#paintings.layerOf(design), isShopFront(design));
    this.#paint({ ...this.#plan.wall, pattern }, this.#plan.tint);
    const share = (top - bottom) / style.doorBandM;
    const span = { u0: CELL_INSET, u1: 1 - CELL_INSET, v0: CELL_INSET, v1: CELL_INSET + (1 - CELL_INSET * 2) * share };
    this.#panel(frame, { along: left, out: 0 }, { along: right, out: 0 }, bottom, top, span, FOOT_SHADE);
  }

  bayWindow(frame: WallFrame, centre: number, room: number, bottom: number): void {
    const { depthM, baseM, faceM } = style.projection;
    const top = this.#plan.eavesY - BAY_HEAD_M;
    if (top - bottom < this.#plan.storey * 0.7) return;
    const base = Math.min(baseM, room - 0.3) / 2;
    const face = Math.min(faceM / 2, base * 0.62);
    const spots: Spot[] = [
      { along: centre - base, out: 0 },
      { along: centre - face, out: depthM },
      { along: centre + face, out: depthM },
      { along: centre + base, out: 0 },
    ];
    this.#paint({ ...this.#plan.wall, pattern: windowPattern(this.#plan.bay) }, this.#plan.tint);
    const [v0, v1] = [this.#storeyV(bottom), this.#storeyV(top)];
    for (let i = 0; i < 3; i++) {
      const u0 = i + this.#plan.uOffset;
      this.#panel(frame, spots[i], spots[i + 1], bottom, top, { u0, u1: u0 + 1, v0, v1 });
    }
    this.#paint(PLASTER, TRIM);
    this.#shelf(frame, spots, top, true);
    this.#mesh.shaded(SOFFIT_SHADE);
    this.#shelf(frame, spots, bottom, false);
  }

  cornice(frame: WallFrame): void {
    const { depthM, heightM } = style.cornice;
    const top = this.#plan.building.topY + CORNICE_LIP_M;
    const bottom = top - heightM;
    const spots: Spot[] = [
      { along: 0, out: 0 },
      { along: 0, out: depthM },
      { along: frame.length, out: depthM },
      { along: frame.length, out: 0 },
    ];
    this.#paint({ ...PLASTER, pattern: paintingPattern(this.#paintings.layerOf("cornice")) }, TRIM);
    for (let i = 0; i < 3; i++) {
      const width = i === 1 ? frame.length : depthM;
      this.#panel(frame, spots[i], spots[i + 1], bottom, top, { u0: 0, u1: width / CORNICE_TILE_M, v0: 0, v1: 1 });
    }
    this.#paint(PLASTER, TRIM);
    this.#shelf(frame, spots, top, true);
    this.#mesh.shaded(SOFFIT_SHADE);
    this.#shelf(frame, spots, bottom, false);
  }

  awning(frame: WallFrame, left: number, right: number, ground: number): void {
    const { share, depthM, topM, dropM, valanceM } = style.awning;
    const { random } = this.#plan;
    if (random() > share) return;
    const tint = linear(style.awningTints[Math.floor(random() * style.awningTints.length)]);
    const inner = [left + 0.12, right - 0.12];
    const wallY = ground + topM;
    const edgeY = wallY - dropM;
    this.#paint({ ...PLASTER, pattern: paintingPattern(this.#paintings.layerOf("awning")) }, tint);
    const at = (along: number, out: number, y: number) =>
      this.#vertex(frame, { along, out }, y, along / AWNING_TILE_M, out / AWNING_TILE_M);
    const slope = 1 / Math.hypot(dropM, depthM);
    this.#mesh.facing(frame.outX * dropM * slope, depthM * slope, frame.outZ * dropM * slope);
    this.#mesh.quad(at(inner[1], depthM, edgeY), at(inner[0], depthM, edgeY), at(inner[0], 0, wallY), at(inner[1], 0, wallY));
    this.#mesh.facing(0, -1, 0).shaded(SOFFIT_SHADE);
    this.#mesh.quad(at(inner[0], depthM, edgeY), at(inner[1], depthM, edgeY), at(inner[1], 0, wallY), at(inner[0], 0, wallY));
    this.#mesh.shaded(1);
    const span = { u0: inner[1] / AWNING_TILE_M, u1: inner[0] / AWNING_TILE_M, v0: 0, v1: 0.1 };
    this.#panel(frame, { along: inner[0], out: depthM }, { along: inner[1], out: depthM }, edgeY - valanceM, edgeY, span);
  }

  #paint(surface: Surface, tint: Rgb): void {
    this.#mesh.covered(surface).tinted(tint).shaded(1);
  }

  #storeyV(y: number): number {
    return (y - this.#plan.building.floorY) / this.#plan.storey;
  }

  #vertex({ a, alongX, alongZ, outX, outZ }: WallFrame, { along, out }: Spot, y: number, u: number, v: number): number {
    return this.#mesh.vertex(a.x + alongX * along + outX * out, y, a.z + alongZ * along + outZ * out, u, v);
  }

  #panel(frame: WallFrame, from: Spot, to: Spot, bottom: number, top: number, { u0, u1, v0, v1 }: Span, footShade = 1): void {
    const along = to.along - from.along;
    const out = to.out - from.out;
    const scale = 1 / Math.hypot(along, out);
    const { alongX, alongZ, outX, outZ } = frame;
    const normalX = (outX * along - alongX * out) * scale;
    const normalZ = (outZ * along - alongZ * out) * scale;
    this.#mesh.facing(normalX, 0, normalZ).shaded(footShade);
    const lowerLeft = this.#vertex(frame, to, bottom, u0, v0);
    const lowerRight = this.#vertex(frame, from, bottom, u1, v0);
    this.#mesh.shaded(1);
    const upperRight = this.#vertex(frame, from, top, u1, v1);
    const upperLeft = this.#vertex(frame, to, top, u0, v1);
    this.#mesh.quad(lowerLeft, lowerRight, upperRight, upperLeft);
  }

  #shelf(frame: WallFrame, [a, b, c, d]: readonly Spot[], y: number, isTop: boolean): void {
    this.#mesh.facing(0, isTop ? 1 : -1, 0);
    const [first, second, third, fourth] = [a, b, c, d].map((spot) => this.#vertex(frame, spot, y, spot.along, spot.out));
    if (isTop) this.#mesh.quad(fourth, third, second, first);
    else this.#mesh.quad(first, second, third, fourth);
  }
}
