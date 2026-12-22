import settings from "../../config/scenery.json";
import { boxOf, isInsidePolygon, signedArea } from "../geo/polygon";
import type { Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { createRandom, rangeOf, type Random } from "../geo/random";
import { BuildingIndex } from "./building-index";
import type { DrivingSide, PlacedBuilding, Prop } from "./city";
import type { Ground } from "./ground";
import type { Landscape, Surface } from "./landscape";
import type { RoadIndex } from "./road-index";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "./road-network";
import { phaseFor, type SignalPlan } from "./signals";

type PropSite = {
  network: RoadNetwork;
  roads: RoadIndex;
  buildings: readonly PlacedBuilding[];
  ground: Ground;
  landscape: Landscape;
  signals: SignalPlan;
  drivingSide: DrivingSide;
};

const SEED = 20461;
const JUNCTION_CLEARANCE_M = 5;
const LAMP_KERB_M = 0.9;
const TREE_KERB_M = 1.7;
const TREE_WALL_GAP_M = 1.3;
const SIGNAL_KERB_M = 0.9;
const SIGNAL_ROAD_GAP_M = 0.3;
const SIGNAL_SETBACKS_M = [0, 3, 6, 9];
const SIGNAL_SIDESTEPS_M = [0, 1, 2, 3, 4];
const RADII = { tree: 0.35, lamp: 0.2, signal: 0.22 };

export function placeProps(site: PropSite): Prop[] {
  return new PropPlacer(site).place();
}

class PropPlacer {
  readonly #site: PropSite;
  readonly #props: Prop[] = [];
  readonly #random: Random = createRandom(SEED);
  readonly #buildings: BuildingIndex<PlacedBuilding>;

  constructor(site: PropSite) {
    this.#site = site;
    this.#buildings = new BuildingIndex(site.buildings);
  }

  place(): Prop[] {
    const { network, landscape } = this.#site;
    this.#placeSignals();
    for (const edge of network.edges) {
      if (!edge.hasSidewalk || edge.isBridge) continue;
      this.#placeLamps(edge);
      this.#placeStreetTrees(edge);
    }
    for (const tree of landscape.trees) this.#addTree(tree);
    for (const surface of landscape.surfaces) this.#plantSurface(surface);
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
        this.#add("signal", pose, heading, 1, { nodeId: junction.nodeId, phase });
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
    this.#alongSidewalk(edge, settings.lampSpacingM, (s) => {
      side = -side;
      const pose = edge.line.offsetAt(s, side * (edge.halfWidth + LAMP_KERB_M));
      const facing = Math.atan2(pose.dirZ * side, pose.dirX * side);
      if (this.#site.roads.isClearOfRoads(pose, 0.4)) this.#add("lamp", pose, facing - Math.PI / 2, 1);
    });
  }

  #placeStreetTrees(edge: RoadEdge): void {
    this.#alongSidewalk(edge, settings.streetTreeSpacingM, (s) => {
      for (const side of [-1, 1]) {
        if (this.#random() > settings.streetTreeChance) continue;
        this.#addTree(edge.line.offsetAt(s, side * (edge.halfWidth + TREE_KERB_M)));
      }
    });
  }

  #alongSidewalk(edge: RoadEdge, spacing: number, visit: (s: number) => void): void {
    const start = junctionRadius(this.#site.network, edge.from) + JUNCTION_CLEARANCE_M;
    const end = edge.line.length - junctionRadius(this.#site.network, edge.to) - JUNCTION_CLEARANCE_M;
    for (let s = start + spacing * 0.3; s < end; s += spacing) visit(s);
  }

  #plantSurface(surface: Surface): void {
    if (surface.kind !== "grass" && surface.kind !== "wood") return;
    const areaPerTree = surface.kind === "wood" ? settings.woodTreeAreaM2 : settings.parkTreeAreaM2;
    const box = boxOf(surface.ring);
    const attempts = ((box.maxX - box.minX) * (box.maxZ - box.minZ)) / areaPerTree;
    if (Math.abs(signedArea(surface.ring)) < areaPerTree) return;
    for (let i = 0; i < attempts; i++) {
      const point = {
        x: rangeOf([box.minX, box.maxX], this.#random),
        z: rangeOf([box.minZ, box.maxZ], this.#random),
      };
      if (isInsidePolygon(point, surface)) this.#addTree(point);
    }
  }

  #addTree(point: Point): void {
    if (this.#props.length >= settings.maxTrees || !this.#isOpenGround(point)) return;
    this.#add("tree", point, this.#random() * Math.PI * 2, rangeOf(settings.treeScale, this.#random));
  }

  #isOpenGround(point: Point): boolean {
    const { network, roads, ground, landscape } = this.#site;
    if (Math.max(Math.abs(point.x), Math.abs(point.z)) > network.half) return false;
    if (landscape.hasCoastline && ground.terrain.at(point.x, point.z) < ground.terrain.seaLevel + 0.5) return false;
    if (landscape.surfaces.some((surface) => surface.kind === "water" && isInsidePolygon(point, surface))) return false;
    if (this.#buildings.at(point) || !roads.isClearOfRoads(point, 0.8)) return false;
    return this.#buildings.gapFrom(point, TREE_WALL_GAP_M) >= TREE_WALL_GAP_M;
  }

  #add(kind: Prop["kind"], { x, z }: Point, heading: number, scale: number, signal?: Prop["signal"]): void {
    const y = this.#site.ground.terrain.at(x, z);
    this.#props.push({ id: this.#props.length, kind, x, z, y, heading, scale, radius: RADII[kind] * scale, signal });
  }
}
