import roads from "../../../config/roads.json";
import type { City, DrivingSide } from "../../world/city";
import type { RoadEdge } from "../../world/road-network";
import type { ChunkField } from "./chunk-field";
import type { JunctionShapes } from "./junction-shapes";
import { linear, look, type Rgb } from "./look";
import type { Surface } from "./mesh-builder";
import { layStrip, type StreetFrame, type Uv } from "./street-frame";
import { isBrickLane, type StreetFrames } from "./street-mesh";
import { photoLayer } from "./surface/photo-files";

type LanePlan = { left: number; right: number; divider: number | undefined; dashes: number[] };
type End = { isStart: boolean; reach: number; isSignalled: boolean };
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
  readonly #frames: StreetFrames;
  readonly #shapes: JunctionShapes;
  readonly #field: ChunkField;

  constructor(city: City, frames: StreetFrames, shapes: JunctionShapes, field: ChunkField) {
    this.#city = city;
    this.#frames = frames;
    this.#shapes = shapes;
    this.#field = field;
  }

  build(): void {
    for (const frame of this.#frames.values()) {
      if (frame.edge.rank > 0) this.#paintStreet(frame);
    }
  }

  #paintStreet(frame: StreetFrame): void {
    const { edge } = frame;
    const lanes = planLanes(edge, this.#city.drivingSide);
    const [start, end] = [this.#endOf(edge, true), this.#endOf(edge, false)];
    for (const side of [start, end]) {
      if (side.isSignalled) this.#paintCrossing(frame, side, lanes);
    }
    const from = this.#lineStart(start);
    const to = edge.line.length - this.#lineStart(end);
    if (to - from < MIN_LINE_M || isBrickLane(edge)) return;
    this.#paintCentre(frame, lanes, from, to);
    for (const offset of lanes.dashes) this.#paintDashes(frame, offset, from, to);
    if (edge.rank >= style.edgeLineRank) this.#paintEdges(frame, lanes, from, to);
  }

  #endOf(edge: RoadEdge, isStart: boolean): End {
    const nodeId = isStart ? edge.from : edge.to;
    const isSignalled = this.#city.signals.junctions.has(nodeId) && edge.hasTraffic;
    return { isStart, isSignalled, reach: this.#shapes.markingReach({ edge, isStart }, isSignalled) };
  }

  #lineStart({ reach, isSignalled }: End): number {
    const { setbackM, depthM, stopGapM, stopLineM } = style.crosswalk;
    if (isSignalled) return reach + setbackM + depthM + stopGapM + stopLineM;
    return reach > 0 ? reach + style.junctionGapM : 0;
  }

  #paintCrossing(frame: StreetFrame, end: End, lanes: LanePlan): void {
    const { edge } = frame;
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
      this.#paintLine(frame, { ...along(near, far), offset, width: stripeM, colour });
    }
    const arrival = arrivalLanes(edge, end.isStart, this.#city.drivingSide, lanes);
    if (!arrival) return;
    const [left, right] = arrival;
    const stop = along(far + stopGapM, far + stopGapM + stopLineM);
    this.#paintLine(frame, { ...stop, offset: (left + right) / 2, width: right - left, colour });
  }

  #paintCentre(frame: StreetFrame, { divider }: LanePlan, from: number, to: number): void {
    if (divider === undefined) return;
    const colour = linear(style.yellow);
    const isDouble = frame.edge.rank >= style.doubleCentreRank;
    const shift = isDouble ? (style.lineM + style.centreGapM) / 2 : 0;
    const width = style.lineM;
    this.#paintLine(frame, { from, to, offset: divider - shift, width, colour });
    if (isDouble) this.#paintLine(frame, { from, to, offset: divider + shift, width, colour });
  }

  #paintDashes(frame: StreetFrame, offset: number, from: number, to: number): void {
    const colour = linear(style.white);
    const pitch = style.dashM + style.dashGapM;
    for (let s = from; s + style.dashM * 0.5 < to; s += pitch) {
      this.#paintLine(frame, { from: s, to: Math.min(to, s + style.dashM), offset, width: style.lineM, colour });
    }
  }

  #paintEdges(frame: StreetFrame, { left, right }: LanePlan, from: number, to: number): void {
    const white = linear(style.white);
    const leftColour = frame.edge.isOneway ? linear(style.yellow) : white;
    this.#paintLine(frame, { from, to, offset: left, width: style.lineM, colour: leftColour });
    this.#paintLine(frame, { from, to, offset: right, width: style.lineM, colour: white });
  }

  #paintLine(frame: StreetFrame, { from, to, offset, width, colour }: Line): void {
    const uv: Uv = (_, s, across) => [across, s];
    const count = Math.max(1, Math.ceil(width / look.streets.columnM));
    const columns = Array.from({ length: count + 1 }, (_, i) => ({ offset: offset - width / 2 + (width * i) / count, colour }));
    layStrip(this.#field, frame, { from, to, columns, lift: look.streets.lifts.markings, surface: ROAD_PAINT, uv });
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
