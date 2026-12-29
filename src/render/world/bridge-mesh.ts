import type { Material, Mesh } from "three";
import settings from "../../../config/bridges.json";
import { hasDeck } from "../../world/bridges";
import type { City } from "../../world/city";
import { Levels } from "../../world/levels";
import { reachAt, widestReach } from "../../world/road-network";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { linear, look, type Rgb } from "./look";
import { MeshBuilder, type Surface } from "./mesh-builder";
import type { StreetFrame, StreetSpan } from "./street-frame";
import type { StreetPlan } from "./street-plan";
import { photoLayer } from "./surface/photo-files";

type Corner = { side: -1 | 1; rise: number };
type Beam = { corners: readonly Corner[]; colour: Rgb };

const { bridges: style } = look;
const { slabM } = settings;
const CONCRETE: Surface = { photo: photoLayer("concrete") };
const SLAB_TOP_M = look.streets.lifts.asphalt - style.slabGapM;
const SLAB: Beam = {
  corners: [
    { side: -1, rise: SLAB_TOP_M },
    { side: 1, rise: SLAB_TOP_M },
    { side: 1, rise: -slabM },
    { side: -1, rise: -slabM },
  ],
  colour: linear(style.concrete),
};
const PIER_HALF_M = 0.7;
const PIER_ROAD_GAP_M = 1.2;

export class BridgeMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #plan: StreetPlan;
  readonly #mesher: BridgeMesher;
  readonly #look: MeshLook;

  constructor(city: City, plan: StreetPlan, material: Material) {
    this.#plan = plan;
    this.#mesher = new BridgeMesher(city);
    this.#look = { name: "bridges", material, castShadow: true, receiveShadow: true, isSolid: true };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const spans = this.#plan.spansAt(key).filter(({ frame }) => hasDeck(frame.edge));
    if (spans.length === 0) return [];
    const builder = new MeshBuilder();
    return [...inBatches(spans, 1, (span) => this.#mesher.addSpan(builder, span)), showing(show, builder, this.#look)];
  }
}

class BridgeMesher {
  readonly #city: City;
  readonly #levels: Levels;

  constructor(city: City) {
    this.#city = city;
    this.#levels = new Levels(city.ground.terrain, city.ground.decks);
  }

  addSpan(builder: MeshBuilder, { frame, from, to }: StreetSpan): void {
    builder.covered(CONCRETE).shaded(1);
    this.#sweep(builder, frame, frame.rowsBetween(from, to), SLAB);
    this.#addSkirts(builder, frame, frame.rowsBetween(from, to));
    this.#addPiers(builder, { frame, from, to });
  }

  #clearanceAt(frame: StreetFrame, s: number): number {
    const pose = frame.poseAt(s);
    return frame.heightAt(pose, s) - this.#city.ground.terrain.at(pose.x, pose.z);
  }

  #addSkirts(builder: MeshBuilder, frame: StreetFrame, rows: readonly number[]): void {
    const { edge } = frame;
    builder.tinted(linear(style.concrete));
    for (const side of [-1, 1]) {
      let previous: [number, number] | undefined;
      for (const s of rows) {
        const pose = frame.poseAt(s);
        const reach = (reachAt(edge, s, side) + style.overhangM) * side;
        const [x, z] = [pose.x - pose.dirZ * reach, pose.z + pose.dirX * reach];
        const top = frame.heightAt(pose, s) - slabM;
        const land = this.#city.ground.terrain.at(x, z) - style.skirtDepthM;
        const isNeeded = this.#levels.isSolidUnder(edge, s) && land < top;
        builder.facing(-pose.dirZ * side, 0, pose.dirX * side);
        const pair: [number, number] | undefined = isNeeded ? [builder.vertex(x, top, z), builder.vertex(x, land, z)] : undefined;
        if (previous && pair) addSide(builder, previous, pair, side);
        previous = pair;
      }
    }
  }

  #sweep(builder: MeshBuilder, frame: StreetFrame, rows: readonly number[], { corners, colour }: Beam): void {
    builder.tinted(colour);
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length];
      const across = Math.sign(to.side - from.side);
      const up = Math.sign(to.rise - from.rise);
      let previous: [number, number] | undefined;
      for (const s of rows) {
        const pose = frame.poseAt(s);
        const y = frame.heightAt(pose, s);
        builder.facing(pose.dirZ * up, across, -pose.dirX * up);
        const at = ({ side, rise }: Corner) => {
          const offset = side * (reachAt(frame.edge, s, side) + style.overhangM);
          return builder.vertex(pose.x - pose.dirZ * offset, y + rise, pose.z + pose.dirX * offset);
        };
        const pair: [number, number] = [at(from), at(to)];
        if (previous) builder.quad(previous[0], previous[1], pair[1], pair[0]);
        previous = pair;
      }
    });
  }

  #addPiers(builder: MeshBuilder, { frame, from, to }: StreetSpan): void {
    const { line } = frame.edge;
    const count = Math.floor(line.length / style.pierSpacingM);
    for (let i = 1; i <= count; i++) {
      const s = (line.length * i) / (count + 1);
      if (s < from || s >= to) continue;
      const clearance = this.#clearanceAt(frame, s);
      const pose = frame.poseAt(s);
      const deckY = frame.heightAt(pose, s);
      const isOverRoad = this.#city.roads
        .hitsNear(pose, PIER_ROAD_GAP_M + widestReach(frame.edge) * 2)
        .some(({ edge, s: at, distance }) => {
          return distance < edge.halfWidth + PIER_HALF_M + PIER_ROAD_GAP_M && deckY - this.#levels.heightOn(edge, at) > slabM;
        });
      if (clearance < style.pierMinHeightM || isOverRoad) continue;
      const height = clearance - slabM + 1;
      const top = deckY - slabM;
      builder.tinted(linear(style.underside));
      builder.box(pose.x, top - height / 2, pose.z, PIER_HALF_M * 2, height, PIER_HALF_M * 2);
    }
  }
}

function addSide(builder: MeshBuilder, [a, b]: [number, number], [c, d]: [number, number], side: number): void {
  if (side > 0) builder.quad(a, c, d, b);
  else builder.quad(a, b, d, c);
}
