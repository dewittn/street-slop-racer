export type HornId = "classic" | "musical" | "train";

export const HORNS: readonly HornId[] = ["classic", "musical", "train"];
export const USUAL_HORN: HornId = "classic";

export function readHorn(value: unknown): HornId {
  return HORNS.find((known) => known === value) ?? USUAL_HORN;
}
