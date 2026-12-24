import tuning from "../../config/derby.json";
import text from "../../config/text/derby.json";
import { planFreeDrive } from "./free-drive";
import type { CourseDraft, RaceRequest, RaceSetup, RunChoice, TrafficLevel } from "./types";

const TRAFFIC_INSTEAD_OF_NONE = tuning.trafficInsteadOfNone as TrafficLevel;

export function derbySetup(setup: RaceSetup): RaceSetup {
  return { ...setup, rivals: 0, traffic: setup.traffic === "none" ? TRAFFIC_INSTEAD_OF_NONE : setup.traffic };
}

export function requestDerby({ area, network, setup, closedEdges, start, startHeading }: RunChoice): RaceRequest | undefined {
  const draft: CourseDraft = {
    isCircuit: false, isOpen: true, isFree: true, usesStops: false, laps: 1, start, startHeading, stops: [], closedEdges: new Set(closedEdges),
  };
  const { route } = planFreeDrive(network, draft);
  if (!route) return undefined;
  return { area, network, draft, route: { ...route, isDerby: true }, rules: "open", setup: derbySetup(setup), courseName: text.name };
}
