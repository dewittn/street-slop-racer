import { decodePng } from "../../server/png";

export function changedShare(before: Uint8Array, after: Uint8Array, sameWithin: number): number {
  const [old, fresh] = [decodePng(before), decodePng(after)];
  const isSameShape = old.width === fresh.width && old.height === fresh.height && old.channels === fresh.channels;
  if (!isSameShape) return 1;
  const { channels, pixels } = old;
  let changed = 0;
  for (let at = 0; at < pixels.length; at += channels) {
    for (let channel = 0; channel < channels; channel++) {
      if (Math.abs(pixels[at + channel] - fresh.pixels[at + channel]) <= sameWithin) continue;
      changed++;
      break;
    }
  }
  return changed / (pixels.length / channels);
}
