import text from "../../../config/text/map.json";
import { fill } from "../dom";

const TENTHS_PER_SECOND = 10;

export function formatTime(seconds: number): string {
  const tenths = Math.round(seconds * TENTHS_PER_SECOND);
  const minutes = Math.floor(tenths / (60 * TENTHS_PER_SECOND));
  const rest = (tenths / TENTHS_PER_SECOND - minutes * 60).toFixed(1).padStart(4, "0");
  return `${minutes}:${rest}`;
}

export function countOf(count: number, forms: { one: string; other: string }): string {
  return (count === 1 ? forms.one : forms.other).replace("{count}", String(count));
}

export function unusedName(name: string, taken: readonly string[]): string {
  const numbered = (n: number) => (n === 1 ? name : fill(text.names.numbered, { name, n }));
  let n = 1;
  while (taken.includes(numbered(n))) n++;
  return numbered(n);
}
