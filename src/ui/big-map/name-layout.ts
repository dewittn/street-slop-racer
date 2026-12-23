import settings from "../../../config/big-map.json";
import { distance } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import type { FreeSpace, Strip } from "./free-space";
import type { MapView } from "./map-view";
import type { NameRun } from "./name-runs";
import { overlaps } from "./street-sheet";

export type PlateLook = "wanted" | "highway" | "main" | "plain";
export type NamePlate = Strip & { text: string; fontPx: number; look: PlateLook };
export type Measure = (text: string, fontPx: number) => number;
type Scene = { view: MapView; space: FreeSpace; wanted: readonly string[]; measure: Measure };
type Lettering = { fontPx: number; look: PlateLook };

const { tiers, spacingPx, repeatPx, straightness, gapPx, plate, wantedFontPx } = settings.names;

export function layOutNames(runs: readonly NameRun[], { view, space, wanted, measure }: Scene): NamePlate[] {
  const plates: NamePlate[] = [];
  const placed = new Map<string, Point[]>();
  const { box } = view;
  const isWanted = ({ name }: NameRun) => wanted.includes(name);
  for (const run of [...runs.filter(isWanted), ...runs.filter((run) => !isWanted(run))]) {
    const lettering = letteringOf(run, view.scale, isWanted(run));
    if (!lettering || !overlaps(run.box, box)) continue;
    const width = measure(run.text, lettering.fontPx) + plate.paddingPx * 2;
    const height = lettering.fontPx * plate.heightEm;
    const namesakes = placed.get(run.text) ?? [];
    placed.set(run.text, namesakes);
    for (const spot of spotsAlong(run, width, view)) {
      if (namesakes.some((other) => distance(other, spot) < repeatPx)) continue;
      const strip = { ...spot, width, height };
      if (!space.claim(strip, gapPx)) continue;
      namesakes.push(spot);
      plates.push({ ...strip, text: run.text, ...lettering });
    }
  }
  return plates;
}

function letteringOf({ street }: NameRun, scale: number, isWanted: boolean): Lettering | undefined {
  if (isWanted) return { fontPx: wantedFontPx, look: "wanted" };
  const tier = tiers[street].find(({ fromScale }) => scale >= fromScale);
  return tier && { fontPx: tier.fontPx, look: tier.look as PlateLook };
}

function* spotsAlong({ line }: NameRun, width: number, view: MapView): Generator<Point & { angle: number }> {
  const stepM = 2 ** Math.ceil(Math.log2(spacingPx / view.scale));
  const reachM = width / 2 / view.scale;
  const count = Math.floor((line.length / 2 - reachM) / stepM);
  for (let i = 0; i <= count * 2; i++) {
    const s = line.length / 2 + Math.ceil(i / 2) * (i % 2 === 0 ? stepM : -stepM);
    const middle = view.toScreen(line.at(s));
    if (!isInView(middle, width / 2, view)) continue;
    const start = view.toScreen(line.at(s - reachM));
    const end = view.toScreen(line.at(s + reachM));
    if (distance(start, end) < width * straightness) continue;
    yield { x: (start.x + end.x + middle.x * 2) / 4, z: (start.z + end.z + middle.z * 2) / 4, angle: readable(Math.atan2(end.z - start.z, end.x - start.x)) };
  }
}

function isInView({ x, z }: Point, margin: number, { size }: MapView): boolean {
  return x > margin && x < size.width - margin && z > margin && z < size.height - margin;
}

function readable(angle: number): number {
  if (angle > Math.PI / 2) return angle - Math.PI;
  return angle <= -Math.PI / 2 ? angle + Math.PI : angle;
}
