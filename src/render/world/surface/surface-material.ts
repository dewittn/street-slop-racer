import { Color, MeshStandardMaterial, Vector4, type MeshStandardMaterialParameters } from "three";
import type { CityLights } from "../../lights/city-lights";
import { look } from "../look";
import type { Paintings } from "../ground-floor-tiles";
import { FACADE_INPUTS, FACADE_SURFACE } from "./facade-shader";
import { photoLayer, photoNames } from "./photo-files";
import {
  SUN_DIRECTION,
  SURFACE_CAVITY,
  SURFACE_COLOUR,
  SURFACE_FRAGMENT_INPUTS,
  SURFACE_GLASS,
  SURFACE_NORMAL,
  SURFACE_ROUGHNESS,
  SURFACE_SUN,
  SURFACE_VERTEX,
  SURFACE_VERTEX_INPUTS,
} from "./photo-shader";
import type { CityPhotos } from "./photo-store";
import { GROUND_INPUTS, GROUND_SURFACE, MARKING_SURFACE, ROAD_SURFACE, SIDEWALK_SURFACE, STREET_INPUTS } from "./street-shader";
import { BARK_SURFACE, PLAIN_SURFACE, SOLID_SURFACE, WALL_INPUTS } from "./wall-shader";
import { RAIN_ON_STREET, RAIN_SHARE } from "./rain";
import { FASCIA_FROM, windowLightDefines, windowLightUniforms } from "./window-lights";

type PhotoLook = { tileM: number; relief: number; roughness: number; contrast: number };
type Uniforms = Record<string, { value: unknown }>;
type WindowName = keyof typeof look.windowStyles;

const DRY = "#include <dithering_fragment>";
const KINDS = {
  solid: { inputs: WALL_INPUTS, surface: SOLID_SURFACE, finish: DRY },
  facade: { inputs: FACADE_INPUTS, surface: FACADE_SURFACE, finish: DRY },
  bark: { inputs: "", surface: BARK_SURFACE, finish: DRY },
  plain: { inputs: "", surface: PLAIN_SURFACE, finish: DRY },
  road: { inputs: STREET_INPUTS, surface: ROAD_SURFACE + RAIN_ON_STREET, finish: RAIN_SHARE },
  markings: { inputs: STREET_INPUTS, surface: MARKING_SURFACE + RAIN_ON_STREET, finish: RAIN_SHARE },
  sidewalk: { inputs: STREET_INPUTS, surface: SIDEWALK_SURFACE + RAIN_ON_STREET, finish: RAIN_SHARE },
  ground: { inputs: STREET_INPUTS + GROUND_INPUTS, surface: GROUND_SURFACE, finish: DRY },
};

export type SurfaceKind = keyof typeof KINDS;

const { wear } = look;
const WEAR = {
  WALL_STAINS: wear.wallStains,
  WALL_STREAKS: wear.wallStreaks,
  WINDOW_STAIN: wear.windowStain,
  TYRE_WEAR: wear.tyres,
  ROAD_STAINS: wear.roadStains,
  CRACKS_ABOVE: wear.cracksAbove,
  CRACK_STRENGTH: wear.crackStrength,
  PATCH_SHARE: wear.patchShare,
  PATCH_SPACING_M: wear.patchSpacingM,
  MANHOLE_SHARE: wear.manholeShare,
  MANHOLE_SPACING_M: wear.manholeSpacingM,
};
const PAINTING_CODE = 100;
const INTERIOR_CODE = 160;
const windowNames = Object.keys(look.windowStyles) as WindowName[];

export function windowPattern(name: string): number {
  const index = windowNames.indexOf(name as WindowName);
  if (index < 0) throw new Error(`There is no window style named "${name}".`);
  return index + 1;
}

export function paintingPattern(layer: number, hasInterior = false): number {
  return (hasInterior ? INTERIOR_CODE : PAINTING_CODE) + layer;
}

export class SurfaceMaterials {
  readonly #photos: CityPhotos;
  readonly #paintings: Paintings;
  readonly #lights: CityLights;

  constructor(photos: CityPhotos, paintings: Paintings, lights: CityLights) {
    this.#lights = lights;
    this.#photos = photos;
    this.#paintings = paintings;
  }

  create(kind: SurfaceKind, parameters: MeshStandardMaterialParameters = {}): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, ...parameters });
    Object.assign(material.defines ?? {}, this.#defines());
    const uniforms = this.#uniforms(kind);
    const { inputs, surface, finish } = KINDS[kind];
    material.customProgramCacheKey = () => `city-${kind}`;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", SURFACE_VERTEX_INPUTS)
        .replace("#include <project_vertex>", SURFACE_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", SURFACE_FRAGMENT_INPUTS + inputs)
        .replace("#include <map_fragment>", [SUN_DIRECTION, surface, SURFACE_COLOUR].join("\n"))
        .replace("#include <color_fragment>", "")
        .replace("#include <roughnessmap_fragment>", SURFACE_ROUGHNESS)
        .replace("#include <normal_fragment_maps>", SURFACE_NORMAL)
        .replace("#include <lights_physical_fragment>", SURFACE_GLASS)
        .replace("#include <lights_fragment_begin>", SURFACE_SUN)
        .replace("#include <aomap_fragment>", SURFACE_CAVITY)
        .replace("#include <dithering_fragment>", finish);
    };
    return this.#lights.illuminate(material);
  }

  #defines(): Record<string, string> {
    const { glass, groundFloors, windowStyles, streets, markings } = look;
    const { interiors, layerOf } = this.#paintings;
    const whole = {
      PHOTO_COUNT: photoNames.length,
      CLOUD_PHOTO: photoLayer("pavement"),
      ASPHALT_PHOTO: photoLayer("asphalt"),
      CRACKED_PHOTO: photoLayer("asphalt-cracked"),
      GRASS_PHOTO: photoLayer("grass"),
      SOIL_PHOTO: photoLayer("soil"),
      PAVED_PHOTO: photoLayer("concrete"),
      WINDOW_COUNT: Object.keys(windowStyles).length,
      CURTAIN_COUNT: glass.curtains.length,
      ACCENT_COUNT: groundFloors.doorColours.length,
      PAINTING_CODE,
      INTERIOR_CODE,
      INTERIOR_PAINTING: layerOf(interiors[0]),
      INTERIOR_COUNT: interiors.length,
      ...windowLightDefines(this.#paintings),
    };
    const real = {
      PHOTO_GAIN: 1 / look.photoMean,
      ...WEAR,
      PAINT_COVER: markings.cover,
      LANE_M: streets.laneM,
      SLAB_M: streets.slabM,
      GLASS_REFLECTANCE: glass.reflectance,
      GLASS_TILT: glass.tilt,
      CURTAIN_GAP: glass.curtainGapM,
      FRAME_REACH: glass.frameM / 2,
      PROUD_M: glass.trimDepthM,
      INTERIOR_DEPTH_M: groundFloors.interiorDepthM,
      STOREY_M: look.buildings.storeyUnitM,
      BAY_M: look.buildings.bayWidthM,
      FASCIA_FROM,
    };
    return {
      ...mapValues(whole, String),
      ...mapValues(real, (value) => value.toFixed(5)),
      ROOM_COLOUR: vectorText(glass.room),
      ASPHALT_TINT: vectorText(streets.asphalt),
    };
  }

  #uniforms(kind: SurfaceKind): Uniforms {
    const shared: Uniforms = {
      photoColours: { value: this.#photos.colours },
      photoReliefs: { value: this.#photos.reliefs },
      photoLook: { value: photoNames.map((name) => photoVector(look.photos[name])) },
    };
    if (kind === "facade") return { ...shared, ...this.#facadeUniforms() };
    if (kind !== "ground") return shared;
    const { grass, soil, paved, sand } = look.terrain.tints;
    return { ...shared, groundTints: { value: [grass, soil, paved, sand].map((hex) => new Color(hex)) } };
  }

  #facadeUniforms(): Uniforms {
    const styles = windowNames.map((name) => ({ bay: name.startsWith("bay-") ? look.buildings.projection.faceM : look.buildings.bayWidthM, ...look.windowStyles[name] }));
    return {
      windowOpenings: { value: styles.map(({ count, width, height, sill }) => new Vector4(count, width, height, sill)) },
      windowTrims: { value: styles.map(({ trim, hood, columns, rows }) => new Vector4(trim, hood, columns, rows)) },
      windowExtras: { value: styles.map(({ bay, course, depth, curtains }) => new Vector4(bay, course, depth, curtains)) },
      windowPaints: { value: styles.map(({ trimColour }) => new Color(trimColour)) },
      curtainColours: { value: look.glass.curtains.map((hex) => new Color(hex)) },
      accentColours: { value: look.groundFloors.doorColours.map((hex) => new Color(hex)) },
      paintings: { value: this.#paintings.texture },
      ...windowLightUniforms(this.#paintings),
    };
  }
}

function photoVector({ tileM, relief, roughness, contrast }: PhotoLook): Vector4 {
  return new Vector4(1 / tileM, relief, roughness, contrast);
}

function vectorText(hex: string): string {
  const { r, g, b } = new Color(hex);
  return `vec3( ${[r, g, b].map((channel) => channel.toFixed(5)).join(", ")} )`;
}

function mapValues(source: Record<string, number>, change: (value: number) => string): Record<string, string> {
  return Object.fromEntries(Object.entries(source).map(([key, value]) => [key, change(value)]));
}
