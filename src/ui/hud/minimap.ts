import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { el } from "../dom";
import { drawOpenGates } from "./map-gates";

const SIZE_PX = 220;
const MAX_STATIC_PX = 4096;
const PLAYER_Y = 0.62;

export class Minimap {
  readonly element = el("canvas", { class: "hud-minimap", attributes: { "aria-hidden": "true" } });
  readonly #context: CanvasRenderingContext2D;
  readonly #streets: HTMLCanvasElement;
  readonly #palette = readPalette();
  readonly #route: Route;
  readonly #half: number;
  readonly #ratio = Math.min(2, window.devicePixelRatio || 1);
  readonly #scale: number;

  constructor(city: City, route: Route) {
    this.#route = route;
    this.#half = city.half;
    this.#scale = (SIZE_PX * this.#ratio) / (2 * text.settings.minimapRangeM);
    this.element.width = this.element.height = SIZE_PX * this.#ratio;
    this.#context = this.element.getContext("2d")!;
    this.#streets = this.#prerender(city);
  }

  draw({ player, racers, traffic }: RaceView): void {
    const context = this.#context;
    const size = this.element.width;
    const { x, z, heading } = player.vehicle;
    context.clearRect(0, 0, size, size);
    context.save();
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.fillStyle = this.#palette.ground;
    context.globalAlpha = 0.72;
    context.fill();
    context.globalAlpha = 1;
    context.clip();
    context.translate(size / 2, size * PLAYER_Y);
    context.rotate(-heading);
    context.scale(this.#scale, this.#scale);
    context.translate(-x, -z);
    context.drawImage(this.#streets, -this.#half, -this.#half, this.#half * 2, this.#half * 2);
    if (!this.#route.isOpen) this.#drawGate(player.nextGate);
    for (const car of traffic) this.#dot(car, 3, this.#palette.traffic);
    for (const racer of racers) if (!racer.isPlayer) this.#dot(racer.vehicle, 5.5, racer.paint);
    context.restore();
    if (this.#route.isOpen) this.#drawRemaining(player.nextGate, player.vehicle);
    this.#drawArrow();
  }

  #prerender(city: City): HTMLCanvasElement {
    const scale = Math.min(this.#scale, MAX_STATIC_PX / (2 * city.half));
    const side = String(Math.ceil(city.half * 2 * scale));
    const canvas = el("canvas", { attributes: { width: side, height: side } });
    const context = canvas.getContext("2d")!;
    context.scale(scale, scale);
    context.translate(city.half, city.half);
    context.lineCap = context.lineJoin = "round";
    context.strokeStyle = this.#palette.street;
    for (const edge of city.network.edges) stroke(context, edge.line.points, edge.halfWidth * 1.6);
    if (this.#route.isOpen) return canvas;
    context.strokeStyle = this.#palette.route;
    stroke(context, this.#route.line.points, 6);
    context.fillStyle = this.#palette.mark;
    for (const gate of this.#route.gates) disc(context, gate, gate.kind === "checkpoint" ? 5 : 8);
    return canvas;
  }

  #drawRemaining(nextGate: number, player: Point & { heading: number }): void {
    const size = this.element.width;
    const frame = {
      centre: { x: size / 2, z: size / 2 },
      anchor: { x: size / 2, z: size * PLAYER_Y },
      radius: size / 2,
      scale: this.#scale,
      ratio: this.#ratio,
    };
    const colours = { plain: this.#palette.mark, target: this.#palette.route, ink: this.#palette.ground };
    drawOpenGates(this.#context, { gates: this.#route.gates, nextGate, player }, frame, colours);
  }

  #drawGate(index: number): void {
    const gate = this.#route.gates[index];
    if (!gate) return;
    const context = this.#context;
    context.strokeStyle = this.#palette.next;
    context.lineWidth = 4;
    context.beginPath();
    context.arc(gate.x, gate.z, 12, 0, Math.PI * 2);
    context.stroke();
  }

  #dot(at: Point, radius: number, colour: string): void {
    this.#context.fillStyle = colour;
    disc(this.#context, at, radius);
  }

  #drawArrow(): void {
    const context = this.#context;
    const size = this.element.width;
    const unit = 8 * this.#ratio;
    context.save();
    context.translate(size / 2, size * PLAYER_Y);
    context.beginPath();
    context.moveTo(0, -unit * 1.3);
    context.lineTo(unit, unit);
    context.lineTo(0, unit * 0.45);
    context.lineTo(-unit, unit);
    context.closePath();
    context.fillStyle = this.#palette.mark;
    context.strokeStyle = this.#palette.ground;
    context.lineWidth = 2 * this.#ratio;
    context.stroke();
    context.fill();
    context.restore();
  }
}

function stroke(context: CanvasRenderingContext2D, points: readonly Point[], width: number): void {
  context.lineWidth = width;
  context.beginPath();
  points.forEach(({ x, z }, i) => (i === 0 ? context.moveTo(x, z) : context.lineTo(x, z)));
  context.stroke();
}

function disc(context: CanvasRenderingContext2D, { x, z }: Point, radius: number): void {
  context.beginPath();
  context.arc(x, z, radius, 0, Math.PI * 2);
  context.fill();
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string) => styles.getPropertyValue(name).trim();
  return {
    ground: read("--color-asphalt"),
    street: read("--color-muted"),
    route: read("--color-lane-yellow"),
    mark: read("--color-sign-white"),
    next: read("--color-sign-green-bright"),
    traffic: read("--color-detour-orange"),
  };
}
