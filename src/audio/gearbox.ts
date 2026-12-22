import audio from "../../config/audio.json";

const { gearTops, shiftDownRatio, idleHz, redlineHz } = audio.engine;

export function selectGear(speed: number, gear: number): number {
  let next = Math.min(gearTops.length - 1, Math.max(0, gear));
  while (next < gearTops.length - 1 && speed > gearTops[next]) next++;
  while (next > 0 && speed < gearTops[next - 1] * shiftDownRatio) next--;
  return next;
}

export function engineHz(speed: number, gear: number, load: number): number {
  const floor = gear === 0 ? 0 : gearTops[gear - 1] * 0.55;
  const reach = Math.min(1, Math.max(0, (speed - floor) / (gearTops[gear] - floor)));
  const revs = Math.min(1, reach * 0.92 + load * 0.08);
  return idleHz + (redlineHz - idleHz) * revs;
}
