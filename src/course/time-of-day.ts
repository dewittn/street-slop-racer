export type TimeOfDay = "afternoon" | "sunset" | "night";

export const TIMES_OF_DAY: readonly TimeOfDay[] = ["afternoon", "sunset", "night"];
export const USUAL_TIME: TimeOfDay = "afternoon";

export function readTimeOfDay(value: unknown): TimeOfDay {
  return TIMES_OF_DAY.find((known) => known === value) ?? USUAL_TIME;
}
