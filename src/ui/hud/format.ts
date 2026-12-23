export function formatTime(seconds: number): string {
  const hundredths = Math.max(0, Math.floor(seconds * 100 + 1e-6));
  const minutes = Math.floor(hundredths / 6000);
  const rest = ((hundredths % 6000) / 100).toFixed(2).padStart(5, "0");
  return `${minutes}:${rest}`;
}

export function formatGap(seconds: number): string {
  const size = Math.abs(Math.round(seconds * 100) / 100).toFixed(2);
  return `${seconds <= 0 ? "−" : "+"}${size}`;
}

export function ordinal(place: number): string {
  const teens = place % 100 >= 11 && place % 100 <= 13;
  const suffix = teens ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${suffix}`;
}

export function dashFill(charge: number, index: number, count: number): number {
  const filled = Math.min(1, Math.max(0, charge)) * count - index;
  return Math.round(Math.min(1, Math.max(0, filled)) * 20) / 20;
}
