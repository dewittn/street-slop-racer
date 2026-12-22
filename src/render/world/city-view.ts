import { Group, type Mesh } from "three";
import type { City } from "../../world/city";
import { buildBackdrop } from "./backdrop";
import { buildBoundary } from "./boundary";
import { buildBridges } from "./bridge-mesh";
import { buildBuildings } from "./building-mesh";
import { ChunkField, ChunkLayout } from "./chunk-field";
import { buildClosures } from "./closures";
import { JunctionShapes } from "./junction-shapes";
import { PropsView } from "./props-view";
import { ResourceBin } from "./resource-bin";
import { StreetFrame } from "./street-frame";
import { MarkingsPainter } from "./street-markings";
import { StreetMesher, type StreetFrames } from "./street-mesh";
import { createCityTiles } from "./surface-tiles";
import { buildTerrain } from "./terrain-mesh";
import type { TileSet } from "./tile-set";
import { createTiledMaterial } from "./tiled-material";
import { buildWater } from "./water-mesh";

export type CityMoment = { worldTime: number; brokenProps: ReadonlySet<number> };
export type CityView = {
  group: Group;
  update(view: CityMoment, dt: number): void;
  setClosedEdges(closedEdges: ReadonlySet<number>): void;
  dispose(): void;
};

export function buildCityView(city: City, closedEdges: ReadonlySet<number>): CityView {
  const bin = new ResourceBin();
  const tiles = createCityTiles();
  bin.keep(tiles.texture);
  const layout = new ChunkLayout(city.half);
  const frames = new Map(city.network.edges.map((edge) => [edge.id, new StreetFrame(edge, city.ground)]));
  const shapes = new JunctionShapes(city.network);
  const solid = bin.keep(createTiledMaterial(tiles));

  const water = buildWater(city, bin);
  const props = new PropsView(city, layout, bin);
  const boundary = buildBoundary(city, bin);
  const closures = buildClosures(city, frames, bin);
  const parts = [
    ...buildTerrain(city, solid, tiles),
    ...buildBackdrop(city, solid, tiles),
    ...buildStreets(city, layout, frames, shapes, tiles, bin),
    ...buildBridges(city, layout, frames, solid, tiles),
    ...buildBuildings(city, layout, solid, tiles),
    ...water.meshes,
    ...props.meshes,
    boundary.mesh,
  ];

  const group = new Group();
  group.name = "city";
  for (const part of parts) group.add(part);
  bin.keepTree(group);
  group.add(closures.mesh);
  closures.block(closedEdges);

  return {
    group,
    update({ worldTime, brokenProps }, dt) {
      water.flow(dt);
      boundary.scroll(dt);
      props.update(worldTime, brokenProps, dt);
    },
    setClosedEdges: closures.block,
    dispose() {
      group.removeFromParent();
      group.clear();
      closures.dispose();
      bin.dispose();
    },
  };
}

function buildStreets(
  city: City,
  layout: ChunkLayout,
  frames: StreetFrames,
  shapes: JunctionShapes,
  tiles: TileSet,
  bin: ResourceBin,
): Mesh[] {
  const sidewalk = new ChunkField(layout);
  const asphalt = new ChunkField(layout);
  const markings = new ChunkField(layout);
  new StreetMesher(city, frames, shapes, tiles, { sidewalk, asphalt }).build();
  new MarkingsPainter(city, frames, shapes, markings, tiles.layerOf("paint")).build();
  const layers = [
    { name: "sidewalks", field: sidewalk, roughness: 0.95 },
    { name: "asphalt", field: asphalt, roughness: 0.88 },
    { name: "markings", field: markings, roughness: 0.75 },
  ];
  return layers.flatMap(({ name, field, roughness }, i) => {
    const bias = -(i + 1);
    const material = createTiledMaterial(tiles, {
      roughness,
      polygonOffset: true,
      polygonOffsetFactor: bias,
      polygonOffsetUnits: bias * 2,
    });
    return field.toMeshes(name, bin.keep(material), { receiveShadow: true, renderOrder: i + 1 });
  });
}
