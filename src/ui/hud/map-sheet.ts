import look from "../../../config/minimap.json";
import type { Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { RoadIndex } from "../../world/road-index";
import { el } from "../dom";

export type SheetColours = { street: string; closed: string; route: string; mark: string };
type Sheet = { image: HTMLCanvasElement; left: number; top: number; sideM: number };

const { sheet: layout, marks } = look;

export class MapSheet {
  readonly #image: HTMLCanvasElement;
  readonly #roads: RoadIndex;
  readonly #route: Route;
  readonly #closed: ReadonlySet<number>;
  readonly #colours: SheetColours;
  readonly #ratio: number;
  #centre: Point = { x: 0, z: 0 };
  #scale = 0;

  constructor(roads: RoadIndex, route: Route, closedEdges: ReadonlySet<number>, colours: SheetColours, ratio: number) {
    this.#roads = roads;
    this.#route = route;
    this.#closed = closedEdges;
    this.#colours = colours;
    this.#ratio = ratio;
    const side = String(Math.ceil(look.size * ratio * layout.sizes));
    this.#image = el("canvas", { attributes: { width: side, height: side } });
  }

  around(at: Point, scale: number, reachM: number): Sheet {
    if (!this.#covers(at, scale, reachM)) this.#draw(at, scale);
    const sideM = this.#image.width / this.#scale;
    return { image: this.#image, left: this.#centre.x - sideM / 2, top: this.#centre.z - sideM / 2, sideM };
  }

  #covers({ x, z }: Point, scale: number, reachM: number): boolean {
    if (this.#scale === 0) return false;
    const stretch = scale / this.#scale;
    if (stretch > layout.maxStretch || stretch < 1 / layout.maxStretch) return false;
    const strayed = Math.max(Math.abs(x - this.#centre.x), Math.abs(z - this.#centre.z));
    return strayed + reachM <= this.#image.width / this.#scale / 2;
  }

  #draw({ x, z }: Point, scale: number): void {
    this.#centre = { x, z };
    this.#scale = scale;
    const context = this.#image.getContext("2d")!;
    const reach = this.#image.width / scale / 2;
    const unit = this.#ratio / scale;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.#image.width, this.#image.height);
    context.scale(scale, scale);
    context.translate(reach - x, reach - z);
    context.lineCap = context.lineJoin = "round";
    this.#drawStreets(context, { x, z }, reach, unit);
    if (this.#route.isOpen) return;
    context.strokeStyle = this.#colours.route;
    stroke(context, this.#route.line.points, marks.route * unit);
    context.fillStyle = this.#colours.mark;
    for (const gate of this.#route.gates) disc(context, gate, (gate.kind === "checkpoint" ? marks.checkpoint : marks.gate) * unit);
  }

  #drawStreets(context: CanvasRenderingContext2D, at: Point, reach: number, unit: number): void {
    const edges = this.#roads.edgesNear(at, reach);
    context.strokeStyle = this.#colours.street;
    for (const { id, line, halfWidth } of edges) {
      if (!this.#closed.has(id)) stroke(context, line.points, Math.max(halfWidth * 1.6, marks.street * unit));
    }
    const { width, dash, opacity } = marks.closed;
    context.save();
    context.strokeStyle = this.#colours.closed;
    context.globalAlpha = opacity;
    context.lineCap = "butt";
    context.setLineDash(dash.map((length) => length * unit));
    for (const { id, line } of edges) if (this.#closed.has(id)) stroke(context, line.points, width * unit);
    context.restore();
  }
}

export function disc(context: CanvasRenderingContext2D, { x, z }: Point, radius: number): void {
  context.beginPath();
  context.arc(x, z, radius, 0, Math.PI * 2);
  context.fill();
}

export function stroke(context: CanvasRenderingContext2D, points: readonly Point[], width: number): void {
  context.lineWidth = width;
  context.beginPath();
  points.forEach(({ x, z }, i) => (i === 0 ? context.moveTo(x, z) : context.lineTo(x, z)));
  context.stroke();
}
