import { BufferGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace } from "three";
import type { City } from "../../world/city";
import type { Point } from "../../geo/projection";
import { junctionRadius } from "../../world/road-network";
import { linear, look, type Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";
import type { CityLights } from "../lights/city-lights";
import type { ResourceBin } from "./resource-bin";
import type { StreetFrame } from "./street-frame";
import type { StreetPlan } from "./street-plan";

type Stand = Point & { y: number; acrossX: number; acrossZ: number };
type Rect = { u0: number; v0: number; u1: number; v1: number };

const { closures: style } = look;
const SHEET_PX = 256;
const STRIPES: Rect = { u0: 0, v0: 0.76, u1: 1, v1: 0.99 };
const SIGN: Rect = { u0: 0.01, v0: 0.26, u1: 0.99, v1: 0.74 };
const BLANK: Rect = { u0: 0.4, v0: 0.05, u1: 0.6, v1: 0.15 };
const BOARD_HEIGHTS = [0.45, 0.88, 1.31];
const BOARD_M = { height: 0.27, depth: 0.05 };
const POST_M = { width: 0.08, height: 1.6, inset: 0.18 };
const FOOT_M = 0.75;
const SIGN_M = { width: 1.5, height: 0.78, y: 1.98 };
const WHITE: Rgb = [1, 1, 1];

export type Closures = { mesh: Mesh; block(closed: ReadonlySet<number>): void; dispose(): void };

export function buildClosures(city: City, plan: StreetPlan, lights: CityLights, bin: ResourceBin): Closures {
  const map = bin.keep(createSheet());
  const material = bin.keep(lights.illuminate(new MeshStandardMaterial({ map, vertexColors: true, roughness: 0.7 })));
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.name = "closures";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return {
    mesh,
    block(closed) {
      const builder = new MeshBuilder();
      for (const edgeId of closed) {
        const frame = plan.frameOf(edgeId);
        if (frame) blockBothEnds(builder, frame, city);
      }
      mesh.geometry.dispose();
      mesh.geometry = builder.toGeometry();
      mesh.visible = !builder.isEmpty;
    },
    dispose() {
      mesh.geometry.dispose();
    },
  };
}

function blockBothEnds(builder: MeshBuilder, frame: StreetFrame, { network }: City): void {
  const { edge } = frame;
  for (const isStart of [true, false]) {
    const radius = junctionRadius(network, isStart ? edge.from : edge.to);
    const along = Math.min(edge.line.length / 2, radius + style.setbackM);
    const s = isStart ? along : edge.line.length - along;
    const pose = frame.poseAt(s);
    blockStreet(builder, edge.halfWidth + style.sideReachM, (offset) => {
      const point = { x: pose.x - pose.dirZ * offset, z: pose.z + pose.dirX * offset };
      return { ...point, y: frame.heightAt(point, s), acrossX: -pose.dirZ, acrossZ: pose.dirX };
    });
  }
}

function blockStreet(builder: MeshBuilder, halfWidth: number, standAt: (offset: number) => Stand): void {
  const room = halfWidth * 2;
  const count = Math.max(1, Math.floor((room + style.gapM) / (style.panelM + style.gapM)));
  const width = Math.min(style.panelM, room - style.gapM);
  const pitch = room / count;
  const signed = Math.floor((count - 1) / 2);
  for (let i = 0; i < count; i++) addBarricade(builder, standAt((i - (count - 1) / 2) * pitch), width, i === signed);
}

function addBarricade(builder: MeshBuilder, stand: Stand, width: number, hasSign: boolean): void {
  const metal = linear(style.metal);
  for (const height of BOARD_HEIGHTS) {
    addPanel(builder, stand, { across: 0, y: height, width, height: BOARD_M.height, depth: BOARD_M.depth }, STRIPES, WHITE);
  }
  for (const side of [-1, 1]) {
    const across = side * (width / 2 - POST_M.inset);
    const post = { across, y: POST_M.height / 2, width: POST_M.width, height: POST_M.height, depth: 0.1 };
    addPanel(builder, stand, post, BLANK, metal);
    addPanel(builder, stand, { across, y: 0.06, width: 0.1, height: 0.12, depth: FOOT_M * 2 }, BLANK, metal);
  }
  if (!hasSign) return;
  const { y, width: signWidth, height } = SIGN_M;
  addPanel(builder, stand, { across: 0, y, width: signWidth, height, depth: 0.04 }, SIGN, WHITE);
}

type Panel = { across: number; y: number; width: number; height: number; depth: number };

function addPanel(builder: MeshBuilder, stand: Stand, panel: Panel, rect: Rect, colour: Rgb): void {
  const { acrossX, acrossZ } = stand;
  const [halfWidth, halfHeight, halfDepth] = [panel.width / 2, panel.height / 2, panel.depth / 2];
  const at = (across: number, up: number, out: number, u: number, v: number) =>
    builder.vertex(
      stand.x + acrossX * (panel.across + across * halfWidth) + acrossZ * out * halfDepth,
      stand.y + panel.y + up * halfHeight,
      stand.z + acrossZ * (panel.across + across * halfWidth) - acrossX * out * halfDepth,
      u,
      v,
    );
  const { u0, v0, u1, v1 } = rect;
  builder.tinted(colour);
  for (const out of [1, -1]) {
    builder.facing(acrossZ * out, 0, -acrossX * out);
    builder.quad(at(out, -1, out, u0, v0), at(-out, -1, out, u1, v0), at(-out, 1, out, u1, v1), at(out, 1, out, u0, v1));
    builder.facing(acrossX * out, 0, acrossZ * out);
    builder.quad(at(out, -1, -out, u0, v0), at(out, -1, out, u0, v0), at(out, 1, out, u0, v1), at(out, 1, -out, u0, v1));
  }
  builder.facing(0, 1, 0);
  builder.quad(at(1, 1, 1, u0, v1), at(-1, 1, 1, u1, v1), at(-1, 1, -1, u1, v1), at(1, 1, -1, u0, v1));
}

function createSheet(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = SHEET_PX;
  canvas.height = SHEET_PX;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser refused to create a canvas for the closed streets.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, SHEET_PX, SHEET_PX);
  const stripesBottom = SHEET_PX * 0.25;
  context.save();
  context.beginPath();
  context.rect(0, 0, SHEET_PX, stripesBottom);
  context.clip();
  context.fillStyle = style.orange;
  const pitch = SHEET_PX / 4;
  for (let x = -pitch * 2; x < SHEET_PX + pitch; x += pitch) {
    context.beginPath();
    context.moveTo(x, stripesBottom);
    context.lineTo(x + pitch / 2, stripesBottom);
    context.lineTo(x + pitch / 2 + stripesBottom, 0);
    context.lineTo(x + stripesBottom, 0);
    context.fill();
  }
  context.restore();
  paintSign(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function paintSign(context: CanvasRenderingContext2D): void {
  const top = SHEET_PX * 0.26;
  const height = SHEET_PX * 0.48;
  context.fillStyle = "#17191c";
  context.fillRect(0, top, SHEET_PX, height);
  context.fillStyle = style.orange;
  context.fillRect(5, top + 5, SHEET_PX - 10, height - 10);
  context.fillStyle = "#17191c";
  context.font = `900 ${height * 0.4}px Overpass, "Arial Narrow", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  style.sign.forEach((word, i) => context.fillText(word, SHEET_PX / 2, top + height * (0.31 + i * 0.42), SHEET_PX - 26));
}
