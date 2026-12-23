import settings from "../../config/bridges.json";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { Contact, SampledEdge, SurfaceContacts } from "./surface-contacts";
import type { Terrain } from "./terrain";

export type DeckEdge = SampledEdge & { inner: number; from: number; to: number };
export type Spot = { a: number; b: number; share: number };
export type Pull = { p: number; q: number; fromP: number; fromQ: number; weight: number };
type Neighbour = { index: number; other: Spot; isJoined: boolean; weight: number };

export const LEAST_LIFT_M = 0.05;
const SPIKE_SAMPLES = 2;
const BESIDE_WEIGHT = 0.12;
const JOINED_SHARES = { full: 0.55, none: 0.8 };

export class DeckGraph {
  readonly edges: readonly DeckEdge[];
  readonly count: number;
  readonly ground: Float64Array;
  readonly fixed: Uint8Array;
  readonly sag: Float64Array;
  readonly links: { to: number; metres: number }[][] = [];
  readonly pulls: Pull[][] = [];
  readonly #joins: number[][] = [];
  readonly #neighbours: Neighbour[] = [];
  readonly #network: RoadNetwork;
  readonly #byId: ReadonlyMap<number, DeckEdge>;
  readonly #nodes = new Map<number, number>();

  constructor(network: RoadNetwork, contacts: SurfaceContacts, edges: readonly RoadEdge[], terrain: Terrain) {
    this.#network = network;
    this.edges = this.#numbered(edges, contacts);
    this.#byId = new Map(this.edges.map((deck) => [deck.edge.id, deck]));
    this.count = this.#nodes.size + this.edges.reduce((total, { poses }) => total + poses.length - 2, 0);
    this.ground = new Float64Array(this.count);
    this.fixed = new Uint8Array(this.count);
    this.sag = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.links.push([]);
      this.pulls.push([]);
      this.#joins.push([]);
    }
    for (const deck of this.edges) this.#lay(deck, terrain);
    for (const [nodeId, index] of this.#nodes) this.#anchor(nodeId, index, terrain);
    for (const deck of this.edges) this.#meet(deck);
  }

  deckOf(edgeId: number): DeckEdge | undefined {
    return this.#byId.get(edgeId);
  }

  indexAt({ poses, inner, from, to }: DeckEdge, i: number): number {
    if (i === 0) return from;
    return i === poses.length - 1 ? to : inner + i - 1;
  }

  metresFrom(start: number, furthest: number): Map<number, number> {
    const reached = new Map([[start, 0]]);
    const queue = [start];
    const reach = (index: number, metres: number) => {
      if (metres > furthest || metres >= (reached.get(index) ?? Infinity)) return;
      reached.set(index, metres);
      queue.push(index);
    };
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      const gone = reached.get(at) ?? 0;
      for (const { to, metres } of this.links[at]) reach(to, gone + metres);
      for (const index of this.#joins[at]) reach(index, gone);
    }
    return reached;
  }

  tieTogether(loose: ReadonlySet<number>): void {
    for (const { index, other, isJoined, weight } of this.#neighbours) {
      const { a, b, share } = other;
      if (!isJoined && [index, a, b].some((end) => loose.has(end))) continue;
      const [toA, toB] = [weight * (1 - share), weight * share];
      const both = -toA * share;
      this.pulls[index].push({ p: a, q: b, fromP: toA, fromQ: toB, weight });
      this.pulls[a].push({ p: index, q: b, fromP: toA, fromQ: both, weight: toA * (1 - share) });
      this.pulls[b].push({ p: index, q: a, fromP: toB, fromQ: both, weight: toB * share });
    }
  }

  between(deck: DeckEdge, s: number): Spot {
    const position = Math.min(deck.poses.length - 1, Math.max(0, s / deck.step));
    const i = Math.min(deck.poses.length - 2, Math.floor(position));
    return { a: this.indexAt(deck, i), b: this.indexAt(deck, i + 1), share: position - i };
  }

  #numbered(edges: readonly RoadEdge[], contacts: SurfaceContacts): DeckEdge[] {
    const numberOf = (nodeId: number) => {
      const known = this.#nodes.get(nodeId) ?? this.#nodes.size;
      this.#nodes.set(nodeId, known);
      return known;
    };
    const ends = edges.map((edge) => ({ sampled: contacts.of(edge.id), from: numberOf(edge.from), to: numberOf(edge.to) }));
    let inner = this.#nodes.size;
    return ends.flatMap(({ sampled, from, to }) => {
      if (!sampled) return [];
      const deck = { ...sampled, inner, from, to };
      inner += sampled.poses.length - 2;
      return [deck];
    });
  }

  #lay(deck: DeckEdge, terrain: Terrain): void {
    const { poses, step, edge } = deck;
    const sag = 1 / (edge.isBridge ? settings.spanSagRadiusM : profileOf(edge).sagRadiusM);
    const heights = poses.map(({ x, z }) => terrain.at(x, z));
    const ground = edge.isBridge ? withoutSpikes(heights) : heights;
    poses.forEach((_, i) => {
      const index = this.indexAt(deck, i);
      this.ground[index] = ground[i];
      this.sag[index] = Math.max(this.sag[index], sag);
      if (i === 0) return;
      const before = this.indexAt(deck, i - 1);
      this.links[index].push({ to: before, metres: step });
      this.links[before].push({ to: index, metres: step });
    });
  }

  #anchor(nodeId: number, index: number, terrain: Terrain): void {
    const node = this.#network.nodes[nodeId];
    const isLoose = node.edges.every((id) => this.#byId.has(id)) && (node.edges.length > 1 || node.isBoundary);
    this.fixed[index] = isLoose ? 0 : 1;
    this.ground[index] = terrain.at(node.x, node.z);
  }

  #meetsAtGround(deck: RoadEdge, street: RoadEdge): boolean {
    return [deck.from, deck.to].some((nodeId) => nodeId === street.from || nodeId === street.to);
  }

  #meet(deck: DeckEdge): void {
    deck.contacts.forEach((contacts, i) => {
      const index = this.indexAt(deck, i);
      for (const contact of contacts) {
        const { edge, s, isJoined, isAcross } = contact;
        const touching = this.#byId.get(edge.id);
        if (!touching && isJoined && this.#meetsAtGround(deck.edge, edge)) this.fixed[index] = 1;
        if (!touching || (isAcross && !isJoined)) continue;
        const other = this.between(touching, s);
        const weight = isJoined ? overlapOf(deck.edge, contact) : BESIDE_WEIGHT;
        if (weight === 0) continue;
        this.#neighbours.push({ index, other, isJoined, weight });
        if (isJoined) this.#joins[index].push(other.share < 0.5 ? other.a : other.b);
      }
    });
  }
}

function withoutSpikes(heights: readonly number[]): number[] {
  const over = (values: readonly number[], pick: (...values: number[]) => number) =>
    values.map((_, i) => pick(...values.slice(Math.max(0, i - SPIKE_SAMPLES), i + SPIKE_SAMPLES + 1)));
  return over(over(heights, Math.min), Math.max);
}

function overlapOf({ halfWidth }: RoadEdge, { edge, gap }: Contact): number {
  const { full, none } = JOINED_SHARES;
  const share = gap / (halfWidth + edge.halfWidth);
  return Math.min(1, Math.max(0, (none - share) / (none - full)));
}

export function isOver({ level }: RoadEdge, { edge, isJoined, isAcross }: Contact): boolean {
  return isAcross && !isJoined && level > edge.level;
}

export function profileOf({ isHighway }: RoadEdge): typeof settings.highway {
  return isHighway ? settings.highway : settings.street;
}
