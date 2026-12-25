import { Group, Mesh, type Material, type Object3D } from "three";
import type { Point } from "../../geo/projection";
import type { City } from "../../world/city";
import { createDepthMaterial, depthTwinOf } from "../depth-twin";
import { CityLights } from "../lights/city-lights";
import type { LightsLook } from "../mood";
import { BackdropMaker } from "./backdrop";
import { BarrierMaker } from "./barrier-mesh";
import { buildBoundary } from "./boundary";
import { BridgeMaker } from "./bridge-mesh";
import { BuildingMaker } from "./building-mesh";
import { BushMaker } from "./bush-maker";
import { ChunkLayout } from "./chunk-layout";
import { freeMeshes, type ChunkMaker } from "./chunk-mesh";
import { ChunkStream, type StreamedChunk } from "./chunk-stream";
import { buildClosures } from "./closures";
import { createPaintings } from "./ground-floor-tiles";
import { look } from "./look";
import { PlantsMaker } from "./plants-maker";
import { PropsMaker } from "./props-maker";
import { ResourceBin } from "./resource-bin";
import { StreetMaker } from "./street-maker";
import { StreetPlan } from "./street-plan";
import { createCityPhotos } from "./surface/photo-store";
import { SurfaceMaterials } from "./surface/surface-material";
import { TerrainMaker } from "./terrain-mesh";
import { buildWater } from "./water-mesh";

export { loadCityTextures } from "./surface/photo-store";

export type CityMoment = { worldTime: number; brokenProps: ReadonlySet<number>; player: { vehicle: Point } };
export type CityView = {
  group: Group;
  lights: CityLights;
  light(look: LightsLook | undefined): void;
  update(moment: CityMoment, dt: number): void;
  buildAround(point: Point, budgetMs: number): boolean;
  moveTo(point: Point): void;
  setClosedEdges(closedEdges: ReadonlySet<number>): void;
  dispose(): void;
};

export function buildCityView(city: City): CityView {
  const bin = new ResourceBin();
  const lights = new CityLights();
  const layout = new ChunkLayout(city.ground.terrain.shape.half);
  const plan = new StreetPlan(city, layout);
  const { makers, terrain, props, plants, bushes } = createMakers(city, layout, plan, lights, bin);
  const water = buildWater(city, lights, bin);
  const boundary = buildBoundary(city, bin);
  const closures = buildClosures(city, plan, lights, bin);

  const group = new Group();
  group.name = "city";
  group.add(...water.meshes, terrain.apron(), boundary.mesh, ...makers.flatMap(({ primers }) => primers));
  bin.keepTree(group);
  group.add(closures.mesh);

  const depth = bin.keep(createDepthMaterial());
  const stream = new ChunkStream(layout, look.stream, (key) => openChunk(group, makers, depth, key));

  return {
    group,
    lights,
    light(look) {
      lights.use(look);
      props.light(look);
      boundary.shine(look?.barrier ?? 1);
    },
    update({ worldTime, brokenProps, player }, dt) {
      stream.advance(player.vehicle, look.stream.budgetMs);
      water.flow(dt);
      boundary.scroll(dt);
      props.update(worldTime, brokenProps, dt);
      plants.update(player.vehicle, brokenProps, dt);
      bushes.update(player.vehicle);
    },
    buildAround: (point, budgetMs) => stream.advance(point, budgetMs),
    moveTo: (point) => stream.fill(point),
    setClosedEdges: closures.block,
    dispose() {
      stream.dispose();
      group.removeFromParent();
      group.clear();
      closures.dispose();
      bin.dispose();
      lights.dispose();
    },
  };
}

function createMakers(city: City, layout: ChunkLayout, plan: StreetPlan, lights: CityLights, bin: ResourceBin) {
  const paintings = createPaintings();
  const photos = createCityPhotos();
  for (const texture of [paintings.texture, photos.colours, photos.reliefs]) bin.keep(texture);
  const surfaces = new SurfaceMaterials(photos, paintings, lights);
  const facade = bin.keep(surfaces.create("facade"));
  const solid = bin.keep(surfaces.create("solid"));
  const terrain = new TerrainMaker(city, layout, { ground: bin.keep(surfaces.create("ground")), solid });
  const props = new PropsMaker(city, layout, lights, bin);
  const plants = new PlantsMaker(city, layout, surfaces, lights, bin);
  const bushes = new BushMaker(city, layout, plants.leaves, bin);
  const makers: ChunkMaker[] = [
    terrain,
    new StreetMaker(city, plan, surfaces, bin),
    new BridgeMaker(city, plan, solid),
    new BarrierMaker(city, layout, solid),
    new BuildingMaker(city, layout, facade, paintings),
    new BackdropMaker(city, layout, facade),
    props,
    plants,
    bushes,
  ];
  return { makers, terrain, props, plants, bushes };
}

function openChunk(city: Group, makers: readonly ChunkMaker[], depth: Material, key: number): StreamedChunk {
  const group = new Group();
  group.matrixAutoUpdate = false;
  city.add(group);
  const show = (part: Object3D) => {
    group.add(part);
    if (part instanceof Mesh && part.userData.isSolid) group.add(depthTwinOf(part, depth));
  };
  return {
    layers: makers.map((maker) => ({ reachM: maker.reachM ?? Infinity, steps: maker.stepsFor(key, show) })),
    dispose() {
      group.removeFromParent();
      freeMeshes(group);
      for (const maker of makers) maker.drop?.(key);
    },
  };
}
