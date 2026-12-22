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
