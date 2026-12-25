export const SURVEY_SOURCES = ["buildings", "uses", "places", "trees"] as const;
export type SurveySource = (typeof SURVEY_SOURCES)[number];

export function readSources(text: string): SurveySource[] {
  const named = text.split(",");
  return SURVEY_SOURCES.filter((source) => named.includes(source));
}

export function haveSameSources(a: readonly SurveySource[], b: readonly SurveySource[]): boolean {
  return SURVEY_SOURCES.every((source) => a.includes(source) === b.includes(source));
}
