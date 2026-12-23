import look from "../../../config/minimap.json";
import type { Route } from "../../course/types";
import type { Point } from "../../geo/projection";
import type { Racer, RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { el } from "../dom";
import { drawMarkers, gateMarkers, type GateMarker, type MapFrame } from "./map-gates";
import { disc, MapSheet } from "./map-sheet";
import { drawSigns, layOutSigns, signFont } from "./map-signs";
import { StreetBlade } from "./street-blade";
import { StreetGuide } from "./street-guide";

const { size: SIZE, overhang, playerY, range, marks } = look;
const WIDTH = overhang.left + SIZE + overhang.right;
const ARROW = 10;
const NEXT_GATE = { radius: 12, width: 4 };

export class Minimap {
  readonly #blade = new StreetBlade();
  readonly #canvas = el("canvas", { class: "hud-minimap", attributes: { "aria-hidden": "true" } });
  readonly element = el("div", { class: "hud-corner hud-map" }, [this.#canvas, this.#blade.element]);
  readonly #context: CanvasRenderingContext2D;
  readonly #palette = readPalette();
  readonly #route: Route;
  readonly #guide: StreetGuide;
  readonly #sheet: MapSheet;
  readonly #ratio = Math.min(2, window.devicePixelRatio || 1);
  #rangeM = range.nearM;

  constructor(city: City, route: Route, closedEdges: ReadonlySet<number>) {
    this.#route = route;
    this.#guide = new StreetGuide(city, closedEdges);
    this.#sheet = new MapSheet(city.roads, route, this.#palette, this.#ratio);
    this.#canvas.width = WIDTH * this.#ratio;
    this.#canvas.height = SIZE * this.#ratio;
    this.#canvas.style.left = `${(-overhang.left / SIZE) * 100}%`;
    this.#canvas.style.width = `${(WIDTH / SIZE) * 100}%`;
    this.#context = this.#canvas.getContext("2d")!;
  }

  draw({ player, racers, traffic }: RaceView, dt: number, ghost?: Point): void {
    const { vehicle, isWrecked, nextGate } = player;
    this.#rangeM = easeRange(this.#rangeM, Math.hypot(vehicle.vx, vehicle.vz), dt);
    const reachM = 2 * this.#rangeM * playerY;
    if (!isWrecked) this.#guide.update(vehicle, reachM);
    this.#blade.update(this.#guide.street, dt);
    const frame = this.#frame();
    const context = this.#context;
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    context.save();
    this.#openMap(frame, vehicle);
    const { image, left, top, sideM } = this.#sheet.around(vehicle, frame.scale, reachM);
    context.drawImage(image, left, top, sideM, sideM);
    const unit = frame.ratio / frame.scale;
    if (!this.#route.isOpen) this.#ringGate(nextGate, unit);
    for (const car of traffic) this.#dot(car, marks.traffic * unit, this.#palette.traffic);
    if (ghost) this.#drawGhost(ghost, unit);
    for (const racer of racers) if (!racer.isPlayer) this.#drawRival(racer, unit);
    context.restore();
    this.#drawArrow(frame.anchor);
    const markers = this.#route.isOpen ? gateMarkers(this.#route.gates, nextGate, vehicle, frame) : [];
    this.#drawSigns(vehicle, frame, markers);
    drawMarkers(context, markers, { plain: this.#palette.mark, target: this.#palette.route, ink: this.#palette.ground });
  }

  #frame(): MapFrame {
    const ratio = this.#ratio;
    const middle = (overhang.left + SIZE / 2) * ratio;
    return {
      centre: { x: middle, z: (SIZE / 2) * ratio },
      anchor: { x: middle, z: SIZE * playerY * ratio },
      radius: (SIZE / 2) * ratio,
      scale: (SIZE * ratio) / (2 * this.#rangeM),
      ratio,
    };
  }

  #openMap({ centre, anchor, radius, scale }: MapFrame, { x, z, heading }: Point & { heading: number }): void {
    const context = this.#context;
    context.beginPath();
    context.arc(centre.x, centre.z, radius, 0, Math.PI * 2);
    context.fillStyle = this.#palette.ground;
    context.globalAlpha = 0.72;
    context.fill();
    context.globalAlpha = 1;
    context.clip();
    context.translate(anchor.x, anchor.z);
    context.rotate(-heading);
    context.scale(scale, scale);
    context.translate(-x, -z);
  }

  #drawSigns(player: Point & { heading: number }, frame: MapFrame, markers: readonly GateMarker[]): void {
    const context = this.#context;
    const measure = (text: string, fontPx: number) => {
      context.font = signFont(fontPx);
      return context.measureText(text).width;
    };
    const signs = layOutSigns(this.#guide.ahead, { player, frame, markers, canvasWidth: this.#canvas.width - frame.ratio * 2, measure });
    drawSigns(context, signs, { plate: this.#palette.sign, next: this.#palette.next, ink: this.#palette.mark }, frame.ratio);
  }

  #ringGate(index: number, unit: number): void {
    const gate = this.#route.gates[index];
    if (!gate) return;
    const context = this.#context;
    context.strokeStyle = this.#palette.next;
    context.lineWidth = NEXT_GATE.width * unit;
    context.beginPath();
    context.arc(gate.x, gate.z, NEXT_GATE.radius * unit, 0, Math.PI * 2);
    context.stroke();
  }

  #drawRival({ vehicle, paint }: Racer, unit: number): void {
    this.#dot(vehicle, (marks.rival + marks.rivalRim) * unit, this.#palette.mark);
    this.#dot(vehicle, marks.rival * unit, paint);
  }

  #drawGhost(at: Point, unit: number): void {
    const context = this.#context;
    context.strokeStyle = this.#palette.ghost;
    context.lineWidth = marks.ghostRim * unit;
    context.beginPath();
    context.arc(at.x, at.z, marks.ghost * unit, 0, Math.PI * 2);
    context.stroke();
  }

  #dot(at: Point, radius: number, colour: string): void {
    this.#context.fillStyle = colour;
    disc(this.#context, at, radius);
  }

  #drawArrow({ x, z }: Point): void {
    const context = this.#context;
    const unit = ARROW * this.#ratio;
    context.save();
    context.translate(x, z);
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

export function easeRange(shown: number, speed: number, dt: number): number {
  const wanted = range.nearM + (range.farM - range.nearM) * Math.min(1, speed / range.farSpeed);
  return shown + (wanted - shown) * (1 - Math.exp(-range.easePerSecond * Math.max(0, dt)));
}

function readPalette() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name: string) => styles.getPropertyValue(name).trim();
  return {
    ground: read("--color-asphalt"),
    street: read("--color-muted"),
    route: read("--color-lane-yellow"),
    mark: read("--color-sign-white"),
    sign: read("--color-sign-green"),
    next: read("--color-sign-green-bright"),
    traffic: read("--color-detour-orange"),
    ghost: read("--color-ghost"),
  };
}
