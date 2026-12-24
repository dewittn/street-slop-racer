import { CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, RepeatWrapping, SRGBColorSpace } from "three";
import { SEE_THROUGH_ORDER } from "../draw-order";
import type { City } from "../../world/city";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import type { ResourceBin } from "./resource-bin";

export type Boundary = { mesh: Mesh; scroll(dt: number): void; shine(strength: number): void };

const { barrier: style } = look;
const TILE_PX = 256;
const CHEVRON_THICKNESS = 0.34;
const FOOT_GLOW = 0.06;

export function buildBoundary(city: City, bin: ResourceBin): Boundary {
  const texture = bin.keep(createChevrons());
  const material = bin.keep(
    new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: DoubleSide, opacity: style.opacity }),
  );
  const mesh = new Mesh(bin.keep(createCurtain(city)), material);
  mesh.name = "boundary";
  mesh.renderOrder = SEE_THROUGH_ORDER.boundary;
  const scroll = (dt: number) => {
    texture.offset.x = (texture.offset.x + style.scrollPerSecond * dt) % 1;
  };
  const shine = (strength: number) => {
    material.color.setScalar(strength);
  };
  return { mesh, scroll, shine };
}

function createCurtain({ half, ground }: City) {
  const reach = half - style.insetM;
  const corners = [
    { x: -reach, z: -reach },
    { x: reach, z: -reach },
    { x: reach, z: reach },
    { x: -reach, z: reach },
  ];
  const builder = new MeshBuilder();
  const steps = Math.ceil((reach * 2) / style.stepM);
  const tilesPerSide = Math.round((reach * 2) / style.tileM);
  corners.forEach((a, side) => {
    const b = corners[(side + 1) % corners.length];
    let previous: [number, number] | undefined;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const foot = Math.max(ground.heightAt(x, z, Infinity), ground.terrain.seaLevel);
      const u = t * tilesPerSide;
      const sunk = style.sinkM / style.heightM;
      const pair: [number, number] = [builder.vertex(x, foot - style.sinkM, z, u, -sunk), builder.vertex(x, foot + style.heightM, z, u, 1)];
      if (previous) builder.quad(previous[0], pair[0], pair[1], previous[1]);
      previous = pair;
    }
  });
  const geometry = builder.toGeometry();
  geometry.deleteAttribute("color");
  geometry.deleteAttribute("tile");
  return geometry;
}

function createChevrons(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TILE_PX;
  canvas.height = TILE_PX * 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser refused to create a canvas for the city limits.");
  const { width, height } = canvas;
  context.fillStyle = `${style.colour}4d`;
  context.fillRect(0, 0, width, height);
  context.fillStyle = style.colour;
  for (let row = 0; row < 4; row++) {
    for (const shift of [-1, 0]) paintChevron(context, shift * width, (row * height) / 4, width, height / 4);
  }
  const fade = context.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0, "#000000ff");
  fade.addColorStop(0.55, "#0000006b");
  fade.addColorStop(1, "#00000000");
  context.globalCompositeOperation = "destination-out";
  context.fillStyle = fade;
  context.fillRect(0, 0, width, height);
  context.globalCompositeOperation = "source-over";
  context.fillStyle = style.glow;
  context.fillRect(0, height * (1 - FOOT_GLOW * 0.4), width, height * FOOT_GLOW * 0.4);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function paintChevron(context: CanvasRenderingContext2D, left: number, top: number, width: number, height: number): void {
  const thickness = width * CHEVRON_THICKNESS;
  const [start, tip] = [left + width * 0.2, left + width * 0.66];
  const inset = height * 0.12;
  context.beginPath();
  context.moveTo(start, top + inset);
  context.lineTo(start + thickness, top + inset);
  context.lineTo(tip + thickness, top + height / 2);
  context.lineTo(start + thickness, top + height - inset);
  context.lineTo(start, top + height - inset);
  context.lineTo(tip, top + height / 2);
  context.closePath();
  context.fill();
}
