import { boxOf } from "../geo/polygon";
import type { Pose } from "../geo/polyline";
import type { RoadIndex } from "./road-index";
import type { RoadEdge, RoadNetwork } from "./road-network";

export type Contact = { edge: RoadEdge; s: number; gap: number; isAcross: boolean; isJoined: boolean; joinedFor: number };
export type SampledEdge = { edge: RoadEdge; step: number; poses: readonly Pose[]; contacts: Contact[][] };

type Touch = { sampled: SampledEdge; index: number; contact: Contact };
type Mark = (sampled: SampledEdge | undefined, index: number, other: number, metresLeft: number) => void;

const LEAST_OVERLAP_M = 0.3;
const OTHER_LEVEL_M = 45;
const END_M = 0.5;
const ACROSS_SHARE = 0.55;
const PARALLEL_COSINE = 0.85;

export class SurfaceContacts {
  readonly #network: RoadNetwork;
  readonly #roads: RoadIndex;
  readonly #sampleM: number;
  readonly #sampled = new Map<number, SampledEdge>();

  constructor(network: RoadNetwork, roads: RoadIndex, edges: Iterable<RoadEdge>, sampleM: number) {
    this.#network = network;
    this.#roads = roads;
    this.#sampleM = sampleM;
    for (const edge of edges) this.#sampled.set(edge.id, this.#sample(edge));
    this.#markJoined();
    for (const sampled of this.#sampled.values()) markAcross(sampled);
  }

  get all(): Iterable<SampledEdge> {
    return this.#sampled.values();
  }

  of(edgeId: number): SampledEdge | undefined {
    return this.#sampled.get(edgeId);
  }

  #sample(edge: RoadEdge): SampledEdge {
    const { line, halfWidth } = edge;
    const poses = line.resampled(this.#sampleM);
    const box = boxOf(line.points);
    const widest = 20;
    const reach = halfWidth + widest;
    const near = this.#roads.edgesWithin({ minX: box.minX - reach, maxX: box.maxX + reach, minZ: box.minZ - reach, maxZ: box.maxZ + reach });
    const others = [...near].filter((other) => other.id !== edge.id).map((other) => ({ other, box: boxOf(other.line.points), reach: halfWidth + other.halfWidth - LEAST_OVERLAP_M }));
    const contacts = poses.map((pose) =>
      others.flatMap(({ other, box, reach }): Contact[] => {
        if (pose.x < box.minX - reach || pose.x > box.maxX + reach || pose.z < box.minZ - reach || pose.z > box.maxZ + reach) return [];
        const { s, distance } = other.line.nearest(pose);
        return distance < reach && !isBeyondEnd(pose, halfWidth, other, s) ? [{ edge: other, s, gap: distance, isAcross: false, isJoined: false, joinedFor: 0 }] : [];
      }),
    );
    return { edge, step: line.length / (poses.length - 1), poses, contacts };
  }

  #markJoined(): void {
    const queue: Touch[] = [];
    const mark: Mark = (sampled, index, other, metresLeft) => {
      const contact = sampled?.contacts[index]?.find(({ edge }) => edge.id === other);
      if (!sampled || !contact || metresLeft <= contact.joinedFor) return;
      contact.joinedFor = metresLeft;
      contact.isJoined = true;
      queue.push({ sampled, index, contact });
    };
    for (const sampled of this.#sampled.values()) {
      for (const [index, nodeId] of endsOf(sampled)) {
        for (const other of this.#network.nodes[nodeId].edges) mark(sampled, index, other, OTHER_LEVEL_M);
      }
    }
    for (let touch = queue.pop(); touch; touch = queue.pop()) this.#spread(touch, mark);
  }

  #spread({ sampled, index, contact }: Touch, mark: Mark): void {
    const { nodes } = this.#network;
    const { edge: other, s, joinedFor } = contact;
    const left = joinedFor - (sampled.edge.level === other.level ? 0 : sampled.step);
    mark(sampled, index - 1, other.id, left);
    mark(sampled, index + 1, other.id, left);
    for (const [end, nodeId] of endsOf(sampled)) {
      if (end !== index) continue;
      for (const next of nodes[nodeId].edges) this.#markFrom(nodeId, next, other.id, left, mark);
    }
    if (s < this.#sampleM) for (const next of nodes[other.from].edges) mark(sampled, index, next, left);
    if (s > other.line.length - this.#sampleM) for (const next of nodes[other.to].edges) mark(sampled, index, next, left);
  }

  #markFrom(nodeId: number, edgeId: number, other: number, metresLeft: number, mark: Mark): void {
    const beyond = this.#sampled.get(edgeId);
    if (!beyond) return;
    for (const [end, id] of endsOf(beyond)) if (id === nodeId) mark(beyond, end, other, metresLeft);
  }
}

function endsOf({ edge, poses }: SampledEdge): [number, number][] {
  return [
    [0, edge.from],
    [poses.length - 1, edge.to],
  ];
}

function isBeyondEnd({ x, z, dirX, dirZ }: Pose, halfWidth: number, { line }: RoadEdge, s: number): boolean {
  if (s > END_M && s < line.length - END_M) return false;
  const end = line.at(s);
  const along = Math.abs((x - end.x) * end.dirX + (z - end.z) * end.dirZ);
  const crossing = Math.abs(dirX * end.dirZ - dirZ * end.dirX);
  return along > halfWidth * crossing + END_M;
}

function markAcross({ edge, poses, contacts }: SampledEdge): void {
  const apart = contacts.map((around, i) => around.filter((contact) => isBeside(edge, poses[i], contact)));
  let runs = new Map<number, Contact[]>();
  const spread = (run: Contact[]) => run.forEach((contact) => (contact.isAcross = true));
  contacts.forEach((around, i) => {
    const next = new Map<number, Contact[]>();
    const across = around.filter((contact) => !apart[i].includes(contact));
    for (const contact of around) {
      const run = runs.get(contact.edge.id) ?? [];
      run.push(contact);
      next.set(contact.edge.id, run);
      if (run[0].isAcross || across.some((other) => other === contact || continues(other.edge, contact.edge))) spread(run);
    }
    runs = next;
  });
}

function isBeside(edge: RoadEdge, { dirX, dirZ }: Pose, { edge: other, s, gap }: Contact): boolean {
  const there = other.line.at(s);
  const isParallel = Math.abs(dirX * there.dirX + dirZ * there.dirZ) > PARALLEL_COSINE;
  return isParallel && gap >= (edge.halfWidth + other.halfWidth) * ACROSS_SHARE;
}

function continues(a: RoadEdge, b: RoadEdge): boolean {
  if (a.level !== b.level) return false;
  return a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to;
}
