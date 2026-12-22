export type TilePoint = { x: number; y: number };

type Side = { roomFor: (point: TilePoint) => number };

export function clipRing(ring: readonly TilePoint[], extent: number): TilePoint[] {
  const sides: Side[] = [
    { roomFor: ({ x }) => x },
    { roomFor: ({ x }) => extent - x },
    { roomFor: ({ y }) => y },
    { roomFor: ({ y }) => extent - y },
  ];
  return sides.reduce((points: TilePoint[], side) => clipSide(points, side), [...ring]);
}

function clipSide(points: TilePoint[], { roomFor }: Side): TilePoint[] {
  return points.flatMap((point, i) => {
    const previous = points[(i + points.length - 1) % points.length];
    const [before, now] = [roomFor(previous), roomFor(point)];
    const crossing = before < 0 === now < 0 ? [] : [between(previous, point, before / (before - now))];
    return now < 0 ? crossing : [...crossing, point];
  });
}

function between(a: TilePoint, b: TilePoint, t: number): TilePoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
