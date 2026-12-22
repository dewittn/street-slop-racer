import { createRandom, type Random } from "../../geo/random";
import { look } from "./look";
import { paintInterior, paintShopFront } from "./shop-tiles";
import { TILE_PX, type TilePainter } from "./tile-painter";
import { createTileSet, type TileRecipe, type TileSet } from "./tile-set";
import { paintGlass, paintMullions, paintWindow } from "./window-tiles";

type Paint = (painter: TilePainter, random: Random) => void;
type Design = { name: string; paint: Paint };

export type Paintings = TileSet & { interiors: readonly string[] };

const WIDTH_M = look.buildings.bayWidthM;
const HEIGHT_M = look.buildings.storeyUnitM;
const FULL_TILE = { x: 0, y: 0, width: TILE_PX, height: TILE_PX };
const TRIM = "#d9d3c6";
const SHADOW = "#3b3833";
const STONE = "#b3aa9b";
const METAL = "#3d4245";
const AWNING_STRIPES = 8;
const INTERIORS = 4;

const interiorNames = Array.from({ length: INTERIORS }, (_, i) => `interior-${i}`);

const DESIGNS: Design[] = [
  { name: "garage", paint: onWall((painter) => paintGarage(painter, 0.45, 2.8)) },
  { name: "entry", paint: onWall((painter, random) => paintEntry(painter, 1.35, random)) },
  { name: "garage-entry", paint: onWall(paintGarageEntry) },
  { name: "parlour", paint: onWall(paintParlour) },
  { name: "lobby", paint: paintLobby },
  { name: "office-window", paint: paintOfficeWindow },
  { name: "loading", paint: paintLoadingDoor },
  { name: "arcade", paint: paintGarageMouth },
  { name: "cornice", paint: paintCornice },
  { name: "awning", paint: paintAwning },
  ...look.groundFloors.shops.map((shop, i) => ({ name: shopDesign(i), paint: (painter: TilePainter) => paintShopFront(painter, shop, i) })),
  ...interiorNames.map((name, i) => ({ name, paint: (painter: TilePainter, random: Random) => paintInterior(painter, i, random) })),
];

export function createPaintings(): Paintings {
  return { ...createTileSet(DESIGNS.map(toRecipe)), interiors: interiorNames };
}

export function shopDesign(index: number): string {
  return `shop-${index % look.groundFloors.shops.length}`;
}

function toRecipe({ name, paint }: Design, index: number): TileRecipe {
  return {
    name,
    grain: 0.1,
    paint: (painter) => painter.inCell(FULL_TILE, WIDTH_M, HEIGHT_M, () => paint(painter, createRandom(look.seed + index * 31))),
  };
}

function onWall(paint: Paint): Paint {
  return (painter, random) => {
    painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "tinted");
    paint(painter, random);
    painter.rect(0, 0, WIDTH_M, 0.14, TRIM, "plain");
    painter.shade(0, 0.12, WIDTH_M, 0.02, "#8d8779");
    painter.fade(0, 0.14, WIDTH_M, 0.16, "#00000088", "#00000000");
    painter.fade(0, HEIGHT_M - 0.7, WIDTH_M, 0.7, "#00000000", "#00000059");
  };
}

function paintGarageEntry(painter: TilePainter): void {
  paintGarage(painter, 0.2, 2.05);
  paintDoor(painter, 2.6, 0.85);
}

function paintGarage(painter: TilePainter, x: number, width: number): void {
  const top = HEIGHT_M - 2.25;
  painter.rect(x - 0.12, top - 0.12, width + 0.24, 2.37, TRIM, "plain");
  painter.rect(x, top, width, 2.25, "#ffffff", "accent");
  const columns = Math.round(width / 0.65);
  const panelWidth = width / columns;
  for (let row = 0; row < 4; row++) {
    const y = top + 0.12 + row * 0.53;
    painter.shade(x, y + 0.47, width, 0.018, "#4a4a4a");
    for (let column = 0; column < columns; column++) {
      const left = x + column * panelWidth + 0.07;
      const panel = panelWidth - 0.14;
      if (row === 0) {
        painter.rect(left, y, panel, 0.32, "#c9c9c9", "accent");
        painter.gradient({ x: left + 0.03, y: y + 0.03, width: panel - 0.06, height: 0.26 }, [look.glass.light, look.glass.dark], "glass");
        continue;
      }
      painter.shade(left, y, panel, 0.38, "#8f8f8f");
      painter.shade(left + 0.02, y + 0.03, panel - 0.02, 0.35, "#ececec");
      painter.shade(left + 0.05, y + 0.06, panel - 0.09, 0.28, "#fafafa");
    }
  }
  painter.fade(x, top, width, 0.3, "#000000a6", "#00000000");
  painter.fade(x, HEIGHT_M - 0.5, width, 0.5, "#00000000", "#0000004d");
  painter.shade(x + width / 2 - 0.09, top + 1.72, 0.18, 0.03, SHADOW);
}

function paintDoor(painter: TilePainter, x: number, width: number): void {
  const top = HEIGHT_M - 2.6;
  painter.rect(x - 0.14, top - 0.14, width + 0.28, 2.74, TRIM, "plain");
  painter.rect(x, top, width, 2.6, "#ffffff", "accent");
  painter.gradient({ x: x + 0.05, y: top + 0.05, width: width - 0.1, height: 0.34 }, [look.glass.dark, look.glass.dark], "glass");
  painter.shade(x, top + 0.42, width, 0.03, "#5b5b5b");
  painter.gradient({ x: x + 0.16, y: top + 0.6, width: width - 0.32, height: 0.8 }, [look.glass.light, look.glass.dark], "glass");
  painter.shade(x + 0.16, top + 1.6, width - 0.32, 0.7, "#7b7b7b");
  painter.shade(x + 0.18, top + 1.63, width - 0.34, 0.67, "#eeeeee");
  painter.rect(x + width - 0.12, top + 1.42, 0.03, 0.18, "#8a7443", "plain");
  painter.fade(x, top, width, 0.35, "#000000b3", "#00000000");
  painter.rect(x - 0.2, HEIGHT_M - 0.18, width + 0.4, 0.18, STONE, "plain");
  painter.shade(x - 0.2, HEIGHT_M - 0.18, width + 0.4, 0.025, "#d8d0c2");
}

function paintEntry(painter: TilePainter, x: number, random: Random): void {
  painter.rect(x - 0.32, 0.42, 1.64, HEIGHT_M, TRIM, "plain");
  painter.shade(x - 0.18, 0.62, 1.36, HEIGHT_M, "#3f3a33");
  paintDoor(painter, x + 0.06, 0.88);
  painter.fade(x - 0.18, 0.62, 1.36, 0.6, "#000000b3", "#00000000");
  for (let step = 0; step < 3; step++) {
    const y = HEIGHT_M - 0.16 * (3 - step);
    const left = x - 0.3 - step * 0.06;
    const width = 1.6 + step * 0.12;
    painter.rect(left, y, width, 0.16, step % 2 === 0 ? STONE : "#a39a8b", "plain");
    painter.shade(left, y, width, 0.025, "#d8d0c2");
    painter.shade(left, y + 0.13, width, 0.03, "#5d564b");
  }
  const window = { trim: 0.1, hood: 0, columns: 1, rows: 2, trimColour: TRIM };
  paintWindow(painter, { x: 0.28, y: 1.1, width: 0.5, height: 1.15 }, window, random);
  paintWindow(painter, { x: 2.95, y: 1.1, width: 0.5, height: 1.15 }, window, random);
}

function paintParlour(painter: TilePainter, random: Random): void {
  const window = { trim: 0.13, hood: 0.12, columns: 3, rows: 1, trimColour: TRIM };
  paintWindow(painter, { x: 0.75, y: 0.85, width: 2.2, height: 1.4 }, window, random);
  painter.shade(0.9, HEIGHT_M - 0.62, 0.55, 0.26, "#3f3b36");
  for (let i = 0; i < 6; i++) painter.shade(0.92 + i * 0.09, HEIGHT_M - 0.6, 0.06, 0.22, "#8b8579");
}

function paintLobby(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "tinted");
  const opening = { x: 0.35, y: 0.45, width: WIDTH_M - 0.7, height: HEIGHT_M - 0.45 };
  paintGlass(painter, opening, () => 0.9);
  painter.shade(0.35, 1.5, WIDTH_M - 0.7, HEIGHT_M, "#6b583a55");
  paintMullions(painter, opening, 4, 1, METAL);
  painter.rect(0.35, 1.02, WIDTH_M - 0.7, 0.07, METAL, "plain");
  painter.fade(0.35, 0.45, WIDTH_M - 0.7, 0.4, "#000000b3", "#00000000");
  for (const x of [1.62, 1.98]) painter.rect(x, 1.9, 0.04, 0.6, "#b7b1a2", "plain");
}

function paintOfficeWindow(painter: TilePainter, random: Random): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "tinted");
  painter.fade(0, HEIGHT_M - 0.6, WIDTH_M, 0.6, "#00000000", "#00000066");
  const opening = { x: 0.3, y: 0.55, width: WIDTH_M - 0.6, height: 2.15 };
  paintGlass(painter, opening, random);
  paintMullions(painter, opening, 3, 1, METAL);
  painter.rect(0.24, 2.7, WIDTH_M - 0.48, 0.08, STONE, "plain");
}

function paintLoadingDoor(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#efefef", "tinted");
  painter.rect(0.35, 0.55, WIDTH_M - 0.7, HEIGHT_M, "#777d80", "plain");
  for (let y = 0.6; y < HEIGHT_M; y += 0.1) {
    painter.shade(0.35, y, WIDTH_M - 0.7, 0.03, "#4e5356");
    painter.shade(0.35, y + 0.045, WIDTH_M - 0.7, 0.02, "#969c9e");
  }
  painter.fade(0.35, 0.55, WIDTH_M - 0.7, 0.4, "#000000b3", "#00000000");
  painter.fade(0.35, HEIGHT_M - 0.9, WIDTH_M - 0.7, 0.9, "#4a3a2a00", "#4a3a2a80");
  for (const x of [0.12, WIDTH_M - 0.26]) painter.rect(x, HEIGHT_M - 1.1, 0.14, 1.1, "#8f7a2c", "plain");
}

function paintGarageMouth(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#e4e0d8", "tinted");
  painter.rect(0.4, 0.85, WIDTH_M - 0.8, HEIGHT_M, "#141516", "plain");
  painter.fade(0.4, 2, WIDTH_M - 0.8, HEIGHT_M - 2, "#14151600", "#3a3835");
  painter.rect(0.4, 0.62, WIDTH_M - 0.8, 0.24, "#a8872b", "plain");
  for (let x = 0.4; x < WIDTH_M - 0.6; x += 0.5) painter.shade(x, 0.62, 0.25, 0.24, "#1d1e1f");
}

function paintCornice(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "tinted");
  const pitch = WIDTH_M / 8;
  painter.fade(0, HEIGHT_M * 0.28, WIDTH_M, HEIGHT_M * 0.12, "#00000099", "#00000022");
  painter.shade(0, HEIGHT_M * 0.4, WIDTH_M, HEIGHT_M * 0.4, "#a29a8b");
  for (let i = 0; i < 8; i++) {
    painter.shade(i * pitch, HEIGHT_M * 0.4, pitch * 0.5, HEIGHT_M * 0.36, "#e4ddd0");
    painter.fade(i * pitch, HEIGHT_M * 0.4, pitch * 0.5, HEIGHT_M * 0.36, "#00000040", "#00000000");
  }
  painter.fade(0, HEIGHT_M * 0.86, WIDTH_M, HEIGHT_M * 0.14, "#00000000", "#00000080");
}

function paintAwning(painter: TilePainter): void {
  painter.rect(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "tinted");
  const stripe = WIDTH_M / AWNING_STRIPES;
  painter.fade(0, 0, WIDTH_M, HEIGHT_M, "#ffffff", "#e6e0d4");
  for (let i = 1; i < AWNING_STRIPES; i += 2) painter.rect(i * stripe, 0, stripe, HEIGHT_M, "#9d968a", "tinted");
}
