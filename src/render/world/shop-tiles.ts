import { pick, type Random } from "../../geo/random";
import { look } from "./look";
import type { TilePainter } from "./tile-painter";
import { paintMullions } from "./window-tiles";

type Shop = (typeof look.groundFloors.shops)[number];

const WIDTH_M = look.buildings.bayWidthM;
const HEIGHT_M = look.buildings.storeyUnitM;
const FASCIA_M = 0.82;
const GLASS_TOP_M = 0.98;
const STALL_RISER_M = 0.5;
const SLOTS = 3;
const SHELVES = 4;

export function paintShopFront(painter: TilePainter, shop: Shop, index: number): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, shop.colour, "plain");
  painter.fade(0, 0, WIDTH_M, FASCIA_M, "#ffffff2e", "#00000040");
  painter.shade(0, 0.05, WIDTH_M, 0.02, "#00000066");
  painter.text(shop.sign, WIDTH_M / 2 + 0.02, 0.45, 0.4, WIDTH_M - 0.9, "#00000080");
  painter.text(shop.sign, WIDTH_M / 2, 0.43, 0.4, WIDTH_M - 0.9, shop.text);
  painter.fade(0, FASCIA_M, WIDTH_M, 0.16, "#000000cc", "#00000033");
  const pane = (WIDTH_M - 0.36) / SLOTS;
  for (let slot = 0; slot < SLOTS; slot++) {
    const isDoor = slot === index % SLOTS;
    const height = HEIGHT_M - GLASS_TOP_M - (isDoor ? 0.22 : STALL_RISER_M);
    const opening = { x: 0.14 + slot * (pane + 0.04), y: GLASS_TOP_M, width: pane, height };
    painter.gradient(opening, [look.glass.dark, look.glass.dark], "glass");
    if (isDoor) paintShopDoor(painter, opening, shop);
    else painter.shade(opening.x, HEIGHT_M - STALL_RISER_M, pane, 0.03, "#ffffff40");
  }
  painter.fade(0, HEIGHT_M - 0.5, WIDTH_M, 0.5, "#00000000", "#00000080");
}

function paintShopDoor(painter: TilePainter, opening: { x: number; y: number; width: number; height: number }, shop: Shop): void {
  paintMullions(painter, opening, 2, 1, shop.colour);
  painter.rect(opening.x, opening.y + 0.32, opening.width, 0.06, shop.colour, "plain");
  painter.rect(opening.x + opening.width / 2 + 0.07, opening.y + 1.05, 0.03, 0.4, "#b9b3a4", "plain");
  painter.rect(opening.x + opening.width / 2 + 0.16, opening.y + 0.62, 0.24, 0.13, "#a9a08c", "plain");
}

export function paintInterior(painter: TilePainter, variant: number, random: Random): void {
  const { interior } = look.groundFloors;
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, interior.walls[variant % interior.walls.length], "plain");
  painter.fade(0, 0, WIDTH_M, 0.9, "#000000b0", "#00000000");
  painter.shade(0, 0, WIDTH_M, 0.95, "#0a0908");
  for (let i = 0; i < 3; i++) painter.shade(0.35 + i * 1.15, 0.98, 0.7, 0.05, interior.lamp);
  painter.fade(0, 1.02, WIDTH_M, 0.5, `${interior.lamp}38`, "#00000000");
  if (variant % 2 === 0) paintShelves(painter, random);
  else paintTables(painter, random);
  painter.fade(0, HEIGHT_M - 0.8, WIDTH_M, 0.8, "#00000000", "#000000c0");
}

function paintShelves(painter: TilePainter, random: Random): void {
  const { goods } = look.groundFloors.interior;
  for (let shelf = 0; shelf < SHELVES; shelf++) {
    const y = 1.62 + shelf * 0.42;
    painter.shade(0, y, WIDTH_M, 0.03, "#2b241c");
    for (let x = 0.03; x < WIDTH_M; x += 0.07 + random() * 0.09) {
      const height = 0.1 + random() * 0.24;
      painter.shade(x, y - height, 0.05 + random() * 0.05, height, pick(goods, random));
    }
    painter.fade(0, y - 0.38, WIDTH_M, 0.16, "#00000099", "#00000000");
  }
}

function paintTables(painter: TilePainter, random: Random): void {
  const { goods } = look.groundFloors.interior;
  for (let i = 0; i < 3; i++) painter.shade(0.25 + i * 1.2, 1.3, 0.62, 0.45, pick(goods, random));
  painter.shade(0, 2.15, WIDTH_M, 0.05, "#5a4632");
  painter.shade(0, 2.2, WIDTH_M, 0.7, "#2a2018");
  for (let i = 0; i < 9; i++) painter.shade(0.15 + i * 0.4, 1.95 + random() * 0.08, 0.1 + random() * 0.1, 0.2, pick(goods, random));
  for (let i = 0; i < 4; i++) painter.shade(0.4 + i * 0.9, 1.35, 0.012, 0.35, "#0d0c0b");
}
