import settings from "../../config/bridges.json";
import { DeckBlend } from "./deck-blend";
import { DeckGraph, isOver, LEAST_LIFT_M, profileOf, type DeckEdge, type DeckPlan, type Spot } from "./deck-graph";
import type { RoadEdge } from "./road-network";
import type { Contact } from "./surface-contacts";
import type { Terrain } from "./terrain";

type Stack = { above: ReadonlyMap<number, number>; below: ReadonlyMap<number, number> };
type Under = { index: number; heightNow: () => number; below?: Spot; canSink: boolean };
type Crossing = { profile: ReturnType<typeof profileOf>; under: Under[]; room: number; lower: ReadonlySet<number> };
type Gap = { index: number; lowest: number; top: number; sink: number; below?: Spot };

const STACK_REACH_M = 150;
const CONTRADICTION_M = 40;

const { cutting } = settings;
const { wantedM, leastM, passableM } = settings.clearance;
const ROUNDS = 4;
const FIRST_PASSES = 500;
const NEXT_PASSES = 120;
const PUSH = 1.85;
const SETTLED_M = 0.001;

export class DeckHeights {
  readonly #graph: DeckGraph;
  readonly #terrain: Terrain;
  readonly #lowest: number;
  readonly #heights: Float64Array;
  readonly #resting: Float64Array;
  readonly #floors: Float64Array;
  readonly #ceilings: Float64Array;
  readonly #crossings: Crossing[];
  readonly #blend: DeckBlend;
  #highest: Float64Array;
  #deepest: Float64Array;

  constructor(plan: DeckPlan) {
    this.#terrain = plan.terrain;
    this.#lowest = plan.lowest;
    this.#graph = new DeckGraph(plan);
    this.#heights = this.#graph.ground.map((ground) => ground + LEAST_LIFT_M);
    this.#resting = this.#heights.slice();
    this.#floors = this.#heights.slice();
    this.#ceilings = this.#heights.slice();
    this.#highest = this.#reachFrom(1);
    this.#deepest = this.#reachFrom(-1);
    this.#crossings = this.#sortStacks(this.#graph.edges.flatMap((deck) => this.#crossingsOver(deck)));
    this.#blend = new DeckBlend(this.#graph, this.#resting);
    this.#solve();
  }

  along(edgeId: number): number[] {
    const deck = this.#graph.deckOf(edgeId);
    if (!deck) throw new Error(`Road ${edgeId} has no deck.`);
    return deck.poses.map((_, i) => this.#heights[this.#graph.indexAt(deck, i)]);
  }

  #solve(): void {
    for (let round = 0; round < ROUNDS; round++) {
      this.#makeRoom(this.#crossings);
      this.#relax(round === 0 ? FIRST_PASSES : NEXT_PASSES);
    }
    const open = this.#crossings.filter((crossing) => !this.#isTooLow(crossing));
    if (open.length === this.#crossings.length) return;
    for (const crossing of this.#crossings) if (!open.includes(crossing)) this.#level(crossing);
    this.#highest = this.#reachFrom(1);
    this.#deepest = this.#reachFrom(-1);
    this.#makeRoom(open);
    this.#relax(FIRST_PASSES);
  }

  #makeRoom(crossings: readonly Crossing[]): void {
    const { hold } = this.#graph;
    this.#resting.forEach((height, i) => (this.#floors[i] = hold[i] > 0 ? -Infinity : height));
    this.#ceilings.fill(Infinity);
    const gaps = crossings.map((crossing) => ({ crossing, clear: this.#clearGaps(crossing) })).filter(({ clear }) => clear.length > 0);
    for (const { clear } of gaps) this.#sink(clear);
    for (const { crossing, clear } of gaps) this.#raise(crossing, clear);
  }

  #reachFrom(way: 1 | -1): Float64Array {
    const { edges, fixed } = this.#graph;
    const reach = this.#heights.map((height, i) => (fixed[i] ? height * way : Infinity));
    let hasChanged = true;
    while (hasChanged) hasChanged = edges.map((deck) => this.#climbAlong(deck, reach)).includes(true);
    return reach.map((height, i) => (fixed[i] ? height * way : Math.max(height, this.#resting[i] * way) * way));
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
    const passed = new Set(deck.contacts.flat().filter((contact) => passesOver(deck.edge, contact)).map(({ edge }) => edge.id));
    const lower = new Set([...passed].flatMap((edgeId) => this.#graph.samplesOf(edgeId)));
    deck.contacts.forEach((contacts, i) => {
      for (const contact of contacts) {
        const { edge, s } = contact;
        if (!isOver(deck.edge, contact)) continue;
        const under = { index: this.#graph.indexAt(deck, i), ...this.#roadAt(edge, s) };
        const known = open.get(edge.id);
        const crossing = known && known.last === i - 1 ? known.crossing : { profile, under: [], room: wantedM, lower };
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
      return { below, canSink: edge.isHighway && !edge.isBridge, heightNow: () => at(this.#heights, below) };
    }
    const { x, z } = edge.line.at(s);
    const height = this.#terrain.at(x, z);
    return { canSink: false, heightNow: () => height };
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

  #clearGaps({ under, room }: Crossing): Gap[] {
    const gaps = under.map(({ index, below, canSink, heightNow }) => {
      const lowest = below && canSink ? Math.max(heightNow(), at(this.#resting, below)) : heightNow();
      const top = Math.min(this.#highest[index], lowest + room);
      const missing = Math.min(room, cutting.wantedM) - (top - lowest);
      const sink = below && canSink ? Math.max(0, Math.min(missing, lowest - Math.max(this.#lowest, at(this.#deepest, below)))) : 0;
      return { index, lowest, top, sink, below };
    });
    const clear = gaps.filter(({ lowest, top, sink }) => top - lowest + sink >= leastM);
    return clear.length > under.length / 2 ? clear : [];
  }

  #raise({ profile, lower }: Crossing, clear: readonly Gap[]): void {
    for (const { index, top } of clear) this.#lift(index, top);
    for (const { index, top } of new Set([clear[0], clear[clear.length - 1]])) this.#crest(this.#graph.metresFrom(index, Math.sqrt(2 * profile.crestRadiusM * wantedM), lower), top, profile.crestRadiusM);
  }

  #lift(index: number, height: number): void {
    this.#floors[index] = Math.max(this.#floors[index], height);
    if (height > this.#ceilings[index]) this.#ceilings[index] = Infinity;
  }

  #crest(around: ReadonlyMap<number, number>, top: number, radiusM: number): void {
    for (const [index, metres] of around) {
      const height = Math.min(this.#highest[index], top - metres ** 2 / (2 * radiusM));
      if (height > this.#resting[index]) this.#lift(index, height);
    }
  }

  #sink(clear: readonly Gap[]): void {
    for (const { below, sink } of clear) {
      if (!below || sink === 0) continue;
      const furthest = Math.sqrt(2 * sink * (cutting.sagRadiusM + cutting.crestRadiusM));
      for (const [index, metres] of this.#graph.metresFrom(below.share < 0.5 ? below.a : below.b, furthest)) {
        if (this.#graph.isSpan[index]) continue;
        const height = Math.max(this.#deepest[index], this.#lowest, this.#resting[index] - depthAt(metres, sink, furthest));
        this.#ceilings[index] = Math.min(this.#ceilings[index], height);
        this.#floors[index] = Math.min(this.#floors[index], height);
      }
    }
  }

  #isTooLow({ under }: Crossing): boolean {
    const low = under.filter(({ index, heightNow }) => this.#heights[index] - heightNow() < passableM);
    return low.length > under.length / 2;
  }

  #level({ under }: Crossing): void {
    for (const { index, heightNow } of under) {
      if (this.#graph.fixed[index]) continue;
      this.#graph.fixed[index] = 1;
      this.#heights[index] = heightNow();
    }
  }

  #relax(passes: number): void {
    const { count, fixed } = this.#graph;
    const heights = this.#heights;
    for (let pass = 0; pass < passes; pass++) {
      let moved = 0;
      for (let i = 0; i < count; i++) {
        if (fixed[i]) continue;
        const before = heights[i];
        const wanted = before + PUSH * (this.#blend.restingHeight(heights, i) - before);
        const next = Math.min(this.#highest[i], this.#ceilings[i], Math.max(this.#floors[i], wanted));
        heights[i] = next;
        moved = Math.max(moved, Math.abs(next - before));
      }
      if (moved < SETTLED_M) return;
    }
  }
}

function at(heights: Float64Array, { a, b, share }: Spot): number {
  return heights[a] + (heights[b] - heights[a]) * share;
}

function passesOver({ level, from, to }: RoadEdge, { edge, isAcross }: Contact): boolean {
  return isAcross && level > edge.level && ![edge.from, edge.to].some((nodeId) => nodeId === from || nodeId === to);
}

function depthAt(metres: number, deepest: number, furthest: number): number {
  const { sagRadiusM, crestRadiusM } = cutting;
  const bend = (furthest * sagRadiusM) / (sagRadiusM + crestRadiusM);
  return metres < bend ? deepest - metres ** 2 / (2 * sagRadiusM) : (furthest - metres) ** 2 / (2 * crestRadiusM);
}

function overlaps(a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): boolean {
  for (const [index, metres] of a) if (metres < CONTRADICTION_M && (b.get(index) ?? Infinity) < CONTRADICTION_M) return true;
  return false;
}
