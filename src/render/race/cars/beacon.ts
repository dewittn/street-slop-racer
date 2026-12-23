import look from "../../../../config/race-look.json";

export type BeaconPower = { red: number; blue: number };

const { perSecond, flashShare, gapShare } = look.lightBar;
const DARK: BeaconPower = { red: 0, blue: 0 };

export function beaconAt(seconds: number, isOn: boolean): BeaconPower {
  if (!isOn) return DARK;
  const turn = (seconds * perSecond) % 1;
  return { red: flashAt(turn), blue: flashAt((turn + 0.5) % 1) };
}

function flashAt(turn: number): number {
  const secondFrom = flashShare + gapShare;
  return turn < flashShare || (turn >= secondFrom && turn < secondFrom + flashShare) ? 1 : 0;
}
