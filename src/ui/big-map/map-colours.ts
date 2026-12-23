import type { GroundColours } from "./map-ground";
import type { Ink } from "./map-painter";
import type { StreetColours } from "./street-sheet";

export type MapColours = { beyond: string; ground: GroundColours; streets: StreetColours; ink: Ink };

export function readMapColours(element: HTMLElement): MapColours {
  const styles = getComputedStyle(element);
  const read = (name: string) => styles.getPropertyValue(`--${name}`).trim();
  return {
    beyond: read("map-beyond"),
    ground: { land: read("map-land"), green: read("map-green"), sand: read("map-sand"), water: read("map-water"), edge: read("map-edge") },
    streets: {
      lane: read("map-lane"),
      side: read("map-side"),
      middle: read("map-middle"),
      main: read("map-main"),
      highway: read("map-highway"),
      casing: read("map-casing"),
      closed: read("color-detour-orange"),
    },
    ink: {
      asphalt: read("color-asphalt"),
      white: read("color-sign-white"),
      yellow: read("color-lane-yellow"),
      green: read("color-sign-green"),
      highway: read("map-highway"),
      muted: read("color-muted"),
      halo: read("map-halo"),
    },
  };
}
