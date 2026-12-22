import text from "../../config/text/units.json";

export type Units = "mi" | "km";

export function isUnits(value: unknown): value is Units {
  return value === "mi" || value === "km";
}

export function unitsFor(language: string): Units {
  const region = new Intl.Locale(language).maximize().region ?? "";
  return text.milesRegions.includes(region) ? "mi" : "km";
}

export function speedIn(units: Units, metresPerSecond: number): { value: number; label: string } {
  const { label, perMetreSecond } = text[units].speed;
  return { value: Math.round(Math.abs(metresPerSecond) * perMetreSecond), label };
}

export function formatDistance(metres: number, units: Units): string {
  if (!Number.isFinite(metres)) return "–";
  const { far, near } = text[units];
  if (metres >= far.fromMetres) return `${(metres / far.metres).toFixed(1)} ${far.label}`;
  const rounded = Math.round(metres / near.metres / near.step) * near.step;
  return `${Math.max(near.step, rounded)} ${near.label}`;
}
