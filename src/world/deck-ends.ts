import type { Nearest } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { Deck } from "./bridges";

const PAST_END_M = 0.01;
const JOINT_M = 1;

export class DeckEnds {
  readonly #widthsAt = new Map<number, number[]>();

  constructor(decks: readonly Deck[]) {
    for (const { edge } of decks) {
      for (const nodeId of [edge.from, edge.to]) this.#widthsAt.set(nodeId, [...(this.#widthsAt.get(nodeId) ?? []), edge.halfWidth]);
    }
  }

  halfWidthAt({ edge, line }: Deck, nearest: Nearest, point: Point): number | undefined {
    const past = Math.abs(metresPastEnd(line, nearest, point));
    if (past === 0) return edge.halfWidth;
    const widths = this.#widthsAt.get(nearest.s > 0 ? edge.to : edge.from) ?? [];
    if (widths.length < 2) return undefined;
    return past < JOINT_M ? edge.halfWidth : Math.min(...widths);
  }
}

export function metresPastEnd(line: Deck["line"], { s, point }: Nearest, { x, z }: Point): number {
  if (s > 0 && s < line.length) return 0;
  const along = (x - point.x) * point.dirX + (z - point.z) * point.dirZ;
  return Math.abs(along) > PAST_END_M ? along : 0;
}
