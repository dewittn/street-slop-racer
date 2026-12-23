import bodies from "../../../../config/car-bodies.json";
import type { DecalSpec } from "./decals";
import type { StationRow } from "./loft";
import type { PanelZone } from "./panels";
import type { BoxSpec, TubeSpec } from "./parts";

export type WheelSpec = { radius: number; width: number; frontZ: number; rearZ: number; trackX: number; style: WheelStyle };
export type WheelStyle = keyof typeof bodies.wheels;
export type BodySpec = {
  wheel: WheelSpec;
  arch: { radius: number; flare: number; surface: string };
  floorY: number;
  bow: { front: number; rear: number };
  hull: StationRow[];
  cabin: StationRow[];
  panels: PanelZone[];
  decals: DecalSpec[];
  boxes: BoxSpec[];
  tubes: TubeSpec[];
  exhausts: number[][];
};

type BodySource = Partial<BodySpec> & { base?: string; livery?: DecalSpec[] };

const sources = bodies.bodies as unknown as Record<string, BodySource>;

export function bodySpecFor(id: string): BodySpec {
  const source = sources[id];
  if (!source) throw new Error(`There is no body called "${id}" in config/car-bodies.json.`);
  if (!source.base) return source as BodySpec;
  const base = bodySpecFor(source.base);
  return {
    ...base,
    ...source,
    decals: [...(source.livery ?? []), ...base.decals, ...(source.decals ?? [])],
    boxes: [...base.boxes, ...(source.boxes ?? [])],
    tubes: [...base.tubes, ...(source.tubes ?? [])],
  };
}
