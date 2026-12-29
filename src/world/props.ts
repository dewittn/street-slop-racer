import settings from "../../config/scenery.json";
import type { Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { DrivingSide, Prop } from "./city";
import type { Ground } from "./ground";
import type { RoadIndex } from "./road-index";
import { alongSidewalk, junctionRadius, reachAt, type RoadEdge, type RoadNetwork } from "./road-network";
import { phaseFor, type SignalPlan } from "./signals";

type FixtureSite = {
  network: RoadNetwork;
  roads: RoadIndex;
  ground: Ground;
  signals: SignalPlan;
  drivingSide: DrivingSide;
};

const LAMP_KERB_M = 0.9;
const SIGNAL_KERB_M = 0.9;
const SIGNAL_ROAD_GAP_M = 0.3;
const SIGNAL_SETBACKS_M = [0, 3, 6, 9];
const SIGNAL_SIDESTEPS_M = [0, 1, 2, 3, 4];
const RADII = { lamp: 0.2, signal: 0.22 };

export function placeFixtures(site: FixtureSite): Prop[] {
  return new FixturePlacer(site).place();
}

class FixturePlacer {
  readonly #site: FixtureSite;
  readonly #props: Prop[] = [];

  constructor(site: FixtureSite) {
    this.#site = site;
  }

  place(): Prop[] {
    this.#placeSignals();
    for (const edge of this.#site.network.edges) {
      if (edge.hasSidewalk && !edge.isBridge) this.#placeLamps(edge);
    }
    return this.#props;
  }

  #placeSignals(): void {
    const { network, signals, drivingSide } = this.#site;
    const kerbSide = drivingSide === "right" ? 1 : -1;
    for (const junction of signals.junctions.values()) {
      const radius = junctionRadius(network, junction.nodeId);
      for (const edgeId of network.nodes[junction.nodeId].edges) {
        const edge = network.edges[edgeId];
        const arrives = edge.to === junction.nodeId;
        if ((edge.isOneway && !arrives) || !edge.hasTraffic || edge.line.length < radius + 2) continue;
        const travel = arrives ? 1 : -1;
        const pose = this.#signalSpot(edge, radius, arrives, kerbSide * travel);
        if (!pose) continue;
        const heading = Math.atan2(pose.dirX * travel, -pose.dirZ * travel);
        const phase = phaseFor(junction, pose.dirX, pose.dirZ);
        this.#add("signal", pose, heading, { nodeId: junction.nodeId, phase });
      }
    }
  }

  #signalSpot(edge: RoadEdge, radius: number, arrives: boolean, side: number): Pose | undefined {
    for (const setback of SIGNAL_SETBACKS_M) {
      const gap = radius + 1 + setback;
      if (gap > edge.line.length) return undefined;
      for (const sidestep of SIGNAL_SIDESTEPS_M) {
        const pose = edge.line.offsetAt(arrives ? edge.line.length - gap : gap, side * (edge.halfWidth + SIGNAL_KERB_M + sidestep));
        if (this.#site.roads.isClearOfRoads(pose, SIGNAL_ROAD_GAP_M)) return pose;
      }
    }
    return undefined;
  }

  #placeLamps(edge: RoadEdge): void {
    let side = 1;
    alongSidewalk(this.#site.network, edge, settings.lampSpacingM, (s) => {
      side = -side;
      const pose = edge.line.offsetAt(s, side * (reachAt(edge, s, side) + LAMP_KERB_M));
      const facing = Math.atan2(pose.dirZ * side, pose.dirX * side);
      if (this.#site.roads.isClearOfRoads(pose, 0.4)) this.#add("lamp", pose, facing - Math.PI / 2);
    });
  }

  #add(kind: keyof typeof RADII, { x, z }: Point, heading: number, signal?: Prop["signal"]): void {
    const y = this.#site.ground.terrain.at(x, z);
    this.#props.push({ id: this.#props.length, kind, x, z, y, heading, scale: 1, radius: RADII[kind], signal });
  }
}
