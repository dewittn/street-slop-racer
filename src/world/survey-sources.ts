import type { CitySurvey } from "./city";
import type { OsmData } from "./osm";
import type { TerrainData } from "./terrain";

export const SCENERY_SOURCES = ["buildings", "uses", "places"] as const;
export const SURVEY_SOURCES = [...SCENERY_SOURCES, "trees", "ground"] as const;
export type SurveySource = (typeof SURVEY_SOURCES)[number];
type Findings = { scenery: OsmData; survey: CitySurvey; terrain: Pick<TerrainData, "isSurveyed"> };

export function readSources(text: string): SurveySource[] {
  const named = text.split(",");
  return SURVEY_SOURCES.filter((source) => named.includes(source));
}

export function sourcesOf({ scenery, survey, terrain }: Findings): SurveySource[] {
  return [...(scenery.surveyed ?? []), ...(survey.trees ? (["trees"] as const) : []), ...(terrain.isSurveyed ? (["ground"] as const) : [])];
}

export function sceneryPart(sources: readonly SurveySource[]): SurveySource[] {
  return SCENERY_SOURCES.filter((source) => sources.includes(source));
}

export function haveSameSources(a: readonly SurveySource[], b: readonly SurveySource[]): boolean {
  return SURVEY_SOURCES.every((source) => a.includes(source) === b.includes(source));
}
