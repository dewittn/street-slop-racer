import type { Material, Mesh } from "three";
import type { City } from "../../world/city";
import { junctionRadius } from "../../world/road-network";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { linear, look, type Rgb } from "./look";
import { MeshBuilder, type Surface } from "./mesh-builder";
import type { StreetFrame, StreetSpan } from "./street-frame";
import type { StreetPlan } from "./street-plan";
import { photoLayer } from "./surface/photo-files";

type Corner = { offset: number; rise: number };
type Beam = { corners: readonly Corner[]; colour: Rgb };

const { bridges: style } = look;
const CONCRETE: Surface = { photo: photoLayer("concrete") };
const RAIL_TRIM_M = 2;
const PIER_HALF_M = 0.7;
const PIER_ROAD_GAP_M = 1.2;
const POST_M = 0.09;

export class BridgeMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #plan: StreetPlan;
  readonly #mesher: BridgeMesher;
  readonly #look: MeshLook;

  constructor(city: City, plan: StreetPlan, material: Material) {
    this.#plan = plan;
    this.#mesher = new BridgeMesher(city);
    this.#look = { name: "bridges", material, castShadow: true, receiveShadow: true };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const spans = this.#plan.spansAt(key).filter(({ frame }) => frame.edge.isBridge);
    if (spans.length === 0) return [];
    const builder = new MeshBuilder();
    return [...inBatches(spans, 1, (span) => this.#mesher.addSpan(builder, span)), showing(show, builder, this.#look)];
  }
}

class BridgeMesher {
  readonly #city: City;

  constructor(city: City) {
    this.#city = city;
  }

  addSpan(builder: MeshBuilder, { frame, from, to }: StreetSpan): void {
    const { edge } = frame;
    builder.covered(CONCRETE).shaded(1);
    this.#sweep(builder, frame, frame.rowsBetween(from, to), slabBeam(edge.halfWidth));
    const network = this.#city.network;
    const start = Math.max(from, RAIL_TRIM_M, junctionRadius(network, edge.from));
    const end = Math.min(to, edge.line.length - Math.max(RAIL_TRIM_M, junctionRadius(network, edge.to)));
    for (const run of this.#raisedRuns(frame, frame.rowsBetween(start, Math.max(start, end)))) {
      for (const beam of railBeams(edge.halfWidth)) this.#sweep(builder, frame, run, beam);
      this.#addPosts(builder, frame, run);
    }
    this.#addPiers(builder, { frame, from, to });
  }

  #clearanceAt(frame: StreetFrame, s: number): number {
    const pose = frame.poseAt(s);
    return frame.heightAt(pose, s) - this.#city.ground.terrain.at(pose.x, pose.z);
  }

  #raisedRuns(frame: StreetFrame, rows: readonly number[]): number[][] {
    const runs: number[][] = [];
    let run: number[] = [];
    for (const s of rows) {
      if (this.#clearanceAt(frame, s) >= style.railNeededAboveM) {
        run.push(s);
        continue;
      }
      if (run.length > 1) runs.push(run);
      run = [];
    }
    if (run.length > 1) runs.push(run);
    return runs;
  }

  #sweep(builder: MeshBuilder, frame: StreetFrame, rows: readonly number[], { corners, colour }: Beam): void {
    builder.tinted(colour);
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length];
      const across = to.offset - from.offset;
      const up = to.rise - from.rise;
      const length = Math.hypot(across, up) || 1;
      let previous: [number, number] | undefined;
      for (const s of rows) {
        const pose = frame.poseAt(s);
        const y = frame.heightAt(pose, s);
        builder.facing((-pose.dirZ * -up) / length, across / length, (pose.dirX * -up) / length);
        const at = ({ offset, rise }: Corner) =>
          builder.vertex(pose.x - pose.dirZ * offset, y + rise, pose.z + pose.dirX * offset);
        const pair: [number, number] = [at(from), at(to)];
        if (previous) builder.quad(previous[0], previous[1], pair[1], pair[0]);
        previous = pair;
      }
    });
  }

  #addPosts(builder: MeshBuilder, frame: StreetFrame, rows: readonly number[]): void {
    const { barrierHeightM, barrierThicknessM, railHeightM } = style;
    const height = railHeightM - barrierHeightM;
    const reach = frame.edge.halfWidth + barrierThicknessM / 2;
    builder.tinted(linear(style.rail));
    for (const s of rows) {
      const pose = frame.poseAt(s);
      const y = frame.heightAt(pose, s) + barrierHeightM + height / 2;
      for (const offset of [-reach, reach]) {
        builder.box(pose.x - pose.dirZ * offset, y, pose.z + pose.dirX * offset, POST_M, height, POST_M);
      }
    }
  }

  #addPiers(builder: MeshBuilder, { frame, from, to }: StreetSpan): void {
    const { line } = frame.edge;
    const count = Math.floor(line.length / style.pierSpacingM);
    for (let i = 1; i <= count; i++) {
      const s = (line.length * i) / (count + 1);
      if (s < from || s >= to) continue;
      const clearance = this.#clearanceAt(frame, s);
      const pose = frame.poseAt(s);
      const isOverRoad = this.#city.roads
        .hitsNear(pose, PIER_ROAD_GAP_M + frame.edge.halfWidth * 2)
        .some(({ edge, distance }) => !edge.isBridge && distance < edge.halfWidth + PIER_HALF_M + PIER_ROAD_GAP_M);
      if (clearance < style.pierMinHeightM || isOverRoad) continue;
      const height = clearance - style.slabM + 1;
      const top = frame.heightAt(pose, s) - style.slabM;
      builder.tinted(linear(style.underside));
      builder.box(pose.x, top - height / 2, pose.z, PIER_HALF_M * 2, height, PIER_HALF_M * 2);
    }
  }
}

function slabBeam(halfWidth: number): Beam {
  const reach = halfWidth + style.overhangM;
  const top = look.streets.lifts.asphalt - style.slabGapM;
  const corners = [
    { offset: -reach, rise: top },
    { offset: reach, rise: top },
    { offset: reach, rise: -style.slabM },
    { offset: -reach, rise: -style.slabM },
  ];
  return { corners, colour: linear(style.concrete) };
}

function railBeams(halfWidth: number): Beam[] {
  const { barrierHeightM, barrierThicknessM, railHeightM } = style;
  return [-1, 1].flatMap((side) => {
    const centre = side * (halfWidth + barrierThicknessM / 2);
    return [
      { corners: boxCorners(centre, barrierThicknessM, 0, barrierHeightM), colour: linear(style.concrete) },
      { corners: boxCorners(centre, 0.1, railHeightM - 0.1, railHeightM), colour: linear(style.rail) },
    ];
  });
}

function boxCorners(centre: number, width: number, bottom: number, top: number): Corner[] {
  return [
    { offset: centre - width / 2, rise: top },
    { offset: centre + width / 2, rise: top },
    { offset: centre + width / 2, rise: bottom },
    { offset: centre - width / 2, rise: bottom },
  ];
}
