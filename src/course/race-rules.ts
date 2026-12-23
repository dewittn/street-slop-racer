import type { CourseDraft, RaceRules } from "./types";

type RuleChoices = Pick<CourseDraft, "isOpen" | "usesStops"> & { stops: readonly unknown[] };

export function rulesOf({ isOpen, usesStops, stops }: RuleChoices): RaceRules {
  if (!isOpen) return "route";
  return usesStops || stops.length === 0 ? "open" : "direct";
}

export function racedDraft(draft: CourseDraft): CourseDraft {
  return rulesOf(draft) === "direct" ? { ...draft, stops: [] } : draft;
}
