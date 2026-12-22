import { createRandom, type Random } from "../../geo/random";
import { look } from "./look";
import { TILE_PX, type TilePainter } from "./tile-painter";
import type { TileRecipe } from "./tile-set";
import { paintWall } from "./wall-patterns";
import { CELLS_PER_SIDE, paintGlass, paintMullions, paintWindow, STOREY_UNITS } from "./window-tiles";

export type GroundCell = { layer: string; u: number; v: number };
type Design = { name: string; paint: (painter: TilePainter, random: Random) => void };
type Shop = (typeof look.groundFloors.shops)[number];

const WIDTH_M = look.buildings.bayWidthM;
const CELLS_PER_LAYER = CELLS_PER_SIDE ** 2;
const HOME_WALLS = ["siding", "stucco", "brick"];
const TRIM = "#fbf6ea";
const SHADOW = "#4a453d";
const STONE = "#d6cdbd";

export function homeDesign(wall: string, name: string): string {
  return `${name}-${HOME_WALLS.includes(wall) ? wall : "stucco"}`;
}

export function shopDesign(index: number): string {
  return `shop-${index % look.groundFloors.shops.length}`;
}

const DESIGNS: Design[] = [
  ...HOME_WALLS.flatMap((wall, i) => homeDesigns(wall, i)),
  ...look.groundFloors.shops.map((shop, i) => ({
    name: `shop-${i}`,
    paint: (painter: TilePainter, random: Random) => paintShop(painter, shop, i % 3, random),
  })),
  { name: "lobby", paint: paintLobby },
  { name: "office-window", paint: paintOfficeWindow },
  { name: "loading", paint: paintLoadingDoor },
  { name: "arcade", paint: paintGarageMouth },
];

const PLACES = new Map(DESIGNS.map(({ name }, i) => [name, placeOf(i)]));

export function groundCell(name: string): GroundCell {
  const cell = PLACES.get(name);
  if (!cell) throw new Error(`There is no ground floor named "${name}".`);
  return cell;
}

export function groundFloorRecipes(): TileRecipe[] {
  const size = TILE_PX / CELLS_PER_SIDE;
  return Array.from({ length: Math.ceil(DESIGNS.length / CELLS_PER_LAYER) }, (_, layer) => ({
    name: `ground-${layer}`,
    grain: 0.08,
    paint: (painter) => {
      DESIGNS.slice(layer * CELLS_PER_LAYER, (layer + 1) * CELLS_PER_LAYER).forEach((design, i) => {
        const cell = { x: (i % CELLS_PER_SIDE) * size, y: Math.floor(i / CELLS_PER_SIDE) * size, width: size, height: size };
        const random = createRandom(look.seed + layer * 31 + i);
        painter.inCell(cell, WIDTH_M, STOREY_UNITS, () => design.paint(painter, random));
      });
    },
  }));
}

function placeOf(index: number): GroundCell {
  const slot = index % CELLS_PER_LAYER;
  const row = Math.floor(slot / CELLS_PER_SIDE);
  return {
    layer: `ground-${Math.floor(index / CELLS_PER_LAYER)}`,
    u: (slot % CELLS_PER_SIDE) / CELLS_PER_SIDE,
    v: (CELLS_PER_SIDE - 1 - row) / CELLS_PER_SIDE,
  };
}

function homeDesigns(wall: string, variant: number): Design[] {
  const { doorColours, garageColours } = look.groundFloors;
  const door = doorColours[variant % doorColours.length];
  const garage = garageColours[variant % garageColours.length];
  const withWall = (paint: Design["paint"]) => (painter: TilePainter, random: Random) => {
    paintWall(painter, wall, WIDTH_M, STOREY_UNITS);
    paint(painter, random);
    painter.rect(0, 0, WIDTH_M, 0.16, TRIM, "plain");
    painter.shade(0, 0.16, WIDTH_M, 0.05, SHADOW);
    painter.shade(0, STOREY_UNITS - 0.22, WIDTH_M, 0.22, "#a79f92");
  };
  return [
    { name: `garage-${wall}`, paint: withWall((painter) => paintGarage(painter, 0.45, 2.8, garage)) },
    { name: `entry-${wall}`, paint: withWall((painter, random) => paintEntry(painter, 1.35, door, random)) },
    {
      name: `garage-entry-${wall}`,
      paint: withWall((painter) => {
        paintGarage(painter, 0.2, 2.05, garage);
        paintDoor(painter, 2.6, 0.85, door);
      }),
    },
    { name: `parlour-${wall}`, paint: withWall(paintParlour) },
  ];
}

function paintGarage(painter: TilePainter, x: number, width: number, colour: string): void {
  const top = STOREY_UNITS - 2.25;
  painter.rect(x - 0.12, top - 0.12, width + 0.24, 2.37, TRIM, "plain");
  painter.rect(x, top, width, 2.25, colour, "plain");
  painter.shade(x, top, width, 0.1, SHADOW);
  const columns = Math.round(width / 0.65);
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < columns; column++) {
      const left = x + (column * width) / columns + 0.07;
      const y = top + 0.16 + row * 0.52;
      const panel = width / columns - 0.14;
      painter.shade(left, y, panel, 0.38, "#00000024");
      if (row === 0) painter.gradient({ x: left, y, width: panel, height: 0.32 }, [look.glass.light, look.glass.dark], "glass");
      else painter.shade(left + 0.03, y + 0.04, panel - 0.04, 0.32, colour);
    }
  }
}

function paintDoor(painter: TilePainter, x: number, width: number, colour: string): void {
  const top = STOREY_UNITS - 2.6;
  painter.rect(x - 0.14, top - 0.14, width + 0.28, 2.74, TRIM, "plain");
  painter.rect(x, top, width, 2.6, colour, "plain");
  painter.gradient({ x: x + 0.05, y: top + 0.05, width: width - 0.1, height: 0.34 }, [look.glass.light, look.glass.warm], "glass");
  painter.gradient({ x: x + 0.16, y: top + 0.6, width: width - 0.32, height: 0.8 }, [look.glass.light, look.glass.dark], "glass");
  painter.shade(x + 0.16, top + 1.6, width - 0.32, 0.7, "#00000033");
  painter.disc(x + width - 0.1, top + 1.5, 0.04, "#d9b25f", "plain");
  painter.rect(x - 0.2, STOREY_UNITS - 0.18, width + 0.4, 0.18, STONE, "plain");
}

function paintEntry(painter: TilePainter, x: number, colour: string, random: Random): void {
  painter.rect(x - 0.32, 0.42, 1.64, STOREY_UNITS, TRIM, "plain");
  painter.shade(x - 0.18, 0.62, 1.36, STOREY_UNITS, "#5e564b");
  paintDoor(painter, x + 0.06, 0.88, colour);
  for (let step = 0; step < 3; step++) {
    const y = STOREY_UNITS - 0.16 * (3 - step);
    painter.rect(x - 0.3 - step * 0.06, y, 1.6 + step * 0.12, 0.16, step % 2 === 0 ? STONE : "#c3b9a8", "plain");
    painter.shade(x - 0.3 - step * 0.06, y, 1.6 + step * 0.12, 0.03, "#f1eadc");
  }
  const window = { trim: 0.1, hood: 0, columns: 1, rows: 2, trimColour: TRIM };
  paintWindow(painter, { x: 0.28, y: 1.1, width: 0.5, height: 1.15 }, window, random);
  paintWindow(painter, { x: 2.95, y: 1.1, width: 0.5, height: 1.15 }, window, random);
}

function paintParlour(painter: TilePainter, random: Random): void {
  const window = { trim: 0.13, hood: 0.12, columns: 3, rows: 1, trimColour: TRIM };
  paintWindow(painter, { x: 0.75, y: 0.85, width: 2.2, height: 1.4 }, window, random);
  painter.rect(0.65, 2.38, 2.4, 0.24, "#7a5b40", "plain");
  for (let i = 0; i < 16; i++) {
    painter.disc(0.75 + i * 0.147, 2.36 - random() * 0.08, 0.11, random() < 0.3 ? "#d9566b" : "#4f8038", "plain");
  }
}

function paintShop(painter: TilePainter, shop: Shop, doorSlot: number, random: Random): void {
  painter.rect(0, 0, WIDTH_M, STOREY_UNITS, shop.colour, "plain");
  painter.shade(0, 0, WIDTH_M, 0.1, "#ffffff55");
  painter.shade(0, 0.8, WIDTH_M, 0.07, "#00000066");
  painter.text(shop.sign, WIDTH_M / 2, 0.47, 0.52, WIDTH_M - 0.5, shop.text);
  const glassTop = 0.95;
  const pane = (WIDTH_M - 0.36) / 3;
  for (let slot = 0; slot < 3; slot++) {
    const x = 0.14 + slot * (pane + 0.04);
    const isDoor = slot === doorSlot;
    const height = STOREY_UNITS - glassTop - (isDoor ? 0.1 : 0.55);
    painter.gradient({ x, y: glassTop, width: pane, height }, [look.glass.dark, "#4d5a5c", look.glass.warm], "glass");
    if (isDoor) paintMullions(painter, { x, y: glassTop, width: pane, height }, 2, 1, shop.colour);
    else paintWares(painter, x, STOREY_UNITS - 0.55, pane, random);
  }
  painter.shade(0, STOREY_UNITS - 0.12, WIDTH_M, 0.12, "#00000055");
}

function paintWares(painter: TilePainter, x: number, floor: number, width: number, random: Random): void {
  const tones = [...look.buildings.awningTints, "#f4e6c4", "#e9dfc9"];
  for (let shelf = 0; shelf < 2; shelf++) {
    const y = floor - 0.06 - shelf * 0.62;
    painter.shade(x + 0.06, y, width - 0.12, 0.05, "#d9c9a4");
    for (let i = 0; i < 5; i++) {
      const height = 0.16 + random() * 0.28;
      const tone = tones[Math.floor(random() * tones.length)];
      painter.shade(x + 0.1 + i * ((width - 0.2) / 5), y - height, (width - 0.2) / 6, height, tone);
    }
  }
}

function paintLobby(painter: TilePainter, random: Random): void {
  painter.rect(0, 0, WIDTH_M, STOREY_UNITS, STONE, "tinted");
  const opening = { x: 0.35, y: 0.45, width: WIDTH_M - 0.7, height: STOREY_UNITS - 0.45 };
  paintGlass(painter, opening, () => 0.9);
  painter.shade(0.35, 1.5, WIDTH_M - 0.7, STOREY_UNITS, `${look.glass.warm}55`);
  paintMullions(painter, opening, 4, 1, "#454b4e");
  painter.rect(0.35, 1.02, WIDTH_M - 0.7, 0.07, "#454b4e", "plain");
  for (const x of [1.62, 1.98]) painter.shade(x, 1.9 + random() * 0.02, 0.05, 0.6, "#e6d9b8");
}

function paintOfficeWindow(painter: TilePainter, random: Random): void {
  painter.rect(0, 0, WIDTH_M, STOREY_UNITS, STONE, "tinted");
  painter.shade(0, STOREY_UNITS - 0.6, WIDTH_M, 0.6, "#a59d90");
  const opening = { x: 0.3, y: 0.55, width: WIDTH_M - 0.6, height: 2.15 };
  paintGlass(painter, opening, random);
  paintMullions(painter, opening, 3, 1, "#454b4e");
}

function paintLoadingDoor(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, STOREY_UNITS, "#efefef", "tinted");
  painter.rect(0.35, 0.55, WIDTH_M - 0.7, STOREY_UNITS, "#9aa3a8", "plain");
  for (let y = 0.6; y < STOREY_UNITS; y += 0.16) painter.shade(0.35, y, WIDTH_M - 0.7, 0.045, "#737c81");
  painter.shade(0.35, 0.55, WIDTH_M - 0.7, 0.12, SHADOW);
  for (const x of [0.12, WIDTH_M - 0.26]) {
    for (let i = 0; i < 4; i++) painter.shade(x, STOREY_UNITS - 1.2 + i * 0.3, 0.14, 0.15, "#ffc72c");
  }
}

function paintGarageMouth(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, STOREY_UNITS, "#e4e0d8", "tinted");
  painter.rect(0.4, 0.85, WIDTH_M - 0.8, STOREY_UNITS, "#1c1e20", "plain");
  painter.shade(0.4, 2.2, WIDTH_M - 0.8, STOREY_UNITS, "#2c2e30");
  painter.rect(0.4, 0.62, WIDTH_M - 0.8, 0.24, "#ffc72c", "plain");
  for (let x = 0.4; x < WIDTH_M - 0.6; x += 0.5) painter.shade(x, 0.62, 0.25, 0.24, "#17191c");
}
