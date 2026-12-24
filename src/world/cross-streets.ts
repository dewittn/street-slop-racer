import type { Point } from "../geo/projection";
import type { RoadEdge, RoadNetwork } from "./road-network";

export type RoadPlace = { edge: RoadEdge; s: number; isForward: boolean };
export type RoadLeg = Pick<RoadPlace, "edge" | "isForward">;
export type Kerbs = { left?: Point; right?: Point };
export type CrossStreet = {
  name: string;
  at: Point;
  kerbs: Kerbs;
  isRaised: boolean;
  metres: number;
  side: "left" | "right" | "both" | "ahead";
  isWanted?: boolean;
};

type Arm = { edge: RoadEdge; isForward: boolean; angle: number; leaving: Point };

const DIRECTION_REACH_M = 15;
const STRAIGHT_RAD = 0.8;
const HAIRPIN_RAD = 2.6;
const SAME_CROSSING_M = 70;
const MAX_JUNCTIONS = 80;

export function roadOnward(network: RoadNetwork, { edge, isForward }: RoadLeg, closed: ReadonlySet<number>): RoadLeg | undefined {
  return straightOn(openArms(network, { edge, isForward }, closed), edge.name);
}

export function crossStreetsAhead(network: RoadNetwork, from: RoadPlace, reachM: number, closed: ReadonlySet<number> = new Set()): CrossStreet[] {
  const found: CrossStreet[] = [];
  let { edge, isForward } = from;
  let metres = isForward ? edge.line.length - from.s : from.s;
  let street = edge.name;
  for (let i = 0; i < MAX_JUNCTIONS && metres <= reachM; i++) {
    const arms = openArms(network, { edge, isForward }, closed);
    const onward = straightOn(arms, edge.name);
    const { x, z } = network.nodes[isForward ? edge.to : edge.from];
    const junction = { at: { x, z }, kerbs: {}, isRaised: edge.isBridge || edge.isRamp, metres };
    const { halfWidth } = edge;
    for (const arm of arms) {
      const { name } = arm.edge;
      if (arm === onward || !name || Math.abs(arm.angle) > HAIRPIN_RAD || name === onward?.edge.name) continue;
      const side = arm.angle > 0 ? "right" : "left";
      addStreet(found, { name, ...junction, side, kerbs: { [side]: kerbOf(junction.at, arm, halfWidth) } });
    }
    if (!onward) break;
    ({ edge, isForward } = onward);
    if (edge.name && street && edge.name !== street) addStreet(found, { name: edge.name, ...junction, side: "ahead" });
    street = edge.name || street;
    metres += edge.line.length;
  }
  return found;
}

function addStreet(found: CrossStreet[], street: CrossStreet): void {
  const known = found.find(({ name, metres }) => name === street.name && street.metres - metres < SAME_CROSSING_M);
  if (!known) {
    found.push(street);
    return;
  }
  known.kerbs = { ...street.kerbs, ...known.kerbs };
  if (known.side !== street.side && known.side !== "ahead") known.side = street.side === "ahead" ? "ahead" : "both";
}

function openArms(network: RoadNetwork, { edge, isForward }: RoadLeg, closed: ReadonlySet<number>): Arm[] {
  return armsAhead(network, edge, isForward).filter((arm) => !closed.has(arm.edge.id));
}

function armsAhead({ nodes, edges }: RoadNetwork, current: RoadEdge, isForward: boolean): Arm[] {
  const node = nodes[isForward ? current.to : current.from];
  const arriving = directionFrom(node, current, !isForward);
  return node.edges
    .filter((id) => id !== current.id)
    .map((id) => {
      const edge = edges[id];
      const leaves = edge.from === node.id;
      const leaving = directionFrom(node, edge, leaves);
      const cross = arriving.z * leaving.x - arriving.x * leaving.z;
      const along = -arriving.x * leaving.x - arriving.z * leaving.z;
      return { edge, isForward: leaves, angle: Math.atan2(cross, along), leaving };
    });
}

function kerbOf({ x, z }: Point, { leaving }: Arm, halfWidth: number): Point {
  const share = halfWidth / Math.hypot(leaving.x, leaving.z);
  return { x: x + leaving.x * share, z: z + leaving.z * share };
}

function directionFrom(node: Point, { line }: RoadEdge, isFromStart: boolean): Point {
  const reach = Math.min(DIRECTION_REACH_M, line.length);
  const { x, z } = line.at(isFromStart ? reach : line.length - reach);
  return { x: x - node.x, z: z - node.z };
}

function straightOn(arms: readonly Arm[], name: string): Arm | undefined {
  const rank = ({ edge, angle }: Arm) => Math.abs(angle) + (edge.name === name ? 0 : STRAIGHT_RAD);
  return arms.filter(({ angle }) => Math.abs(angle) < STRAIGHT_RAD).sort((a, b) => rank(a) - rank(b))[0];
}
