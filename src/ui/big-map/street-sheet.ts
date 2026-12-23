import settings from "../../../config/big-map.json";
import { boxOf, type Box } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { simplified } from "../../geo/simplify";
import type { RoadEdge } from "../../world/road-network";

export type StreetClass = keyof typeof settings.streets.classes;
export type StreetColours = Record<StreetClass | "casing" | "closed", string>;
type Tile = { box: Box; streets: Record<StreetClass, Path2D>; closed: Path2D };

const { tileM, simplifyM, casing, classes, closed: closedLook } = settings.streets;
const CLASSES = Object.keys(classes) as StreetClass[];
const CASED: ReadonlySet<StreetClass> = new Set(["middle", "main", "highway"]);
const MAIN_RANK = 4;
const MIDDLE_RANK = 3;

export class StreetSheet {
  readonly #tiles = new Map<string, Tile>();
  readonly #colours: StreetColours;

  constructor(edges: readonly RoadEdge[], closedEdges: ReadonlySet<number>, colours: StreetColours) {
    this.#colours = colours;
    for (const edge of edges) this.#add(edge, closedEdges.has(edge.id));
  }

  draw(context: CanvasRenderingContext2D, view: Box, scale: number): void {
    const tiles = [...this.#tiles.values()].filter(({ box }) => overlaps(box, view));
    context.lineCap = context.lineJoin = "round";
    for (const name of CLASSES) {
      const { widthM, leastPx, fromScale } = classes[name];
      if (scale < fromScale) continue;
      const width = Math.max(widthM, leastPx / scale);
      const paths = tiles.map(({ streets }) => streets[name]);
      if (CASED.has(name)) strokeAll(context, paths, this.#colours.casing, width + (casing * 2) / scale);
      strokeAll(context, paths, this.#colours[name], width);
    }
    context.save();
    context.lineCap = "butt";
    context.setLineDash(closedLook.dash.map((length) => length / scale));
    strokeAll(context, tiles.map(({ closed }) => closed), this.#colours.closed, closedLook.widthPx / scale);
    context.restore();
  }

  #add(edge: RoadEdge, isClosed: boolean): void {
    const { points } = edge.line;
    const tile = this.#tileAt(points[points.length >> 1]);
    trace(isClosed ? tile.closed : tile.streets[classOf(edge)], simplified(points, simplifyM));
    const box = boxOf(points);
    tile.box.minX = Math.min(tile.box.minX, box.minX);
    tile.box.maxX = Math.max(tile.box.maxX, box.maxX);
    tile.box.minZ = Math.min(tile.box.minZ, box.minZ);
    tile.box.maxZ = Math.max(tile.box.maxZ, box.maxZ);
  }

  #tileAt({ x, z }: Point): Tile {
    const key = `${Math.floor(x / tileM)},${Math.floor(z / tileM)}`;
    const known = this.#tiles.get(key);
    if (known) return known;
    const streets = Object.fromEntries(CLASSES.map((name) => [name, new Path2D()])) as Record<StreetClass, Path2D>;
    const tile = { box: boxOf([]), streets, closed: new Path2D() };
    this.#tiles.set(key, tile);
    return tile;
  }
}

export function classOf({ isHighway, rank, kind }: Pick<RoadEdge, "isHighway" | "rank" | "kind">): StreetClass {
  if (isHighway) return "highway";
  if (rank >= MAIN_RANK) return "main";
  if (rank === MIDDLE_RANK) return "middle";
  return kind === "service" ? "lane" : "side";
}

function strokeAll(context: CanvasRenderingContext2D, paths: readonly Path2D[], colour: string, width: number): void {
  context.strokeStyle = colour;
  context.lineWidth = width;
  for (const path of paths) context.stroke(path);
}

function trace(path: Path2D, points: readonly Point[]): void {
  points.forEach(({ x, z }, i) => (i === 0 ? path.moveTo(x, z) : path.lineTo(x, z)));
}

export function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
}
