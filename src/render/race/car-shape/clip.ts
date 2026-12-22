export type Corner = number[];

export function clipByEdge(piece: readonly Corner[], gapOf: (corner: Corner) => number): Corner[] {
  return piece.flatMap((current, i) => {
    const next = piece[(i + 1) % piece.length];
    const here = gapOf(current);
    const there = gapOf(next);
    const kept = here >= 0 ? [current] : [];
    if (here >= 0 === there >= 0) return kept;
    const t = here / (here - there);
    kept.push(current.map((value, k) => value + (next[k] - value) * t));
    return kept;
  });
}
