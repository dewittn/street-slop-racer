import type { Area } from "../../geo/projection";
import { look } from "./look";

export type Region = {
  facades: Partial<Record<string, string>>;
  pitchedRoof: { photo: string; tints: string[]; share?: number; riseShare: number; maxRiseM: number; hipShare: number; coversRows: boolean };
  mansard?: { insetM: number; riseM: number; heightM: number[]; kinds: string[] };
  groundFloor: string;
  trees: Partial<Record<string, number>>;
};
type PlacedRegion = Region & { bounds: number[] };

export function regionOf({ lat, lon }: Area): Region {
  const regions: PlacedRegion[] = Object.values(look.regions);
  const found = regions.find(({ bounds: [south, west, north, east] }) => lat >= south && lat <= north && lon >= west && lon <= east);
  if (!found) throw new Error("No region in the look settings covers this place.");
  return found;
}
