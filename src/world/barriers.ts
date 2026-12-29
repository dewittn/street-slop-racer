import settings from "../../config/bridges.json";
import { distance, projectOnSegment, segmentsCross } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { BarrierSide, type Stand, type Stretch } from "./barrier-side";
import type { Deck } from "./bridges";
import { Levels } from "./levels";
import { roundMouths } from "./rail-mouths";
import { railRise, RampWalls } from "./ramp-walls";
import type { RoadIndex } from "./road-index";
import { DIRECTION_REACH_M, reachAt, type RoadEdge, type RoadNetwork } from "./road-network";
import type { SurfaceContacts } from "./surface-contacts";
import { BANK_M, type Terrain } from "./terrain";

export type Post = Point & { y: number; foot: number; top: number; bank: number; rise: number; isRaised: boolean };
export type Barrier = { posts: Post[]; side: 1 | -1 };
export type EndWall = { a: Point; b: Point; foot: number; top: number; dirX: number; dirZ: number };
export type Barriers = { runs: readonly Barrier[]; endWalls: readonly EndWall[] };
type Plan = { network: RoadNetwork; roads: RoadIndex; contacts: SurfaceContacts; terrain: Terrain; decks: readonly Deck[] };
type End = { barrier: Barrier; post: Post };

const { slabM } = settings;
const { longestPieceM, neededAboveM, closeGapsM, railHeightM, highwayHeightM, overLandM, tallestM, tallestInOpenM, footingM, sameLevelM } = settings.barriers;
const SIDES = [-1, 1] as const;
const OUTSIDE_M = [1.5, 4, 8];
const BEHIND_M = 1;
const RAIL_FOOT_M = 0.4;
const BEND_M = 0.06;
const MOST_RISE_M = 0.35;
const SAME_HEIGHT_M = 1;
const SAME_RISE = 0.08;
const TOUCHING_M = 0.05;

export function planBarriers({ network, roads, contacts, terrain, decks }: Plan): Barriers {
  const levels = new Levels(terrain, decks);
  const surroundings = { network, levels, ramps: new RampWalls(network) };
  const barriersOf = (edge: RoadEdge): Barrier[] => {
    const sampled = edge.isHighway || edge.isBridge ? contacts.of(edge.id) : undefined;
    if (!sampled) return [];
    return SIDES.flatMap((side) => new BarrierSide(edge, side, sampled, surroundings).stretches().map((stretch) => barrierAlong(edge, side, stretch, levels)));
  };
  const rails = network.edges.filter(({ isHighway }) => !isHighway).flatMap(barriersOf);
  const runs = [...network.edges.filter(({ isHighway }) => isHighway).flatMap(barriersOf), ...rails];
  const isRoadBetween = (a: Point, b: Point, y: number, own?: RoadEdge) =>
    [...roads.edgesNear(a, closeGapsM + distance(a, b))].some((edge) => edge !== own && isCrossedAt(edge, a, b, y, levels));
  const gaps = closeGaps(runs, ({ post }, other) => isRoadBetween(post, other.post, post.y));
  const endWalls = decks.flatMap((deck) => endWallsUnder(deck).filter(({ a, b, top }) => !isRoadBetween(a, b, top, deck.edge)));
  return { runs: [...runs, ...gaps, ...roundMouths(rails, runs, roads, levels)], endWalls };
}

function barrierAlong(edge: RoadEdge, side: 1 | -1, { stands }: Stretch, levels: Levels): Barrier {
  return { side, posts: withoutSpares(stands.map((stand) => postAt(edge, side, stand, levels))) };
}

function postAt(edge: RoadEdge, side: 1 | -1, { s, offset, rise, isUnderRoad }: Stand, levels: Levels): Post {
  const pose = edge.line.smoothAt(s, DIRECTION_REACH_M);
  const across = (right: number) => ({ x: pose.x - pose.dirZ * right * side, z: pose.z + pose.dirX * right * side });
  const point = across(offset);
  const land = levels.landAt(point);
  const outside = OUTSIDE_M.map((metres) => levels.landAt(across(offset + metres)));
  const y = levels.standingOn(edge, s, point);
  const foot = levels.isSolidUnder(edge, s) ? Math.min(y, land, outside[0]) - footingM : y - RAIL_FOOT_M;
  const overLand = Math.min(Math.max(...outside) + overLandM, y + (isUnderRoad ? tallestM : tallestInOpenM));
  const isRaised = y - land >= neededAboveM;
  const behind = Math.max(land, levels.landAt(across(offset + BEHIND_M))) - y;
  const bank = behind >= BANK_M ? behind : 0;
  if (rise < 1 && bank === 0) {
    const share = rise === 0 || isRaised ? Math.max(rise, railRise(edge, y - land)) : rise;
    return { ...point, y, foot, top: y + (isRaised || rise === 0 ? railHeightM : highwayHeightM) * share, bank, rise: share, isRaised };
  }
  return { ...point, y, foot, top: Math.max(y + highwayHeightM, overLand), bank, rise, isRaised };
}

function withoutSpares(posts: readonly Post[]): Post[] {
  const kept = [posts[0]];
  let start = 0;
  for (let i = 2; i < posts.length; i++) {
    if (isStraight(posts, start, i)) continue;
    start = i - 1;
    kept.push(posts[start]);
  }
  return [...kept, posts[posts.length - 1]];
}

function isStraight(posts: readonly Post[], from: number, to: number): boolean {
  const [a, b] = [posts[from], posts[to]];
  if (distance(a, b) > longestPieceM || Math.abs(a.y - b.y) > MOST_RISE_M || a.isRaised !== b.isRaised) return false;
  return posts.slice(from + 1, to).every((post) => {
    const { t, distanceSquared } = projectOnSegment(post, a, b);
    const y = a.y + (b.y - a.y) * t;
    const isAlike = Math.abs(post.rise - a.rise) < SAME_RISE && Math.abs(post.foot - a.foot) < MOST_RISE_M && Math.abs(post.bank - (a.bank + (b.bank - a.bank) * t)) < MOST_RISE_M && Math.abs(post.top - a.top) < SAME_HEIGHT_M && post.isRaised === a.isRaised;
    return isAlike && distanceSquared < BEND_M ** 2 && Math.abs(post.y - y) < BEND_M;
  });
}

function closeGaps(runs: readonly Barrier[], isRoadBetween: (a: End, b: End) => boolean): Barrier[] {
  const grid = new SpatialGrid<End>(closeGapsM);
  const ends = runs.flatMap((barrier) => [barrier.posts[0], barrier.posts[barrier.posts.length - 1]].map((post) => ({ barrier, post })));
  for (const end of ends) grid.insert(end, { minX: end.post.x, maxX: end.post.x, minZ: end.post.z, maxZ: end.post.z });
  const joined = new Set<End>();
  const pairs = ends.flatMap((end) => {
    const near = [...grid.near(end.post.x, end.post.z, closeGapsM)].filter(({ barrier, post }) => {
      return barrier !== end.barrier && Math.abs(post.y - end.post.y) < SAME_HEIGHT_M && distance(post, end.post) < closeGapsM;
    });
    return near.map((other) => ({ end, other, gap: distance(end.post, other.post) }));
  });
  return pairs.sort((a, b) => a.gap - b.gap).flatMap(({ end, other, gap }) => {
    if (joined.has(end) || joined.has(other) || isRoadBetween(end, other)) return [];
    joined.add(end).add(other);
    return gap < TOUCHING_M ? [] : [{ side: end.barrier.side, posts: [end.post, other.post] }];
  });
}

function isCrossedAt(edge: RoadEdge, a: Point, b: Point, y: number, levels: Levels): boolean {
  const { line } = edge;
  const isCrossing = line.points.slice(1).some((next, i) => segmentsCross(a, b, line.points[i], next) !== undefined);
  return isCrossing && Math.abs(levels.heightOn(edge, line.nearest(a).s) - y) < sameLevelM;
}

function endWallsUnder({ edge, line, heights, step, isSolid }: Deck): EndWall[] {
  return isSolid.flatMap((solid, i) => {
    if (i === 0 || solid === isSolid[i - 1]) return [];
    const at = solid ? i : i - 1;
    const [a, b] = SIDES.map((side) => line.offsetAt(at * step, side * reachAt(edge, at * step, side)));
    const around = heights.slice(Math.max(0, at - 1), at + 2);
    if (Math.max(...around) - Math.min(...around) > slabM) return [];
    const top = Math.min(...around) - slabM;
    return [{ a, b, foot: top - settings.solidBelowM - footingM, top, dirX: a.dirX, dirZ: a.dirZ }];
  });
}
