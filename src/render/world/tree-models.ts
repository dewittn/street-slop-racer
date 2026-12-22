import { IcosahedronGeometry, type BufferGeometry } from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { createRandom, type Random } from "../../geo/random";
import { linear, shade, type Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";

type Blob = { x: number; y: number; z: number; radius: number; squash: number };

const TRUNK_SIDES = 6;
const LUMPINESS = 0.1;
const LOW_SHADE = 0.55;

export type TreeColours = { trunk: Rgb; leaves: Rgb };

export function createTreeModels(varieties: readonly { trunk: string; leaves: readonly string[] }[]): BufferGeometry[] {
  return [roundTree, tallTree, coniferTree].map((grow, i) => {
    const builder = new MeshBuilder();
    const { trunk, leaves } = varieties[i % varieties.length];
    grow(builder, { trunk: linear(trunk), leaves: linear(leaves[0]) }, createRandom(311 + i));
    return builder.toGeometry();
  });
}

function roundTree(builder: MeshBuilder, { trunk, leaves }: TreeColours, random: Random): void {
  addTrunk(builder, trunk, 0.2, 2.9);
  addBlob(builder, leaves, { x: 0, y: 4.5, z: 0, radius: 2, squash: 0.82 }, random);
  addBlob(builder, leaves, { x: 1, y: 3.8, z: 0.6, radius: 1.25, squash: 0.8 }, random);
  addBlob(builder, leaves, { x: -0.9, y: 4, z: -0.8, radius: 1.35, squash: 0.8 }, random);
}

function tallTree(builder: MeshBuilder, { trunk, leaves }: TreeColours, random: Random): void {
  addTrunk(builder, trunk, 0.17, 3);
  addBlob(builder, leaves, { x: 0.1, y: 4.3, z: 0, radius: 1.5, squash: 1.15 }, random);
  addBlob(builder, leaves, { x: -0.2, y: 6, z: 0.15, radius: 1.15, squash: 1.2 }, random);
}

function coniferTree(builder: MeshBuilder, { trunk, leaves }: TreeColours): void {
  addTrunk(builder, trunk, 0.2, 1.6);
  addCone(builder, leaves, 1.2, 4, 1.75);
  addCone(builder, leaves, 2.9, 5.8, 1.4);
  addCone(builder, leaves, 4.6, 7.6, 0.95);
}

function addTrunk(builder: MeshBuilder, colour: Rgb, radius: number, height: number): void {
  addTaper(builder, colour, { bottom: -0.4, top: height, lower: radius, upper: radius * 0.7 });
}

function addCone(builder: MeshBuilder, leaves: Rgb, bottom: number, top: number, radius: number): void {
  addTaper(builder, leaves, { bottom, top, lower: radius, upper: 0.02 }, 8, LOW_SHADE);
}

export function addTaper(
  builder: MeshBuilder,
  colour: Rgb,
  { bottom, top, lower, upper, x = 0, z = 0 }: { bottom: number; top: number; lower: number; upper: number; x?: number; z?: number },
  sides = TRUNK_SIDES,
  footShade = 1,
): void {
  const rise = (lower - upper) / (top - bottom);
  const scale = 1 / Math.hypot(1, rise);
  let previous: [number, number] | undefined;
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    builder.facing(cos * scale, rise * scale, sin * scale);
    const low = builder.tinted(shade(colour, footShade)).vertex(x + cos * lower, bottom, z + sin * lower);
    const high = builder.tinted(colour).vertex(x + cos * upper, top, z + sin * upper);
    if (previous) builder.quad(low, previous[0], previous[1], high);
    previous = [low, high];
  }
}

function addBlob(builder: MeshBuilder, leaves: Rgb, { x, y, z, radius, squash }: Blob, random: Random): void {
  const source = new IcosahedronGeometry(1, 1);
  source.deleteAttribute("normal");
  source.deleteAttribute("uv");
  const sphere = mergeVertices(source);
  const positions = sphere.getAttribute("position");
  const vertices = Array.from({ length: positions.count }, (_, i) => {
    const [dx, dy, dz] = [positions.getX(i), positions.getY(i), positions.getZ(i)];
    const reach = radius * (1 - LUMPINESS + random() * LUMPINESS * 2);
    const light = LOW_SHADE + (1 - LOW_SHADE) * (dy * 0.5 + 0.5);
    builder.facing(dx, dy, dz).tinted(shade(leaves, light));
    return builder.vertex(x + dx * reach, y + dy * reach * squash, z + dz * reach);
  });
  const index = sphere.getIndex();
  if (!index) return;
  for (let i = 0; i < index.count; i += 3) {
    builder.triangle(vertices[index.getX(i)], vertices[index.getX(i + 1)], vertices[index.getX(i + 2)]);
  }
  source.dispose();
  sphere.dispose();
}
