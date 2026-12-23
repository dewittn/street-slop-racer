import settings from "../../../config/big-map.json";
import type { Point } from "../../geo/projection";
import { drawArrow } from "../hud/map-arrow";
import { drawMarkers } from "../hud/map-gates";
import { disc } from "../hud/map-sheet";
import { signFont } from "../hud/map-signs";
import type { Marks, Pin, PlacedTag } from "./map-marks";
import type { NamePlate, PlateLook } from "./name-layout";

export type WayKind = "ahead" | "back";
export type Ink = Record<"asphalt" | "white" | "yellow" | "green" | "highway" | "muted" | "halo", string>;

const { plate } = settings.names;
const { carPx, targetPx, haloPx, passingPx, rivalPx, rimPx, tag: tagLook, way: wayLook, aimPx } = settings.marks;

export class MapPainter {
  readonly #context: CanvasRenderingContext2D;
  readonly #ink: Ink;

  constructor(context: CanvasRenderingContext2D, ink: Ink) {
    this.#context = context;
    this.#ink = ink;
  }

  way(points: readonly Point[], kind: WayKind = "ahead"): void {
    if (points.length < 2) return;
    const context = this.#context;
    const { widthPx, casingPx, dashPx } = wayLook;
    context.lineCap = context.lineJoin = "round";
    context.beginPath();
    points.forEach(({ x, z }, i) => (i === 0 ? context.moveTo(x, z) : context.lineTo(x, z)));
    context.strokeStyle = this.#ink.asphalt;
    context.lineWidth = widthPx + casingPx * 2;
    context.stroke();
    context.setLineDash(kind === "back" ? dashPx : []);
    context.strokeStyle = kind === "back" ? this.#ink.white : this.#ink.yellow;
    context.lineWidth = widthPx;
    context.stroke();
    context.setLineDash([]);
  }

  wayArrows(arrows: readonly (Point & { angle: number })[]): void {
    const context = this.#context;
    const { arrowPx } = wayLook;
    context.strokeStyle = this.#ink.asphalt;
    context.lineWidth = arrowPx / 2;
    context.beginPath();
    for (const { x, z, angle } of arrows) {
      const corner = (along: number, aside: number): [number, number] => [
        x + (Math.cos(angle) * along - Math.sin(angle) * aside) * arrowPx,
        z + (Math.sin(angle) * along + Math.cos(angle) * aside) * arrowPx,
      ];
      context.moveTo(...corner(-0.4, -0.6));
      context.lineTo(...corner(0.4, 0));
      context.lineTo(...corner(-0.4, 0.6));
    }
    context.stroke();
  }

  names(plates: readonly NamePlate[]): void {
    const context = this.#context;
    const { asphalt, white, yellow, green, highway } = this.#ink;
    const looks: Record<Exclude<PlateLook, "plain">, { fill: string; ink: string }> = {
      wanted: { fill: yellow, ink: asphalt },
      highway: { fill: highway, ink: asphalt },
      main: { fill: green, ink: white },
    };
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const { x, z, angle, width, height, text, fontPx, look } of plates) {
      context.save();
      context.translate(x, z);
      context.rotate(angle);
      context.font = signFont(fontPx);
      if (look === "plain") this.#haloed(text, fontPx);
      else this.#onPlate(text, { width, height, fontPx, ...looks[look] });
      context.restore();
    }
  }

  marks({ gates, pin, passing, rivals }: Marks, tags: readonly PlacedTag[]): void {
    const { asphalt, white, yellow } = this.#ink;
    for (const at of passing) this.#dot(at, passingPx, white);
    for (const { paint, ...at } of rivals) this.#dot(at, rivalPx, paint, white);
    if (pin) this.#pinNose(pin);
    drawMarkers(this.#context, gates, { plain: white, target: yellow, ink: asphalt });
    for (const tag of tags) this.#tag(tag);
  }

  car(at: Point & { heading: number }): void {
    const { asphalt, white, halo } = this.#ink;
    this.#context.fillStyle = halo;
    disc(this.#context, at, haloPx);
    drawArrow(this.#context, at, { size: carPx, rimWidth: carPx * 0.4, fill: white, rim: asphalt });
  }

  aim({ x, z }: Point): void {
    const context = this.#context;
    context.beginPath();
    context.arc(x, z, aimPx, 0, Math.PI * 2);
    for (const [right, down] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      context.moveTo(x + right * aimPx * 0.55, z + down * aimPx * 0.55);
      context.lineTo(x + right * aimPx * 1.5, z + down * aimPx * 1.5);
    }
    for (const [colour, width] of [[this.#ink.asphalt, 5], [this.#ink.yellow, 2.5]] as const) {
      context.strokeStyle = colour;
      context.lineWidth = width;
      context.stroke();
    }
  }

  #dot(at: Point, radius: number, fill: string, rim = this.#ink.asphalt): void {
    this.#context.fillStyle = rim;
    disc(this.#context, at, radius + rimPx);
    this.#context.fillStyle = fill;
    disc(this.#context, at, radius);
  }

  #pinNose({ x, z, angle }: Pin): void {
    const context = this.#context;
    context.save();
    context.translate(x, z);
    context.rotate(angle);
    context.beginPath();
    context.moveTo(targetPx * 0.6, -targetPx * 0.95);
    context.lineTo(targetPx * 1.9, 0);
    context.lineTo(targetPx * 0.6, targetPx * 0.95);
    context.closePath();
    context.fillStyle = this.#ink.yellow;
    context.strokeStyle = this.#ink.asphalt;
    context.lineWidth = rimPx * 2;
    context.stroke();
    context.fill();
    context.restore();
  }

  #tag({ x, z, width, height, text, isTarget }: PlacedTag): void {
    const context = this.#context;
    const { asphalt, white, yellow } = this.#ink;
    context.fillStyle = isTarget ? yellow : asphalt;
    context.beginPath();
    context.roundRect(x - width / 2, z - height / 2, width, height, tagLook.corner);
    context.fill();
    context.fillStyle = isTarget ? asphalt : white;
    context.font = signFont(tagLook.fontPx);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, x, z + tagLook.fontPx * plate.baselineShift);
  }

  #haloed(text: string, fontPx: number): void {
    const context = this.#context;
    context.lineJoin = "round";
    context.lineWidth = plate.haloPx;
    context.strokeStyle = this.#ink.asphalt;
    context.strokeText(text, 0, fontPx * plate.baselineShift);
    context.fillStyle = this.#ink.white;
    context.fillText(text, 0, fontPx * plate.baselineShift);
  }

  #onPlate(text: string, { width, height, fontPx, fill, ink }: { width: number; height: number; fontPx: number; fill: string; ink: string }): void {
    const context = this.#context;
    context.fillStyle = fill;
    context.strokeStyle = ink;
    context.lineWidth = plate.rimPx;
    context.beginPath();
    context.roundRect(-width / 2, -height / 2, width, height, plate.corner);
    context.fill();
    context.stroke();
    context.fillStyle = ink;
    context.fillText(text, 0, fontPx * plate.baselineShift);
  }
}
