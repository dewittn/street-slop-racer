import settings from "../../../config/big-map.json";
import { signedArea, type Polygon } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { simplified } from "../../geo/simplify";
import type { City } from "../../world/city";
import type { SurfaceKind } from "../../world/landscape";
import { el } from "../dom";

export type GroundColours = Record<"land" | "green" | "sand" | "water" | "edge", string>;
type Fill = "green" | "sand" | "water";

const { simplifyM, leastAreaM2, seaPx, shoreM } = settings.ground;
const EDGE_PX = 2;
const OPAQUE = 255;
const FILLS: Partial<Record<SurfaceKind, Fill>> = {
  park: "green",
  wood: "green",
  grass: "green",
  scrub: "green",
  meadow: "green",
  sand: "sand",
  water: "water",
};

export class MapGround {
  readonly #half: number;
  readonly #colours: GroundColours;
  readonly #shapes: Record<Fill, Path2D> = { green: new Path2D(), sand: new Path2D(), water: new Path2D() };
  readonly #sea?: HTMLCanvasElement;

  constructor(city: City, colours: GroundColours) {
    this.#half = city.half;
    this.#colours = colours;
    for (const surface of city.landscape.surfaces) {
      const fill = FILLS[surface.kind];
      if (fill && Math.abs(signedArea(surface.ring)) > leastAreaM2) addPolygon(this.#shapes[fill], surface);
    }
    if (city.landscape.hasCoastline) this.#sea = paintSea(city, colours.water);
  }

  draw(context: CanvasRenderingContext2D, pixelM: number): void {
    const half = this.#half;
    const { land, green, sand, water, edge } = this.#colours;
    const square = new Path2D();
    square.rect(-half, -half, half * 2, half * 2);
    context.save();
    context.clip(square);
    context.fillStyle = land;
    context.fill(square);
    if (this.#sea) context.drawImage(this.#sea, -half, -half, half * 2, half * 2);
    for (const [name, colour] of [["green", green], ["sand", sand], ["water", water]] as const) {
      context.fillStyle = colour;
      context.fill(this.#shapes[name]);
    }
    context.restore();
    context.strokeStyle = edge;
    context.lineWidth = EDGE_PX * pixelM;
    context.stroke(square);
  }
}

function addPolygon(path: Path2D, { ring, holes }: Polygon): void {
  addRing(path, ring, 1);
  for (const hole of holes) addRing(path, hole, -1);
}

function addRing(path: Path2D, ring: readonly Point[], turn: 1 | -1): void {
  const outline = simplified(ring, simplifyM);
  if (outline.length < 3) return;
  const points = Math.sign(signedArea(outline)) === turn ? outline : outline.reverse();
  points.forEach(({ x, z }, i) => (i === 0 ? path.moveTo(x, z) : path.lineTo(x, z)));
  path.closePath();
}

function paintSea({ half, ground: { terrain } }: City, colour: string): HTMLCanvasElement {
  const side = Math.min(seaPx, Math.round((half * 2) / terrain.shape.cellSize));
  const sea = el("canvas", { attributes: { width: String(side), height: String(side) } });
  const context = sea.getContext("2d")!;
  const picture = context.createImageData(side, side);
  const metres = (half * 2) / side;
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const height = terrain.heights[terrain.indexAt((column + 0.5) * metres - half, (row + 0.5) * metres - half)];
      const depth = (terrain.seaLevel - height) / shoreM;
      picture.data[(row * side + column) * 4 + 3] = OPAQUE * Math.min(1, Math.max(0, depth));
    }
  }
  context.putImageData(picture, 0, 0);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = colour;
  context.fillRect(0, 0, side, side);
  return sea;
}
