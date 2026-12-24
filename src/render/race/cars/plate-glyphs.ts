import { NoColorSpace, type Texture } from "three";
import look from "../../../../config/race-look.json";
import { paintedTexture } from "../../painted-texture";

const GLYPHS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const GLYPH_COUNT = GLYPHS.length;
const WIDTH_PX = 48;
const HEIGHT_PX = 72;

export function createPlateGlyphs(): Texture {
  const texture = paintedTexture(WIDTH_PX * GLYPHS.length, HEIGHT_PX, paintGlyphs);
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function glyphNumbers(word: string): number[] {
  return [...word].map((letter) => {
    const index = GLYPHS.indexOf(letter);
    if (index < 0) throw new Error(`"${letter}" isn't one of the letters painted on cars.`);
    return index;
  });
}

function paintGlyphs(pen: CanvasRenderingContext2D, width: number, height: number): void {
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = "#fff";
  pen.font = look.cars.plateFont;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  [...GLYPHS].forEach((glyph, index) => pen.fillText(glyph, (index + 0.5) * WIDTH_PX, height * 0.54, WIDTH_PX * 0.86));
}
