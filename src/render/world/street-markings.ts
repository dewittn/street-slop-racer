import roads from "../../../config/roads.json";
import type { City, DrivingSide } from "../../world/city";
import type { RoadEdge } from "../../world/road-network";
import { linear, look, type Rgb } from "./look";
import type { MeshBuilder, Surface } from "./mesh-builder";
import { layStrip, type StreetSpan, type Uv } from "./street-frame";
import { isBrickLane } from "./street-mesh";
import type { StreetPlan } from "./street-plan";
import { photoLayer } from "./surface/photo-files";

type LanePlan = { left: number; right: number; divider: number | undefined; dashes: number[] };
type End = { isStart: boolean; reach: number; isSignalled: boolean };
type Canvas = StreetSpan & { builder: MeshBuilder };
type Line = { from: number; to: number; offset: number; width: number; colour: Rgb };

const { markings: style } = look;
const KERB_CLEARANCE_M = 0.3;
const MIN_LINE_M = 2;
const ROAD_PAINT: Surface = { photo: photoLayer("asphalt") };

function planLanes(edge: RoadEdge, drivingSide: DrivingSide): LanePlan {
  const lanes = edge.lanesForward + edge.lanesBackward;
  const laneWidth = Math.min(roads.laneWidthM, (edge.halfWidth * 2) / lanes);
  const lanesOnRight = drivingSide === "right" ? edge.lanesForward : edge.lanesBackward;
  const lanesLeftOfZero = edge.isOneway ? lanes / 2 : lanes - lanesOnRight;
  const limit = edge.halfWidth - KERB_CLEARANCE_M;
  const offsets = Array.from({ length: lanes + 1 }, (_, i) => (i - lanesLeftOfZero) * laneWidth);
  const inner = offsets.slice(1, -1).filter((offset) => Math.abs(offset) < limit);
  return {
    left: Math.max(-limit, offsets[0]),
    right: Math.min(limit, offsets[lanes]),
    divider: edge.isOneway ? undefined : 0,
    dashes: edge.isOneway ? inner : inner.filter((offset) => offset !== 0),
  };
}

export class MarkingsPainter {
  readonly #city: City;
  readonly #plan: StreetPlan;

  constructor(city: City, plan: StreetPlan) {
    this.#city = city;
    this.#plan = plan;
  }

  paintStreet(span: StreetSpan, builder: MeshBuilder): void {
    const { edge } = span.frame;
    if (edge.rank === 0) return;
    const canvas = { ...span, builder };
    const lanes = planLanes(edge, this.#city.drivingSide);
    const [start, end] = [this.#endOf(edge, true), this.#endOf(edge, false)];
    for (const side of [start, end]) {
      if (side.isSignalled) this.#paintCrossing(canvas, side, lanes);
    }
    const from = this.#lineStart(start);
    const to = edge.line.length - this.#lineStart(end);
    if (to - from < MIN_LINE_M || isBrickLane(edge)) return;
    this.#paintCentre(canvas, lanes, from, to);
    for (const offset of lanes.dashes) this.#paintDashes(canvas, offset, from, to);
    if (edge.rank >= style.edgeLineRank) this.#paintEdges(canvas, lanes, from, to);
  }

  #endOf(edge: RoadEdge, isStart: boolean): End {
    const nodeId = isStart ? edge.from : edge.to;
    const isSignalled = this.#city.signals.junctions.has(nodeId) && edge.hasTraffic;
    return { isStart, isSignalled, reach: this.#plan.shapes.markingReach({ edge, isStart }, isSignalled) };
  }

  #lineStart({ reach, isSignalled }: End): number {
    const { setbackM, depthM, stopGapM, stopLineM } = style.crosswalk;
    if (isSignalled) return reach + setbackM + depthM + stopGapM + stopLineM;
    return reach > 0 ? reach + style.junctionGapM : 0;
  }

  #paintCrossing(canvas: Canvas, end: End, lanes: LanePlan): void {
    const { edge } = canvas.frame;
    const { setbackM, depthM, stripeM, gapM, stopGapM, stopLineM } = style.crosswalk;
    const near = end.reach + setbackM;
    const far = near + depthM;
    if (far + stopGapM + stopLineM > edge.line.length / 2) return;
    const along = (from: number, to: number) =>
      end.isStart ? { from, to } : { from: edge.line.length - to, to: edge.line.length - from };
    const colour = linear(style.white);
    const pitch = stripeM + gapM;
    const count = Math.floor((edge.halfWidth * 2 - 0.4) / pitch);
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * pitch;
      this.#paintLine(canvas, { ...along(near, far), offset, width: stripeM, colour });
    }
    const arrival = arrivalLanes(edge, end.isStart, this.#city.drivingSide, lanes);
    if (!arrival) return;
    const [left, right] = arrival;
    const stop = along(far + stopGapM, far + stopGapM + stopLineM);
    this.#paintLine(canvas, { ...stop, offset: (left + right) / 2, width: right - left, colour });
  }

  #paintCentre(canvas: Canvas, { divider }: LanePlan, from: number, to: number): void {
    if (divider === undefined) return;
    const colour = linear(style.yellow);
    const isDouble = canvas.frame.edge.rank >= style.doubleCentreRank;
    const shift = isDouble ? (style.lineM + style.centreGapM) / 2 : 0;
    const width = style.lineM;
    this.#paintLine(canvas, { from, to, offset: divider - shift, width, colour });
    if (isDouble) this.#paintLine(canvas, { from, to, offset: divider + shift, width, colour });
  }

  #paintDashes(canvas: Canvas, offset: number, from: number, to: number): void {
    const colour = linear(style.white);
    const pitch = style.dashM + style.dashGapM;
    for (let s = from; s + style.dashM * 0.5 < to; s += pitch) {
      this.#paintLine(canvas, { from: s, to: Math.min(to, s + style.dashM), offset, width: style.lineM, colour });
    }
  }

  #paintEdges(canvas: Canvas, { left, right }: LanePlan, from: number, to: number): void {
    const white = linear(style.white);
    const leftColour = canvas.frame.edge.isOneway ? linear(style.yellow) : white;
    this.#paintLine(canvas, { from, to, offset: left, width: style.lineM, colour: leftColour });
    this.#paintLine(canvas, { from, to, offset: right, width: style.lineM, colour: white });
  }

  #paintLine({ frame, builder, ...span }: Canvas, { from, to, offset, width, colour }: Line): void {
    const uv: Uv = (_, s, across) => [across, s];
    const count = Math.max(1, Math.ceil(width / look.streets.columnM));
    const columns = Array.from({ length: count + 1 }, (_, i) => ({ offset: offset - width / 2 + (width * i) / count, colour }));
    layStrip(builder, frame, {
      from: Math.max(from, span.from),
      to: Math.min(to, span.to),
      columns,
      lift: look.streets.lifts.markings,
      surface: ROAD_PAINT,
      uv,
    });
  }
}

function arrivalLanes(edge: RoadEdge, isStart: boolean, side: DrivingSide, lanes: LanePlan): [number, number] | undefined {
  const inset = 0.15;
  const [left, right] = [lanes.left + inset, lanes.right - inset];
  if (edge.isOneway) return isStart ? undefined : [left, right];
  const divider = lanes.divider ?? 0;
  const arrivesOnRight = isStart === (side === "left");
  return arrivesOnRight ? [divider + inset, right] : [left, divider - inset];
}
