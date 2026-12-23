import type { Point } from "../../geo/projection";

export type ArrowLook = { size: number; rimWidth: number; fill: string; rim: string };

export function drawArrow(context: CanvasRenderingContext2D, { x, z, heading }: Point & { heading: number }, { size, rimWidth, fill, rim }: ArrowLook): void {
  context.save();
  context.translate(x, z);
  context.rotate(heading);
  context.beginPath();
  context.moveTo(0, -size * 1.3);
  context.lineTo(size, size);
  context.lineTo(0, size * 0.45);
  context.lineTo(-size, size);
  context.closePath();
  context.fillStyle = fill;
  context.strokeStyle = rim;
  context.lineWidth = rimWidth;
  context.stroke();
  context.fill();
  context.restore();
}
