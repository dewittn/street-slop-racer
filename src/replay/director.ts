import settings from "../../config/replay.json";
import type { FilmedPoint } from "./film";
import { findHighlights, type Highlight } from "./highlights";
import { PlayerPath, type Span } from "./player-path";
import { ShotJudge, type Verdict } from "./shot-judge";
import type { Shot, ShotKind, Subject } from "./shots";
import type { Sight } from "./sight";

type Slot = Span & { subject: Subject; mustLastUntil: number; at?: number };
type Site = Slot & { scene: Span };

export const SHOT_KINDS = Object.keys(settings.shots) as ShotKind[];

const { cutting, shots, taste, trackside, helicopter, closeup } = settings;
const { shortest, longest } = cutting;
const PERFECT = 0.03;
const LATER_IDEA_COST = 0.004;
const BEFORE_CUT_S = 1e-4;
const FALLBACK: ShotKind = "chase";
const SIDES = [1, -1] as const;

export class Director {
  readonly #path: PlayerPath;
  readonly #sight: Sight;
  readonly #judge: ShotJudge;
  readonly #highlights: Highlight[];
  readonly #scenes: Span[];

  constructor(path: PlayerPath, sight: Sight, startsAt = path.film.startsAt) {
    this.#path = path;
    this.#sight = sight;
    this.#judge = new ShotJudge(path, sight);
    this.#highlights = findHighlights(path);
    this.#scenes = findScenes(path, startsAt);
  }

  *plan(kinds: readonly ShotKind[] = SHOT_KINDS): Generator<Shot> {
    const recent: ShotKind[] = [];
    for (const scene of this.#scenes) {
      for (let time = scene.from; time < scene.to - 1e-6; ) {
        const slot = this.#nextSlot(time, scene, kinds.length === 1);
        const shot = this.#choose({ ...slot, scene }, kinds, recent);
        recent.unshift(shot.kind);
        time = shot.to;
        yield shot;
      }
    }
  }

  #nextSlot(from: number, scene: Span, isSteady: boolean): Slot {
    const coming = this.#highlights.filter(({ to }) => to > from + shortest / 2 && to > scene.from);
    const [first] = coming;
    if (!first || first.from >= scene.to || first.from > from + shortest) {
      const limit = Math.min(scene.to, first?.from ?? Infinity);
      return { from, to: isSteady ? scene.to : limit, subject: "plain", mustLastUntil: Math.min(limit, from + shortest) };
    }
    let star = first;
    let to = Math.max(first.to, from + shortest);
    for (const next of coming.slice(1)) {
      if (next.from > to || Math.max(to, next.to) - from > longest) continue;
      to = Math.max(to, next.to);
      if (next.weight > star.weight) star = next;
    }
    to = scene.to - to < shortest ? scene.to : to;
    return { from, to: isSteady ? scene.to : to, subject: star.kind, mustLastUntil: Math.min(scene.to, to), at: star.at };
  }

  #choose(site: Site, kinds: readonly ShotKind[], recent: readonly ShotKind[]): Shot {
    const verdicts = kinds.flatMap((kind) => this.#bestOf(kind, site, kinds.length === 1));
    const liked = verdicts.map((verdict) => ({ verdict, score: this.#score(verdict, recent) }));
    const best = liked.sort((a, b) => b.score - a.score)[0];
    if (best && best.verdict.blocked < cutting.blockedSeconds) return best.verdict.shot;
    const [backup] = this.#bestOf(FALLBACK, site, false);
    return backup?.shot ?? { ...site, kind: FALLBACK, to: this.#endFor(FALLBACK, site, false), height: settings.chase.heights[0] };
  }

  #score({ shot, blocked, crowded }: Verdict, recent: readonly ShotKind[]): number {
    const tired = taste.fatigue.reduce((total, cost, i) => total + (recent[i] === shot.kind ? cost : 0), 0);
    return taste[shot.subject][shot.kind] - tired - blocked * taste.blocked - crowded * taste.crowded;
  }

  #bestOf(kind: ShotKind, site: Site, isSteady: boolean): Verdict[] {
    let best: { verdict: Verdict; cost: number } | undefined;
    const to = this.#endFor(kind, site, isSteady && kind !== "trackside");
    const { from, subject, scene, at } = site;
    for (const [i, idea] of this.#ideas(kind, { ...site, to }).entries()) {
      const verdict = this.#judge.judge({ kind, from, to, subject, scene, at, height: 0, ...idea }, Math.min(to, site.mustLastUntil));
      if (!verdict) continue;
      const cost = verdict.blocked * taste.blocked + verdict.crowded * taste.crowded + i * LATER_IDEA_COST;
      if (!best || cost < best.cost) best = { verdict, cost };
      if (verdict.blocked + verdict.crowded < PERFECT) break;
    }
    return best ? [best.verdict] : [];
  }

  #endFor(kind: ShotKind, { from, to, subject, mustLastUntil }: Site, isSteady: boolean): number {
    if (isSteady || (subject !== "plain" && to <= mustLastUntil + 1e-6)) return to;
    const inView = kind === "trackside" ? this.#path.timeToTravel(from, shots.trackside.viewM, to) : Infinity;
    const end = from + Math.max(shortest, Math.min(shots[kind].seconds, inView));
    return to - end < shortest ? to : end;
  }

  #ideas(kind: ShotKind, site: Site): Partial<Shot>[] {
    if (kind === "trackside") return this.#spotsBeside(site);
    if (kind === "helicopter") return helicopter.heights.flatMap((height) => SIDES.map((side) => ({ height, side })));
    if (kind === "closeup") return closeup.mounts.map((_, mount) => ({ mount: (mount + Math.floor(site.from)) % closeup.mounts.length }));
    return settings[kind].heights.map((height) => ({ height }));
  }

  #spotsBeside({ from, to, at, scene }: Site): Partial<Shot>[] {
    const { moments, offsets, offsetPerSpeed, heights, wallGapM, treeGapM, aroundHighlight } = trackside;
    const times = moments.map((share) => from + (to - from) * share);
    if (at !== undefined) times.unshift(...aroundHighlight.map((shift) => at + shift).filter((time) => time > from && time < to));
    const ideas: Partial<Shot>[] = [];
    for (const time of times) {
      const road = this.#path.at(time);
      const { x: dirX, z: dirZ } = this.#path.forwardAt(time, 0.5, scene);
      const closest = this.#path.speedAt(time) * offsetPerSpeed;
      for (const offset of offsets.filter((metres) => metres >= closest || metres === offsets[offsets.length - 1])) {
        for (const side of Math.floor(from) % 2 === 0 ? SIDES : [...SIDES].reverse()) {
          const beside = { x: road.x - dirZ * offset * side, y: road.y + 2, z: road.z + dirX * offset * side };
          const groundY = this.#sight.groundAt(beside);
          const spots: FilmedPoint[] = heights.map((height) => ({ ...beside, y: groundY + height }));
          ideas.push(...spots.filter((spot) => this.#sight.isOpen(spot, wallGapM, treeGapM)).map((spot) => ({ spot })));
        }
      }
    }
    return ideas;
  }
}

function findScenes({ film }: PlayerPath, startsAt: number): Span[] {
  const cuts = film.events.flatMap(({ at, event }) => (event.type === "respawn" && event.isPlayer && at > startsAt ? [at] : []));
  const edges = [startsAt, ...cuts, film.endsAt];
  return edges.slice(1).map((to, i) => ({ from: edges[i], to: to < film.endsAt ? to - BEFORE_CUT_S : to })).filter(({ from, to }) => to - from > film.frameSeconds / 2);
}
