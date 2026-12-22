import * as THREE from "three";

export type ArchShape = { halfWidth: number; height: number; corner: number; leftY: number; rightY: number };
export type ArchPoint = { x: number; y: number; inX: number; inY: number; along: number };

const CORNER_STEPS = 10;
const TOP_STEPS = 12;
const LEG_STEPS = 6;

export function archPath({ halfWidth, height, corner, leftY, rightY }: ArchShape, camber = 0): ArchPoint[] {
  const raw: { x: number; y: number }[] = [];
  const shoulder = height - corner;
  for (let i = 0; i < LEG_STEPS; i++) raw.push({ x: -halfWidth, y: leftY + ((shoulder - leftY) * i) / LEG_STEPS });
  for (let i = 0; i < CORNER_STEPS; i++) {
    const angle = (i / CORNER_STEPS) * (Math.PI / 2);
    raw.push({ x: -halfWidth + corner - Math.cos(angle) * corner, y: shoulder + Math.sin(angle) * corner });
  }
  const inner = halfWidth - corner;
  for (let i = 0; i <= TOP_STEPS; i++) {
    const x = -inner + (2 * inner * i) / TOP_STEPS;
    raw.push({ x, y: height + camber * (1 - (x / inner) ** 2) });
  }
  for (let i = 1; i <= CORNER_STEPS; i++) {
    const angle = (1 - i / CORNER_STEPS) * (Math.PI / 2);
    raw.push({ x: halfWidth - corner + Math.cos(angle) * corner, y: shoulder + Math.sin(angle) * corner });
  }
  for (let i = 1; i <= LEG_STEPS; i++) raw.push({ x: halfWidth, y: shoulder + ((rightY - shoulder) * i) / LEG_STEPS });
  return withInwards(raw);
}

function withInwards(raw: { x: number; y: number }[]): ArchPoint[] {
  let along = 0;
  return raw.map((point, i) => {
    const before = raw[Math.max(0, i - 1)];
    const after = raw[Math.min(raw.length - 1, i + 1)];
    const span = Math.hypot(after.x - before.x, after.y - before.y);
    if (i > 0) along += Math.hypot(point.x - before.x, point.y - before.y);
    return { ...point, inX: (after.y - before.y) / span, inY: -(after.x - before.x) / span, along };
  });
}

export function boxArchGeometry(path: readonly ArchPoint[], thickness: number, depth: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const ringAt = ({ x, y, inX, inY }: ArchPoint): number[][] => {
    const reach = thickness / 2;
    const outer = [x - inX * reach, y - inY * reach];
    const inner = [x + inX * reach, y + inY * reach];
    return [
      [...outer, -depth / 2],
      [...inner, -depth / 2],
      [...inner, depth / 2],
      [...outer, depth / 2],
    ];
  };
  const sideSpans = [thickness, depth, thickness, depth];
  for (let i = 0; i < path.length - 1; i++) {
    const near = ringAt(path[i]);
    const far = ringAt(path[i + 1]);
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      const span = sideSpans[side];
      const corners = [
        { at: near[side], u: path[i].along, v: 0 },
        { at: near[next], u: path[i].along, v: span },
        { at: far[next], u: path[i + 1].along, v: span },
        { at: far[side], u: path[i + 1].along, v: 0 },
      ];
      for (const index of [0, 2, 1, 0, 3, 2]) {
        positions.push(...corners[index].at);
        uvs.push(corners[index].u, corners[index].v);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}
