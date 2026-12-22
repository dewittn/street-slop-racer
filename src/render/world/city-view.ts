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
import { createPaintings } from "./ground-floor-tiles";
import { createCityPhotos } from "./surface/photo-store";
import { SurfaceMaterials } from "./surface/surface-material";
import { buildTerrain } from "./terrain-mesh";
import { buildWater } from "./water-mesh";

export { loadCityTextures } from "./surface/photo-store";

export type CityMoment = { worldTime: number; brokenProps: ReadonlySet<number> };
export type CityView = {
  group: Group;
  update(view: CityMoment, dt: number): void;
  setClosedEdges(closedEdges: ReadonlySet<number>): void;
  dispose(): void;
};

export function buildCityView(city: City, closedEdges: ReadonlySet<number>): CityView {
  const bin = new ResourceBin();
  const paintings = createPaintings();
  const photos = createCityPhotos();
  for (const texture of [paintings.texture, photos.colours, photos.reliefs]) bin.keep(texture);
  const surfaces = new SurfaceMaterials(photos, paintings);
  const layout = new ChunkLayout(city.half);
  const frames = new Map(city.network.edges.map((edge) => [edge.id, new StreetFrame(edge, city.ground)]));
  const shapes = new JunctionShapes(city.network);
  const solid = bin.keep(surfaces.create("solid"));
  const facade = bin.keep(surfaces.create("facade"));
  const ground = bin.keep(surfaces.create("ground"));

  const water = buildWater(city, bin);
  const props = new PropsView(city, layout, surfaces, bin);
  const boundary = buildBoundary(city, bin);
  const closures = buildClosures(city, frames, bin);
  const parts = [
    ...buildTerrain(city, ground),
    ...buildBackdrop(city, facade),
    ...buildStreets(city, layout, frames, shapes, surfaces, bin),
    ...buildBridges(city, layout, frames, solid),
    ...buildBuildings(city, layout, facade, paintings),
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
  surfaces: SurfaceMaterials,
  bin: ResourceBin,
): Mesh[] {
  const sidewalk = new ChunkField(layout);
  const asphalt = new ChunkField(layout);
  const markings = new ChunkField(layout);
  new StreetMesher(city, frames, shapes, { sidewalk, asphalt }).build();
  new MarkingsPainter(city, frames, shapes, markings).build();
  const layers = [
    { name: "sidewalks", kind: "sidewalk", field: sidewalk },
    { name: "asphalt", kind: "road", field: asphalt },
    { name: "markings", kind: "markings", field: markings },
  ] as const;
  return layers.flatMap(({ name, kind, field }, i) => {
    const bias = -(i + 1);
    const material = surfaces.create(kind, {
      polygonOffset: true,
      polygonOffsetFactor: bias,
      polygonOffsetUnits: bias * 2,
    });
    return field.toMeshes(name, bin.keep(material), { receiveShadow: true, renderOrder: i + 1 });
  });
}
