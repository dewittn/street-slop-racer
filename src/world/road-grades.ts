import settings from "../../config/road-grades.json";
import type { Point } from "../geo/projection";
import { Abutments } from "./abutments";
import { isOver } from "./deck-graph";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { SurfaceContacts } from "./surface-contacts";

type Sampled = { edge: RoadEdge; pieces: number; inner: number };
type Pick = (a: number, b: number) => number;

const { sampleM, smoothM, underBridgeM } = settings;
const SHARE = 0.5;
const HUMP_PASSES = Math.round(underBridgeM / sampleM);
const SMOOTH_PASSES = Math.ceil((smoothM / sampleM) ** 2 / SHARE);

export class RoadGrades {
  readonly #sampled = new Map<number, Sampled>();
  readonly #indices = new Map<number, number>();
  readonly #links: number[][] = [];
  readonly #isSmooth: boolean[] = [];
  readonly #abutments: Abutments;
  readonly #heightAt: (point: Point) => number;
  #heights: Float64Array<ArrayBufferLike>;

  constructor(network: RoadNetwork, contacts: SurfaceContacts, heightAt: (point: Point) => number) {
    this.#heightAt = heightAt;
    this.#abutments = new Abutments(network, heightAt);
    const under = spotsUnderBridges(contacts);
    const heights: number[] = [];
    for (const edge of network.edges) {
      if (edge.isBridge || !(edge.isHighway || under.has(edge.id))) continue;
      this.#lay(edge, network, (point) => heights.push(heightAt(point)) - 1);
    }
    this.#heights = Float64Array.from(heights);
    this.#dropHumps(under);
    this.#smooth();
  }

  heightOn(edge: RoadEdge, s: number): number | undefined {
    const smooth = this.#smoothOn(edge, s);
    if (!this.#abutments.isRaised(edge)) return smooth;
    return (smooth ?? this.#heightAt(edge.line.at(s))) + this.#abutments.liftAt(edge, s);
  }

  #smoothOn({ id, line }: RoadEdge, s: number): number | undefined {
    const sampled = this.#sampled.get(id);
    if (!sampled) return undefined;
    const position = (Math.min(line.length, Math.max(0, s)) / line.length) * sampled.pieces;
    const i = Math.min(sampled.pieces - 1, Math.floor(position));
    const [from, to] = [this.#heights[this.#indexAt(sampled, i)], this.#heights[this.#indexAt(sampled, i + 1)]];
    return from + (to - from) * (position - i);
  }

  #lay(edge: RoadEdge, { nodes, edges }: RoadNetwork, add: (point: Point) => number): void {
    const poses = edge.line.resampled(sampleM);
    const put = (point: Point, isSmooth: boolean) => {
      this.#links.push([]);
      this.#isSmooth.push(isSmooth);
      return add(point);
    };
    for (const nodeId of [edge.from, edge.to]) {
      if (this.#indices.has(nodeId)) continue;
      const arms = nodes[nodeId].edges;
      this.#indices.set(nodeId, put(nodes[nodeId], arms.length > 1 && arms.every((id) => edges[id].isHighway && !edges[id].isBridge)));
    }
    const inner = this.#links.length;
    for (const pose of poses.slice(1, -1)) put(pose, edge.isHighway);
    const sampled = { edge, pieces: poses.length - 1, inner };
    this.#sampled.set(edge.id, sampled);
    for (let i = 0; i < sampled.pieces; i++) {
      const [a, b] = [this.#indexAt(sampled, i), this.#indexAt(sampled, i + 1)];
      this.#links[a].push(b);
      this.#links[b].push(a);
    }
  }

  #indexAt({ edge, pieces, inner }: Sampled, i: number): number {
    if (i > 0 && i < pieces) return inner + i - 1;
    return this.#indices.get(i === 0 ? edge.from : edge.to) ?? 0;
  }

  #dropHumps(under: ReadonlyMap<number, readonly number[]>): void {
    const opened = this.#spread(this.#spread(this.#heights, Math.min), Math.max);
    for (const [edgeId, spots] of under) {
      const sampled = this.#sampled.get(edgeId);
      if (!sampled) continue;
      const { pieces, edge } = sampled;
      const at = (metres: number) => Math.min(pieces, Math.max(0, Math.round((metres / edge.line.length) * pieces)));
      for (const s of spots) {
        for (let i = at(s - underBridgeM); i <= at(s + underBridgeM); i++) {
          const index = this.#indexAt(sampled, i);
          this.#heights[index] = opened[index];
        }
      }
    }
  }

  #spread(values: Float64Array, pick: Pick): Float64Array {
    let current = values;
    for (let pass = 0; pass < HUMP_PASSES; pass++) {
      const before = current;
      current = before.map((value, i) => this.#links[i].reduce((best, other) => pick(best, before[other]), value));
    }
    return current;
  }

  #smooth(): void {
    let next: Float64Array<ArrayBufferLike> = this.#heights.slice();
    const indices = this.#links.flatMap((_, i) => (this.#isSmooth[i] ? [i] : []));
    for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
      const current = this.#heights;
      for (const i of indices) {
        const around = this.#links[i];
        let total = 0;
        for (const other of around) total += current[other];
        next[i] = current[i] + SHARE * (total / around.length - current[i]);
      }
      [this.#heights, next] = [next, current];
    }
  }
}

function spotsUnderBridges(contacts: SurfaceContacts): Map<number, number[]> {
  const spots = new Map<number, number[]>();
  for (const { edge, contacts: around } of contacts.all) {
    if (!edge.isBridge) continue;
    for (const contact of around.flat()) {
      if (!isOver(edge, contact) || contact.edge.isBridge) continue;
      const known = spots.get(contact.edge.id);
      if (known) known.push(contact.s);
      else spots.set(contact.edge.id, [contact.s]);
    }
  }
  return spots;
}
