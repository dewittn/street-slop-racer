import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import settings from "../config/areas.json";
import { Projection, type Area, type LatLon } from "../src/geo/projection";
import { toLatLon, type TilePlace } from "./tile-scenery";

export type PlaceLabel = LatLon & { name: string; kind: string };

const { wideFromM, wideKinds, farthestShare } = settings.placeNames;
const nearKinds: Record<string, number> = settings.placeNames.nearKinds;
const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u;

export function readPlaceLabels(data: Uint8Array, { x, y, zoom }: TilePlace): PlaceLabel[] {
  const layer = new VectorTile(new PbfReader(data)).layers.place;
  return Array.from({ length: layer?.length ?? 0 }, (_, i) => {
    const feature = layer.feature(i);
    const [[point]] = feature.loadGeometry();
    const spot = toLatLon(x + point.x / layer.extent, y + point.y / layer.extent, 2 ** zoom);
    return { ...spot, name: readableName(feature.properties), kind: String(feature.properties.class) };
  });
}

export function pickAreaName(labels: readonly PlaceLabel[], area: Area): string | undefined {
  const projection = new Projection(area);
  const half = area.size / 2;
  const near = labels.flatMap((label) => {
    const { x, z } = projection.toLocal(label);
    const share = Math.hypot(x, z) / half;
    return label.name && share <= farthestShare ? [{ ...label, share }] : [];
  });
  const isWide = area.size >= wideFromM;
  const misfit = ({ kind, share }: { kind: string; share: number }) => (isWide ? wideKinds.indexOf(kind) * farthestShare : nearKinds[kind]) + share;
  const fitting = near.filter(({ kind }) => (isWide ? wideKinds.includes(kind) : kind in nearKinds));
  return fitting.sort((a, b) => misfit(a) - misfit(b))[0]?.name;
}

function readableName(names: Record<string, unknown>): string {
  const local = String(names.name ?? "");
  return LATIN.test(local) ? local : String(names["name:en"] ?? names["name:latin"] ?? local);
}
