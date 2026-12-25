export const UNKNOWN_GREEN = 0;

const MIDDLE = 128;
const REACH = 127;

export function greenByte(infrared: number, red: number): number {
  const total = infrared + red;
  if (!(total > 0)) return UNKNOWN_GREEN;
  return Math.max(1, Math.round(MIDDLE + ((infrared - red) / total) * REACH));
}
