import * as THREE from "three";
import look from "../../../../config/race-look.json";

export type Painter = (context: CanvasRenderingContext2D, width: number, height: number) => void;

const { colors, font } = look.signs;
const SHARPNESS = 8;
const CHECKED_ROWS = 6;
const CHECKED_COLUMNS = 6;
const WORD_FILL = 0.92;

export function paintedTexture(width: number, height: number, paint: Painter): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw the race signs.");
  paint(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = SHARPNESS;
  return texture;
}

export function repaintWithSignFont(texture: THREE.CanvasTexture, paint: Painter): void {
  const canvas = texture.image as HTMLCanvasElement;
  const context = canvas.getContext("2d");
  if (!context || !document.fonts) return;
  document.fonts.load(font).then(
    () => {
      paint(context, canvas.width, canvas.height);
      texture.needsUpdate = true;
    },
    () => undefined,
  );
}

export const paintChecks: Painter = (context, width, height) => {
  context.fillStyle = colors.white;
  context.fillRect(0, 0, width, height);
  context.fillStyle = colors.ink;
  context.fillRect(0, 0, width / 2, height / 2);
  context.fillRect(width / 2, height / 2, width / 2, height / 2);
};

export const paintEdgeLines: Painter = (context, width, height) => {
  context.fillStyle = colors.green;
  context.fillRect(0, 0, width, height);
  context.fillStyle = colors.white;
  const line = height * 0.07;
  context.fillRect(0, line * 1.4, width, line);
  context.fillRect(0, height - line * 2.4, width, line);
};

export function bannerPainter(word: string, isFinish: boolean): Painter {
  return (context, width, height) => {
    context.fillStyle = isFinish ? colors.ink : colors.green;
    context.fillRect(0, 0, width, height);
    context.fillStyle = colors.white;
    const rule = height * 0.05;
    context.fillRect(0, rule, width, rule);
    context.fillRect(0, height - rule * 2, width, rule);
    if (isFinish) paintCheckedEnds(context, width, height);
    context.font = font;
    context.fillStyle = colors.white;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    const { actualBoundingBoxAscent: capHeight, width: wordWidth } = context.measureText(word);
    const room = width - (isFinish ? CHECKED_COLUMNS * 2 * (height / CHECKED_ROWS) : 0);
    const fit = Math.min(1, (room * WORD_FILL) / wordWidth);
    context.save();
    context.translate(width / 2, height / 2);
    context.scale(fit, fit);
    context.fillText(word, 0, capHeight / 2);
    context.restore();
  };
}

function paintCheckedEnds(context: CanvasRenderingContext2D, width: number, height: number): void {
  const cell = height / CHECKED_ROWS;
  for (let row = 0; row < CHECKED_ROWS; row++) {
    for (let column = 0; column < CHECKED_COLUMNS; column++) {
      context.fillStyle = (row + column) % 2 === 0 ? colors.white : colors.ink;
      context.fillRect(column * cell, row * cell, cell, cell);
      context.fillRect(width - (column + 1) * cell, row * cell, cell, cell);
    }
  }
}

export const paintChevron: Painter = (context, width, height) => {
  context.fillStyle = colors.ink;
  context.fillRect(0, 0, width, height);
  context.strokeStyle = colors.yellow;
  context.lineWidth = width * 0.035;
  context.strokeRect(width * 0.045, height * 0.045, width * 0.91, height * 0.91);
  context.fillStyle = colors.yellow;
  context.beginPath();
  const points = [[0.2, 0.13], [0.5, 0.13], [0.84, 0.5], [0.5, 0.87], [0.2, 0.87], [0.54, 0.5]];
  points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x * width, y * height) : context.lineTo(x * width, y * height)));
  context.closePath();
  context.fill();
};
