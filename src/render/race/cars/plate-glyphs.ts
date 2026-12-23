import * as THREE from "three";
import look from "../../../../config/race-look.json";

const GLYPHS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export const GLYPH_COUNT = GLYPHS.length;
const WIDTH_PX = 48;
const HEIGHT_PX = 72;

export function createPlateGlyphs(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH_PX * GLYPHS.length;
  canvas.height = HEIGHT_PX;
  const pen = canvas.getContext("2d");
  if (pen) {
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "#fff";
    pen.font = look.cars.plateFont;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    [...GLYPHS].forEach((glyph, index) => pen.fillText(glyph, (index + 0.5) * WIDTH_PX, HEIGHT_PX * 0.54, WIDTH_PX * 0.86));
  }
  const texture = new THREE.CanvasTexture(canvas);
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
