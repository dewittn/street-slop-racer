import tuning from "../../config/derby.json";
import text from "../../config/text/derby.json";
import { requestFreeDrive } from "./free-drive";
import type { RaceRequest, RaceSetup, RunChoice, TrafficLevel } from "./types";

const TRAFFIC_INSTEAD_OF_NONE = tuning.trafficInsteadOfNone as TrafficLevel;

export function derbySetup(setup: RaceSetup): RaceSetup {
  return { ...setup, rivals: 0, traffic: setup.traffic === "none" ? TRAFFIC_INSTEAD_OF_NONE : setup.traffic };
}

export function requestDerby(choice: RunChoice, gridM = 0): RaceRequest | undefined {
  const request = requestFreeDrive({ ...choice, setup: derbySetup(choice.setup) }, gridM);
  return request && { ...request, route: { ...request.route, isDerby: true }, courseName: text.name };
}
