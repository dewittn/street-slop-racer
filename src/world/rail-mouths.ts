import settings from "../../config/bridges.json";
import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { Barrier, Post } from "./barriers";
import type { Levels } from "./levels";
import type { RoadIndex } from "./road-index";
import { reachAt } from "./road-network";

const { railHeightM, footingM, closeGapsM, sameLevelM, mouth } = settings.barriers;
const SEARCH_M = 14;
const SAME_HEIGHT_M = 1;

type End = { barrier: Barrier; post: Post; inner: Post };

export function roundMouths(rails: readonly Barrier[], all: readonly Barrier[], roads: RoadIndex, levels: Levels): Barrier[] {
  const posts = all.flatMap((barrier) => endsOf(barrier));
  return rails.flatMap((barrier) => {
    return endsOf(barrier).flatMap((end) => {
      const isJoined = posts.some(({ barrier: other, post }) => {
        return other !== barrier && distance(post, end.post) < closeGapsM * 2 && Math.abs(post.y - end.post.y) < SAME_HEIGHT_M;
      });
      const curve = isJoined ? [] : curveFrom(end, levels);
      const isClear = curve.length > 0 && curve.slice(1).every((post) => Math.abs(post.y - end.post.y) < mouth.mostDropM && !isOnRoad(post, roads, levels));
      return isClear ? [{ side: barrier.side, posts: curve }] : [];
    });
  });
}

function endsOf(barrier: Barrier): End[] {
  const { posts } = barrier;
  return [
    { barrier, post: posts[0], inner: posts[1] },
    { barrier, post: posts[posts.length - 1], inner: posts[posts.length - 2] },
  ];
}

function curveFrom({ barrier, post, inner }: End, levels: Levels): Post[] {
  const length = distance(post, inner) || 1;
  const onward = { x: (post.x - inner.x) / length, z: (post.z - inner.z) / length };
  const way = post === barrier.posts[0] ? -barrier.side : barrier.side;
  const outward = { x: -onward.z * way, z: onward.x * way };
  const bend = Array.from({ length: mouth.pieces }, (_, i) => {
    const angle = ((i + 1) / mouth.pieces) * (Math.PI / 2);
    const [along, out] = [Math.sin(angle) * mouth.reachM, (1 - Math.cos(angle)) * mouth.reachM];
    const point = { x: post.x + onward.x * along + outward.x * out, z: post.z + onward.z * along + outward.z * out };
    const y = levels.landAt(point);
    return { ...post, ...point, y, foot: y - footingM, top: y + railHeightM, bank: 0 };
  });
  return [post, ...bend];
}

function isOnRoad(post: Point & { y: number }, roads: RoadIndex, levels: Levels): boolean {
  return roads.hitsNear(post, SEARCH_M).some(({ edge, s, side, distance: gap }) => {
    return gap < reachAt(edge, s, side) && Math.abs(levels.heightOn(edge, s) - post.y) < sameLevelM;
  });
}
