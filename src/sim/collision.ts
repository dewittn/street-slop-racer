import physics from "../../config/physics.json";
import type { Point } from "../geo/projection";
import { projectOnSegment } from "../geo/polyline";
import type { SpatialGrid } from "../geo/spatial-grid";
import type { Wall } from "../world/city";

export type Body = Point & { y: number; heading: number; vx: number; vz: number; yawRate: number };
export type Impact = Point & { y: number; speed: number };
export type Heft = { mass: number; steadiness: number };
export type WallImpact = Impact & { directness: number };

const { bodyRadius, bodyOffsets, wallBounce, wallScrub, wallAlign, carBounce, carSpin, maxTravelM } = physics.collision;
const REACH_M = bodyRadius + Math.max(...bodyOffsets);
const BODY_BOTTOM_M = 0.35;
const BODY_TOP_M = 1.3;
const MAX_HEIGHT_GAP_M = 1.7;
const CONTACT_HEIGHT_M = 0.6;
const SCRUB_FULL_SPEED = 22;
const SPIN_FULL_SPEED = 14;

export function travelParts(speed: number, dt: number): number {
  return Math.max(1, Math.ceil((speed * dt) / maxTravelM));
}

export function collideWithWalls(body: Body, grid: SpatialGrid<Wall>): WallImpact | undefined {
  let hardest: WallImpact | undefined;
  for (const offset of bodyOffsets) {
    const centerX = body.x + Math.sin(body.heading) * offset;
    const centerZ = body.z - Math.cos(body.heading) * offset;
    grid.forEachNear(centerX, centerZ, bodyRadius, (wall) => {
      if (body.y + BODY_TOP_M < wall.minY || body.y + BODY_BOTTOM_M > wall.maxY) return;
      const impact = pushFromWall(body, offset, wall);
      if (impact && (!hardest || impact.speed > hardest.speed)) hardest = impact;
    });
  }
  return hardest;
}

function pushFromWall(body: Body, offset: number, { a, b }: Wall): WallImpact | undefined {
  const x = body.x + Math.sin(body.heading) * offset;
  const z = body.z - Math.cos(body.heading) * offset;
  const { t, distanceSquared } = projectOnSegment({ x, z }, a, b);
  if (distanceSquared >= bodyRadius * bodyRadius || distanceSquared === 0) return undefined;

  const contactX = a.x + (b.x - a.x) * t;
  const contactZ = a.z + (b.z - a.z) * t;
  const gap = Math.sqrt(distanceSquared);
  const normalX = (x - contactX) / gap;
  const normalZ = (z - contactZ) / gap;
  body.x += normalX * (bodyRadius - gap);
  body.z += normalZ * (bodyRadius - gap);

  const closing = -(body.vx * normalX + body.vz * normalZ);
  const at = { x: contactX, z: contactZ, y: body.y + CONTACT_HEIGHT_M };
  if (closing <= 0) return { ...at, speed: 0, directness: 0 };
  const directness = closing / Math.hypot(body.vx, body.vz);
  body.vx += normalX * closing * (1 + wallBounce);
  body.vz += normalZ * closing * (1 + wallBounce);
  const scrub = 1 - wallScrub * Math.min(1, closing / SCRUB_FULL_SPEED);
  body.vx *= scrub;
  body.vz *= scrub;
  const push = normalX * Math.cos(body.heading) + normalZ * Math.sin(body.heading);
  body.yawRate += Math.sign(offset) * push * wallAlign * Math.min(1, closing / SPIN_FULL_SPEED);
  return { ...at, speed: closing, directness };
}

export function collideBodies(first: Body, firstHeft: Heft, second: Body, secondHeft: Heft): Impact | undefined {
  if (Math.abs(first.y - second.y) > MAX_HEIGHT_GAP_M) return undefined;
  if (Math.hypot(first.x - second.x, first.z - second.z) > REACH_M * 2) return undefined;
  const contact = deepestContact(first, second);
  if (!contact) return undefined;

  const { normalX, normalZ, depth, firstOffset, secondOffset } = contact;
  const [firstMass, secondMass] = [firstHeft.mass, secondHeft.mass];
  const firstShare = secondMass / (firstMass + secondMass);
  first.x -= normalX * depth * firstShare;
  first.z -= normalZ * depth * firstShare;
  second.x += normalX * depth * (1 - firstShare);
  second.z += normalZ * depth * (1 - firstShare);

  const at = { x: contact.x, z: contact.z, y: first.y + CONTACT_HEIGHT_M };
  const closing = (first.vx - second.vx) * normalX + (first.vz - second.vz) * normalZ;
  if (closing <= 0) return { ...at, speed: 0 };
  const impulse = (closing * (1 + carBounce)) / (1 / firstMass + 1 / secondMass);
  applyImpulse(first, firstHeft, -normalX * impulse, -normalZ * impulse, firstOffset);
  applyImpulse(second, secondHeft, normalX * impulse, normalZ * impulse, secondOffset);
  return { ...at, speed: closing };
}

export function firstRams(first: Body, second: Body, road: Point): boolean {
  const contact = deepestContact(first, second);
  if (!contact) return true;
  const along = ({ vx, vz }: Body) => vx * road.x + vz * road.z;
  const shared = Math.max(0, Math.min(along(first), along(second)));
  const closing = ({ vx, vz }: Body) => (vx - shared * road.x) * contact.normalX + (vz - shared * road.z) * contact.normalZ;
  return closing(first) >= -closing(second);
}

function applyImpulse(body: Body, { mass, steadiness }: Heft, x: number, z: number, offset: number): void {
  const [sin, cos] = [Math.sin(body.heading), Math.cos(body.heading)];
  const forward = (x * sin - z * cos) / mass;
  const sideways = ((x * cos + z * sin) / mass) * (1 - steadiness);
  body.vx += sin * forward + cos * sideways;
  body.vz += -cos * forward + sin * sideways;
  body.yawRate += offset * sideways * carSpin;
}

function deepestContact(first: Body, second: Body) {
  let best:
    | (Point & { depth: number; normalX: number; normalZ: number; firstOffset: number; secondOffset: number })
    | undefined;
  for (const firstOffset of bodyOffsets) {
    const ax = first.x + Math.sin(first.heading) * firstOffset;
    const az = first.z - Math.cos(first.heading) * firstOffset;
    for (const secondOffset of bodyOffsets) {
      const dx = second.x + Math.sin(second.heading) * secondOffset - ax;
      const dz = second.z - Math.cos(second.heading) * secondOffset - az;
      const gap = Math.hypot(dx, dz);
      const depth = bodyRadius * 2 - gap;
      if (depth <= 0 || gap === 0 || (best && depth <= best.depth)) continue;
      const middle = { x: ax + dx / 2, z: az + dz / 2 };
      best = { ...middle, depth, normalX: dx / gap, normalZ: dz / gap, firstOffset, secondOffset };
    }
  }
  return best;
}
