import text from "../../config/text/rush.json";
import { planRush } from "../course/rush-chain";
import type { Anchor, RaceRequest, RaceSetup } from "../course/types";
import type { Area } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";

export type RushChoice = { area: Area; network: RoadNetwork; setup: RaceSetup; closedEdges: ReadonlySet<number>; start?: Anchor };

export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function requestRush({ area, network, setup, closedEdges, start }: RushChoice, seed: number): RaceRequest | undefined {
  const course = planRush(network, { speed: setup.speed, traffic: setup.traffic, closedEdges, start, seed });
  if (!course) return undefined;
  const { draft, route, plan } = course;
  return { area, network, draft, route, rules: "open", setup: { ...setup, rivals: 0 }, courseName: text.name, rush: plan };
}
