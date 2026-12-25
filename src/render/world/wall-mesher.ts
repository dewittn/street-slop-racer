import type { Point } from "../../geo/projection";
import { distance } from "../../geo/polyline";
import { BuildingIndex } from "../../world/building-index";
import type { City, PlacedBuilding } from "../../world/city";
import { groundDesignsFor, isShopFront, type BuildingPlan } from "./building-plan";
import { FacadeBuilder, type WallFrame } from "./facade-builder";
import type { Paintings } from "./ground-floor-tiles";
import { look } from "./look";
import type { MeshBuilder } from "./mesh-builder";

type Street = { rank: number; setback: number };
type Column = { left: number; right: number; design: string; hasBay: boolean };

const { buildings: style } = look;
const PARTY_PROBE_M = 0.7;
const GROUND_PROBE_M = 0.6;
const MIN_STREET_WALL_M = 2.6;
const FACING_COSINE = 0.55;
const STOREY_SNAP = 0.35;
const FOOT_SHADE = 0.74;
const MIN_OPEN_STOREYS = 1.8;

export class WallMesher {
  readonly #city: City;
  readonly #paintings: Paintings;
  readonly #index: BuildingIndex<PlacedBuilding>;

  constructor(city: City, paintings: Paintings) {
    this.#city = city;
    this.#paintings = paintings;
    this.#index = new BuildingIndex(city.buildings);
  }

  addWalls(builder: MeshBuilder, plan: BuildingPlan): void {
    const facade = new FacadeBuilder(builder, plan, this.#paintings);
    for (const ring of plan.rings) {
      ring.forEach((a, i) => this.#addWall(facade, plan, a, ring[(i + 1) % ring.length]));
    }
  }

  partySides({ rings, building }: BuildingPlan): boolean[][] {
    return rings.map((ring) => ring.map((a, i) => this.#neighbourBeyond(frameOf(a, ring[(i + 1) % ring.length]), building) !== undefined));
  }

  #addWall(facade: FacadeBuilder, plan: BuildingPlan, a: Point, b: Point): void {
    const frame = frameOf(a, b);
    const { length } = frame;
    if (length < 0.01) return;
    const neighbour = this.#neighbourBeyond(frame, plan.building);
    if (neighbour) {
      this.#addPartyWall(facade, plan, frame, neighbour.topY);
      return;
    }
    const street = plan.isRaised || length < MIN_STREET_WALL_M ? undefined : this.#streetBefore(frame);
    if (street) this.#addStreetWall(facade, plan, frame, street);
    else this.#addSideWall(facade, plan, frame);
  }

  #addPartyWall(facade: FacadeBuilder, plan: BuildingPlan, frame: WallFrame, neighbourTop: number): void {
    const { floorY, baseY } = plan.building;
    const seam = Math.max(baseY, floorY + Math.ceil((neighbourTop - floorY) / plan.storey) * plan.storey);
    const hasWindows = plan.eavesY - seam > plan.storey * MIN_OPEN_STOREYS && frame.length >= style.minWindowWallM;
    facade.plainWall(frame, baseY, hasWindows ? seam : plan.eavesY);
    if (hasWindows) facade.windowWall(frame, 0, frame.length, seam, plan.eavesY);
  }

  #addSideWall(facade: FacadeBuilder, plan: BuildingPlan, frame: WallFrame): void {
    const { floorY, baseY } = plan.building;
    const ground = plan.isRaised ? baseY : this.#groundBefore(frame, 0.5);
    const firstStorey = Math.floor((ground - floorY) / plan.storey + STOREY_SNAP);
    const start = Math.min(plan.eavesY, Math.max(baseY, floorY + firstStorey * plan.storey));
    if (plan.isRaised && !plan.building.isUpper) this.#addColumns(facade, plan, frame);
    if (plan.isRaised) facade.plainWall(frame, baseY, start);
    else facade.foundation(frame, 0, frame.length, baseY, start);
    if (frame.length < style.minWindowWallM) facade.plainWall(frame, start, plan.eavesY, FOOT_SHADE);
    else facade.windowWall(frame, 0, frame.length, start, plan.eavesY);
  }

  #addColumns(facade: FacadeBuilder, plan: BuildingPlan, frame: WallFrame): void {
    const { spacingM, insetM, roadGapM } = style.columns;
    const count = Math.floor(frame.length / spacingM);
    for (let i = 0; i < count; i++) {
      const along = ((i + 0.5) / count) * frame.length;
      const x = frame.a.x + frame.alongX * along - frame.outX * insetM;
      const z = frame.a.z + frame.alongZ * along - frame.outZ * insetM;
      if (this.#city.roads.isClearOfRoads({ x, z }, roadGapM)) facade.column({ x, z }, this.#city.ground.terrain.at(x, z), plan.building.baseY);
    }
  }

  #addStreetWall(facade: FacadeBuilder, plan: BuildingPlan, frame: WallFrame, street: Street): void {
    const count = Math.max(1, Math.round(frame.length / style.bayWidthM));
    const designs = groundDesignsFor(plan, count, street.rank);
    const hasBays = plan.bay !== "" && street.setback >= style.projection.minSetbackM;
    const shift = Math.floor(plan.random() * 2);
    designs.forEach((design, i) => {
      const column = { left: (frame.length * i) / count, right: (frame.length * (i + 1)) / count, design };
      this.#addStreetColumn(facade, plan, frame, { ...column, hasBay: hasBays && (count === 1 || (i + shift) % 2 === 0) }, street);
    });
    if (plan.hasCornice) facade.cornice(frame);
  }

  #addStreetColumn(facade: FacadeBuilder, plan: BuildingPlan, frame: WallFrame, column: Column, street: Street): void {
    const { baseY, floorY } = plan.building;
    const { left, right, design } = column;
    const ground = Math.max(baseY, this.#groundBefore(frame, (left + right) / 2 / frame.length));
    const doorTop = Math.min(plan.eavesY, ground + plan.doorBand);
    const storeys = Math.ceil((doorTop - floorY) / plan.storey - 0.08);
    const upperY = Math.min(plan.eavesY, floorY + storeys * plan.storey);
    facade.foundation(frame, left, right, baseY, ground);
    facade.groundFloor(frame, left, right, ground, doorTop, design);
    if (upperY > doorTop) facade.plainPanel(frame, left, right, doorTop, upperY);
    if (isShopFront(design) && street.setback > style.projection.minSetbackM) facade.awning(frame, left, right, ground);
    if (plan.eavesY - upperY < plan.storey * 0.6) {
      facade.plainPanel(frame, left, right, upperY, plan.eavesY);
      return;
    }
    if (!column.hasBay) {
      facade.windowWall(frame, left, right, upperY, plan.eavesY);
      return;
    }
    facade.plainPanel(frame, left, right, upperY, plan.eavesY);
    facade.bayWindow(frame, (left + right) / 2, right - left, upperY);
  }

  #groundBefore({ a, length, alongX, alongZ, outX, outZ }: WallFrame, t: number): number {
    const x = a.x + alongX * length * t + outX * GROUND_PROBE_M;
    const z = a.z + alongZ * length * t + outZ * GROUND_PROBE_M;
    return this.#city.ground.terrain.at(x, z);
  }

  #neighbourBeyond({ a, length, alongX, alongZ, outX, outZ }: WallFrame, self: PlacedBuilding): PlacedBuilding | undefined {
    const x = a.x + (alongX * length) / 2 + outX * PARTY_PROBE_M;
    const z = a.z + (alongZ * length) / 2 + outZ * PARTY_PROBE_M;
    const neighbour = this.#index.at({ x, z });
    return neighbour === self ? undefined : neighbour;
  }

  #streetBefore({ a, length, alongX, alongZ, outX, outZ }: WallFrame): Street | undefined {
    const middle = { x: a.x + (alongX * length) / 2, z: a.z + (alongZ * length) / 2 };
    for (const { edge, s, distance: gap } of this.#city.roads.hitsNear(middle, style.streetReachM)) {
      const setback = gap - edge.halfWidth;
      if (setback > style.streetSetbackM || edge.isBridge) continue;
      const nearest = edge.line.at(s);
      const facing = ((nearest.x - middle.x) * outX + (nearest.z - middle.z) * outZ) / Math.max(gap, 0.01);
      if (facing > FACING_COSINE) return { rank: edge.rank, setback };
    }
    return undefined;
  }
}

function frameOf(a: Point, b: Point): WallFrame {
  const length = distance(a, b);
  const [alongX, alongZ] = [(b.x - a.x) / (length || 1), (b.z - a.z) / (length || 1)];
  return { a, length, alongX, alongZ, outX: alongZ, outZ: -alongX };
}
