import { createRandom } from "../../geo/random";
import type { TilePainter } from "./tile-painter";

export type WallPattern = "siding" | "stucco" | "brick" | "panels";

const BOARD_M = 0.165;
const BRICK_M = { width: 0.33, height: 0.11, joint: 0.018 };
const BRICK_SHADES = ["#ffffff", "#ececec", "#dedede", "#f6f0ea", "#d2ccc6"];
const PANEL_JOINT_M = 0.03;

const PATTERNS: Record<WallPattern, (painter: TilePainter, width: number, height: number) => void> = {
  siding(painter, width, height) {
    painter.rect(0, 0, width, height, "#ffffff", "tinted");
    for (let y = 0; y < height; y += BOARD_M) {
      painter.shade(0, y, width, 0.02, "#bdbdbd");
      painter.shade(0, y + 0.02, width, 0.03, "#e6e6e6");
    }
  },
  stucco(painter, width, height) {
    painter.rect(0, 0, width, height, "#fafafa", "tinted");
    const random = createRandom(811);
    for (let i = 0; i < 160; i++) {
      const tone = 236 + Math.floor(random() * 19);
      painter.shade(random() * width, random() * height, 0.12 + random() * 0.3, 0.05, `rgb(${tone} ${tone} ${tone})`);
    }
  },
  brick(painter, width, height) {
    painter.rect(0, 0, width, height, "#cfc4ba", "tinted");
    const random = createRandom(433);
    const { width: brickWidth, height: brickHeight, joint } = BRICK_M;
    for (let row = 0; row * brickHeight < height; row++) {
      const shift = row % 2 === 0 ? 0 : -brickWidth / 2;
      for (let x = shift; x < width; x += brickWidth) {
        const shade = BRICK_SHADES[Math.floor(random() * BRICK_SHADES.length)];
        painter.shade(x + joint, row * brickHeight + joint, brickWidth - joint, brickHeight - joint, shade);
      }
    }
  },
  panels(painter, width, height) {
    painter.rect(0, 0, width, height, "#f7f7f7", "tinted");
    for (const y of [0, height * 0.5]) painter.shade(0, y, width, PANEL_JOINT_M, "#bcbcbc");
    for (const x of [0, width * 0.5]) painter.shade(x, 0, PANEL_JOINT_M, height, "#c4c4c4");
  },
};

export function paintWall(painter: TilePainter, pattern: string, width: number, height: number): void {
  const paint = PATTERNS[pattern as WallPattern];
  if (!paint) throw new Error(`There is no wall pattern named "${pattern}".`);
  paint(painter, width, height);
}
