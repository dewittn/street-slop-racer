import { createRandom, pick, type Random } from "../../geo/random";
import { look } from "./look";
import { TILE_PX, type TilePainter } from "./tile-painter";
import type { TileRecipe } from "./tile-set";
import { paintWall } from "./wall-patterns";

type WindowStyle = (typeof look.windowStyles)[keyof typeof look.windowStyles];
type Opening = { x: number; y: number; width: number; height: number };

export const STOREY_UNITS = 3.3;
export const CELLS_PER_SIDE = 2;

const BAY_CELL_WIDTH_M = 1.7;
const CURTAIN_CHANCE = 0.55;
const FRAME_M = 0.055;
const SILL_M = 0.09;

export function windowRecipes(): TileRecipe[] {
  return Object.entries(look.windowStyles).map(([name, style], i) => ({
    name,
    grain: 0.07,
    paint: (painter) => paintWindowTile(painter, style, name.startsWith("bay-") ? BAY_CELL_WIDTH_M : look.buildings.bayWidthM, i),
  }));
}

function paintWindowTile(painter: TilePainter, style: WindowStyle, bayWidth: number, seed: number): void {
  const random = createRandom(look.seed + seed);
  const size = TILE_PX / CELLS_PER_SIDE;
  for (let row = 0; row < CELLS_PER_SIDE; row++) {
    for (let column = 0; column < CELLS_PER_SIDE; column++) {
      const cell = { x: column * size, y: row * size, width: size, height: size };
      painter.inCell(cell, bayWidth, STOREY_UNITS, () => paintBay(painter, style, bayWidth, random));
    }
  }
}

function paintBay(painter: TilePainter, style: WindowStyle, bayWidth: number, random: Random): void {
  paintWall(painter, style.wall, bayWidth, STOREY_UNITS);
  if (style.course > 0) paintCourse(painter, style, bayWidth);
  const pitch = bayWidth / style.count;
  const y = STOREY_UNITS - style.sill - style.height;
  for (let i = 0; i < style.count; i++) {
    const x = pitch * (i + 0.5) - style.width / 2;
    paintWindow(painter, { x, y, width: style.width, height: style.height }, style, random);
  }
}

function paintCourse(painter: TilePainter, style: WindowStyle, bayWidth: number): void {
  const y = STOREY_UNITS - style.course;
  painter.rect(0, y, bayWidth, style.course, style.trimColour, "plain");
  painter.shade(0, STOREY_UNITS - 0.03, bayWidth, 0.03, "#a9a294");
}

export function paintWindow(
  painter: TilePainter,
  { x, y, width, height }: Opening,
  style: { trim: number; hood: number; columns: number; rows: number; trimColour: string },
  random: Random,
): void {
  const { trim, hood, trimColour } = style;
  painter.shade(x - trim - 0.05, y + height + SILL_M, width + trim * 2 + 0.1, 0.07, "#9b9b9b");
  painter.rect(x - trim, y - trim, width + trim * 2, height + trim * 2, trimColour, "plain");
  painter.rect(x - trim - 0.05, y + height, width + trim * 2 + 0.1, SILL_M, trimColour, "plain");
  if (hood > 0) {
    painter.rect(x - trim - 0.08, y - trim - hood, width + trim * 2 + 0.16, hood, trimColour, "plain");
    painter.shade(x - trim - 0.08, y - trim - 0.035, width + trim * 2 + 0.16, 0.035, "#8f887c");
  }
  paintGlass(painter, { x, y, width, height }, random);
  paintMullions(painter, { x, y, width, height }, style.columns, style.rows, trimColour);
}

export function paintGlass(painter: TilePainter, opening: Opening, random: Random): void {
  const { dark, light, curtains } = look.glass;
  painter.gradient(opening, random() < 0.5 ? [light, dark, dark] : [dark, light, dark], "glass");
  if (random() < CURTAIN_CHANCE) {
    const drop = opening.height * (0.2 + random() * 0.55);
    painter.rect(opening.x, opening.y, opening.width, drop, pick(curtains, random), "glass");
    painter.shade(opening.x, opening.y + drop - 0.04, opening.width, 0.04, "#8d8576");
  }
  painter.shade(opening.x, opening.y, opening.width, 0.07, "#1b242b");
  painter.shade(opening.x, opening.y, 0.05, opening.height, "#1f2930");
}

export function paintMullions(painter: TilePainter, opening: Opening, columns: number, rows: number, colour: string): void {
  const { x, y, width, height } = opening;
  for (let i = 1; i < columns; i++) {
    painter.rect(x + (width * i) / columns - FRAME_M / 2, y, FRAME_M, height, colour, "plain");
  }
  for (let i = 1; i < rows; i++) painter.rect(x, y + (height * i) / rows - FRAME_M / 2, width, FRAME_M, colour, "plain");
}
