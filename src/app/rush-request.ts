import text from "../../config/text/rush.json";
import { planRush } from "../course/rush-chain";
import type { RaceRequest, RunChoice } from "../course/types";

export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function requestRush({ area, network, setup, ...streets }: RunChoice, seed: number): RaceRequest | undefined {
  const course = planRush(network, { ...streets, speed: setup.speed, traffic: setup.traffic, seed });
  if (!course) return undefined;
  const { draft, route, plan } = course;
  return { area, network, draft, route, rules: "open", setup: { ...setup, rivals: 0 }, courseName: text.name, rush: plan };
}
