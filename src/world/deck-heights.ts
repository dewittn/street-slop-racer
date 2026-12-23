import settings from "../../config/bridges.json";
import { DeckGraph, isOver, LEAST_LIFT_M, profileOf, type DeckEdge, type Spot } from "./deck-graph";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { SurfaceContacts } from "./surface-contacts";
import type { Terrain } from "./terrain";

type Stack = { above: ReadonlyMap<number, number>; below: ReadonlyMap<number, number> };
type Under = { index: number; heightNow: () => number; below?: Spot };
type Crossing = { profile: ReturnType<typeof profileOf>; under: Under[]; room: number };

const STACK_REACH_M = 150;
const CONTRADICTION_M = 40;

const { wantedM, leastM, passableM } = settings.clearance;
const ROUNDS = 4;
const FIRST_PASSES = 500;
const NEXT_PASSES = 120;
const PUSH = 1.85;
const SETTLED_M = 0.001;

export class DeckHeights {
  readonly #graph: DeckGraph;
  readonly #terrain: Terrain;
  readonly #heights: Float64Array;
  readonly #floors: Float64Array;
  readonly #reachable: Float64Array;
  readonly #crossings: Crossing[];

  constructor(network: RoadNetwork, contacts: SurfaceContacts, edges: readonly RoadEdge[], terrain: Terrain) {
    this.#terrain = terrain;
    this.#graph = new DeckGraph(network, contacts, edges, terrain);
    this.#heights = this.#graph.ground.map((ground) => ground + LEAST_LIFT_M);
    this.#floors = this.#heights.slice();
    this.#reachable = this.#findReachable();
    this.#crossings = this.#sortStacks(this.#graph.edges.flatMap((deck) => this.#crossingsOver(deck)));
    this.#solve();
  }

  along(edgeId: number): number[] {
    const deck = this.#graph.deckOf(edgeId);
    if (!deck) throw new Error(`Road ${edgeId} has no deck.`);
    return deck.poses.map((_, i) => this.#heights[this.#graph.indexAt(deck, i)]);
  }

  #solve(): void {
    const base = this.#floors.slice();
    for (let round = 0; round < ROUNDS; round++) {
      this.#floors.set(base);
      for (const crossing of this.#crossings) this.#raise(crossing);
      this.#relax(round === 0 ? FIRST_PASSES : NEXT_PASSES);
    }
    for (const crossing of this.#crossings) this.#levelWhereLow(crossing);
    this.#relax(NEXT_PASSES);
  }

  #findReachable(): Float64Array {
    const { edges, fixed, ground } = this.#graph;
    const highest = ground.map((height, i) => (fixed[i] ? height : Infinity));
    let hasChanged = true;
    while (hasChanged) hasChanged = edges.map((deck) => this.#climbAlong(deck, highest)).includes(true);
    return highest;
  }

  #climbAlong(deck: DeckEdge, highest: Float64Array): boolean {
    const rise = profileOf(deck.edge).steepest * deck.step;
    const there = deck.poses.map((_, i) => this.#graph.indexAt(deck, i));
    let hasChanged = false;
    for (const way of [there, [...there].reverse()]) {
      for (let i = 1; i < way.length; i++) {
        const reach = highest[way[i - 1]] + rise;
        if (reach >= highest[way[i]] - SETTLED_M) continue;
        highest[way[i]] = reach;
        hasChanged = true;
      }
    }
    return hasChanged;
  }

  #crossingsOver(deck: DeckEdge): Crossing[] {
    const profile = profileOf(deck.edge);
    const open = new Map<number, { crossing: Crossing; last: number }>();
    const found: Crossing[] = [];
    deck.contacts.forEach((contacts, i) => {
      for (const contact of contacts) {
        const { edge, s } = contact;
        if (!isOver(deck.edge, contact)) continue;
        const under = { index: this.#graph.indexAt(deck, i), ...this.#roadAt(edge, s) };
        const known = open.get(edge.id);
        const crossing = known && known.last === i - 1 ? known.crossing : { profile, under: [], room: wantedM };
        if (crossing.under.length === 0) found.push(crossing);
        crossing.under.push(under);
        open.set(edge.id, { crossing, last: i });
      }
    });
    return found;
  }

  #roadAt(edge: RoadEdge, s: number): Omit<Under, "index"> {
    const other = this.#graph.deckOf(edge.id);
    if (other) {
      const below = this.#graph.between(other, s);
      const { a, b, share } = below;
      return { below, heightNow: () => this.#heights[a] + (this.#heights[b] - this.#heights[a]) * share };
    }
    const { x, z } = edge.line.at(s);
    const height = this.#terrain.at(x, z);
    return { heightNow: () => height };
  }

  #sortStacks(crossings: readonly Crossing[]): Crossing[] {
    const loose = new Set<number>();
    const stacks: Stack[] = [];
    const kept = [...crossings].sort((a, b) => b.under.length - a.under.length).filter((crossing) => {
      const { index, below } = crossing.under[crossing.under.length >> 1];
      if (!below) return true;
      const stack = { above: this.#graph.metresFrom(index, STACK_REACH_M), below: this.#graph.metresFrom(below.a, STACK_REACH_M) };
      for (const around of [stack.above, stack.below]) for (const near of around.keys()) loose.add(near);
      if (stacks.some((other) => overlaps(other.above, stack.below) && overlaps(other.below, stack.above))) return false;
      stacks.push(stack);
      crossing.room = Math.min(wantedM, crossing.profile.steepest * (stack.above.get(below.a) ?? Infinity));
      return true;
    });
    this.#graph.tieTogether(loose);
    return kept;
  }

  #raise({ under, room, profile }: Crossing): void {
    const tops = under.map(({ index, heightNow }) => {
      const lowest = heightNow();
      return { index, lowest, top: Math.min(this.#reachable[index], lowest + room) };
    });
    const clear = tops.filter(({ lowest, top }) => top - lowest >= leastM);
    if (clear.length <= under.length / 2) return;
    for (const { index, top } of clear) this.#lift(index, top);
    for (const { index, top } of new Set([clear[0], clear[clear.length - 1]])) this.#crest(index, top, profile.crestRadiusM);
  }

  #lift(index: number, height: number): void {
    this.#floors[index] = Math.max(this.#floors[index], height);
  }

  #crest(start: number, top: number, radiusM: number): void {
    const furthest = Math.sqrt(2 * radiusM * wantedM);
    for (const [index, metres] of this.#graph.metresFrom(start, furthest)) {
      this.#lift(index, Math.min(this.#reachable[index], top - metres ** 2 / (2 * radiusM)));
    }
  }

  #levelWhereLow({ under }: Crossing): void {
    for (const { index, heightNow } of under) {
      if (this.#heights[index] - heightNow() >= passableM || this.#graph.fixed[index]) continue;
      this.#graph.fixed[index] = 1;
      this.#heights[index] = heightNow();
    }
  }

  #relax(passes: number): void {
    const { count, fixed } = this.#graph;
    for (let pass = 0; pass < passes; pass++) {
      let moved = 0;
      for (let i = 0; i < count; i++) {
        if (fixed[i]) continue;
        const before = this.#heights[i];
        const wanted = before + PUSH * (this.#restingHeight(i) - before);
        const next = Math.min(this.#reachable[i], Math.max(this.#floors[i], wanted));
        this.#heights[i] = next;
        moved = Math.max(moved, Math.abs(next - before));
      }
      if (moved < SETTLED_M) return;
    }
  }

  #restingHeight(index: number): number {
    const { links, pulls, sag } = this.#graph;
    let total = 0;
    let weights = 0;
    let metresAround = 0;
    for (const { to, metres } of links[index]) {
      total += this.#heights[to] / metres;
      weights += 1 / metres;
      metresAround += metres;
    }
    for (const { p, q, fromP, fromQ, weight } of pulls[index]) {
      total += this.#heights[p] * fromP + this.#heights[q] * fromQ;
      weights += weight;
    }
    return (total - (sag[index] * metresAround) / 2) / weights;
  }
}

function overlaps(a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): boolean {
  for (const [index, metres] of a) if (metres < CONTRADICTION_M && (b.get(index) ?? Infinity) < CONTRADICTION_M) return true;
  return false;
}
