import appText from "../../config/text/app.json";
import onlineText from "../../config/text/online.json";
import rushText from "../../config/text/rush.json";
import { requestRush } from "../../src/app/rush-request";
import type { SavedCourse } from "../../src/course/course-store";
import { requestDerby } from "../../src/course/derby";
import { requestFreeDrive } from "../../src/course/free-drive";
import { GRID_DEPTH_M, planRoute } from "../../src/course/planner";
import { racedDraft, rulesOf } from "../../src/course/race-rules";
import { restoreDraft } from "../../src/course/saved-draft";
import type { RaceRequest, RunChoice, RunId } from "../../src/course/types";
import type { Area } from "../../src/geo/projection";
import type { GameCall } from "../../src/online/protocol";
import type { RoadNetwork } from "../../src/world/road-network";

type Run = { plan: (choice: RunChoice, seed: number) => RaceRequest | undefined; problem: string };

const { noStart } = appText.problems;
const RUNS: Readonly<Record<RunId, Run>> = {
  rush: { plan: requestRush, problem: rushText.problems.noCorners },
  derby: { plan: (choice) => requestDerby(choice, GRID_DEPTH_M), problem: noStart },
  free: { plan: (choice) => requestFreeDrive(choice, GRID_DEPTH_M), problem: noStart },
};

export function areaOf(call: GameCall): Area {
  return call.type === "race" ? call.course.area : call.streets.area;
}

export function requestFor(call: GameCall, network: RoadNetwork): RaceRequest {
  if (call.type === "race") return requestCourse(call.course, network);
  const { plan, problem } = RUNS[call.game];
  const { start, closedEdges, ...streets } = call.streets;
  if (start && !network.edges[start.edgeId]) throw new Error(problem);
  const request = plan({ ...streets, start, network, closedEdges: new Set(closedEdges) }, call.seed);
  if (!request) throw new Error(problem);
  return request;
}

function requestCourse(course: SavedCourse, network: RoadNetwork): RaceRequest {
  const saved = restoreDraft(network, course).draft;
  const draft = racedDraft(saved);
  const { route } = planRoute(network, draft);
  if (!route) throw new Error(onlineText.problems.noRoute);
  return { area: course.area, network, draft, route, rules: rulesOf(saved), setup: course.setup, courseName: course.name };
}
