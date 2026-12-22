import type { Random } from "../../geo/random";
import { pick } from "../../geo/random";
import { look } from "./look";
import type { Cell, TilePainter } from "./tile-painter";

type Frame = { trim: number; hood: number; columns: number; rows: number; trimColour: string };

const FRAME_M = 0.05;
const SILL_M = 0.09;
const CURTAIN_CHANCE = 0.55;

export function paintWindow(painter: TilePainter, opening: Cell, style: Frame, random: Random): void {
  const { x, y, width, height } = opening;
  const { trim, hood, trimColour } = style;
  painter.fade(x - trim - 0.05, y + height + SILL_M, width + trim * 2 + 0.1, 0.35, "#00000073", "#00000000");
  painter.rect(x - trim, y - trim, width + trim * 2, height + trim * 2, trimColour, "plain");
  painter.rect(x - trim - 0.05, y + height, width + trim * 2 + 0.1, SILL_M, trimColour, "plain");
  painter.shade(x - trim - 0.05, y + height + SILL_M - 0.02, width + trim * 2 + 0.1, 0.02, "#6f695e");
  if (hood > 0) {
    painter.rect(x - trim - 0.08, y - trim - hood, width + trim * 2 + 0.16, hood, trimColour, "plain");
    painter.fade(x - trim, y - trim, width + trim * 2, 0.09, "#000000a6", "#00000000");
  }
  paintGlass(painter, opening, random);
  paintMullions(painter, opening, style.columns, style.rows, trimColour);
  painter.fade(x, y, width, 0.2, "#000000b3", "#00000000");
  painter.shade(x, y, 0.035, height, "#00000080");
}

export function paintGlass(painter: TilePainter, opening: Cell, random: Random): void {
  const { dark, light, curtains } = look.glass;
  painter.gradient(opening, [light, dark, dark], "glass");
  if (random() < CURTAIN_CHANCE) {
    const drop = opening.height * (0.2 + random() * 0.55);
    painter.rect(opening.x, opening.y, opening.width, drop, pick(curtains, random), "glass");
    painter.shade(opening.x, opening.y + drop - 0.03, opening.width, 0.03, "#5d564a");
  }
}

export function paintMullions(painter: TilePainter, opening: Cell, columns: number, rows: number, colour: string): void {
  const { x, y, width, height } = opening;
  for (let i = 0; i <= columns; i++) {
    const at = Math.min(x + width - FRAME_M, Math.max(x, x + (width * i) / columns - FRAME_M / 2));
    painter.rect(at, y, FRAME_M, height, colour, "plain");
  }
  for (let i = 0; i <= rows; i++) {
    const at = Math.min(y + height - FRAME_M, Math.max(y, y + (height * i) / rows - FRAME_M / 2));
    painter.rect(x, at, width, FRAME_M, colour, "plain");
  }
}
