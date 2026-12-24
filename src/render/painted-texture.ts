import { CanvasTexture, SRGBColorSpace } from "three";

export type Painter = (context: CanvasRenderingContext2D, width: number, height: number) => void;

const SHARPNESS = 8;

export function paintedTexture(width: number, height: number, paint: Painter): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  paintOn(canvas, paint);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = SHARPNESS;
  return texture;
}

export function repaint(texture: CanvasTexture, paint: Painter): void {
  paintOn(texture.image as HTMLCanvasElement, paint);
  texture.needsUpdate = true;
}

export function onceFontLoads(font: string, work: () => void): void {
  document.fonts.load(font).then(work).catch(reportError);
}

function paintOn(canvas: HTMLCanvasElement, paint: Painter): void {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser refused to create a canvas to paint on.");
  paint(context, canvas.width, canvas.height);
}
