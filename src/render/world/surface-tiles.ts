import { createRandom } from "../../geo/random";
import { TILE_PX, type TilePainter } from "./tile-painter";
import { createTileSet, type TileRecipe, type TileSet } from "./tile-set";
import { groundFloorRecipes } from "./ground-floor-tiles";
import { look } from "./look";
import { paintWall } from "./wall-patterns";
import { CELLS_PER_SIDE, STOREY_UNITS, windowRecipes } from "./window-tiles";

const FULL_TILE = { x: 0, y: 0, width: TILE_PX, height: TILE_PX };
const WALL_PATTERNS = ["siding", "stucco", "brick", "panels"];
const SLABS_PER_TILE = 4;
const BRICKS_PER_TILE = { rows: 20, columns: 10 };
const AWNING_STRIPES = 8;

export function createCityTiles(): TileSet {
  return createTileSet([...WALL_PATTERNS.map(plainWall), ...windowRecipes(), ...groundFloorRecipes(), ...SURFACES]);
}

function plainWall(name: string): TileRecipe {
  const width = look.buildings.bayWidthM * CELLS_PER_SIDE;
  const height = STOREY_UNITS * CELLS_PER_SIDE;
  return {
    name,
    grain: 0.08,
    paint: (painter) => painter.inCell(FULL_TILE, width, height, () => paintWall(painter, name, width, height)),
  };
}

const SURFACES: TileRecipe[] = [
  { name: "foundation", grain: 0.22, paint: paintFoundation },
  { name: "roof", grain: 0.12, paint: paintRoof },
  { name: "shingle", grain: 0.18, paint: paintShingle },
  { name: "cornice", grain: 0.05, paint: paintCornice },
  { name: "awning", grain: 0.05, paint: paintAwning },
  { name: "ground", grain: 0.14, paint: paintGround },
  { name: "asphalt", grain: 0.13, paint: paintAsphalt },
  { name: "sidewalk", grain: 0.12, paint: paintSidewalk },
  { name: "paving-brick", grain: 0.14, paint: paintPavingBrick },
  { name: "paint", grain: 0.2, paint: paintRoadPaint },
  { name: "smooth", grain: 0.03, paint: () => undefined },
];

function paintFoundation(painter: TilePainter): void {
  painter.clear("#f2f2f2", "tinted");
  for (let y = 0; y < TILE_PX; y += TILE_PX / 4) painter.shade(0, y, TILE_PX, 4, "#cfcfcf");
}

function paintRoof(painter: TilePainter): void {
  painter.clear("#f4f4f4", "tinted");
  for (let x = 0; x < TILE_PX; x += TILE_PX / 4) painter.shade(x, 0, 3, TILE_PX, "#dcdcdc");
  speckle(painter, 6000, ["#ececec", "#ffffff", "#e4e4e4"], 2, 71);
}

function paintShingle(painter: TilePainter): void {
  painter.clear("#ffffff", "tinted");
  const random = createRandom(97);
  const row = TILE_PX / 16;
  const width = TILE_PX / 12;
  for (let y = 0; y < 16; y++) {
    for (let x = -1; x < 12; x++) {
      const tone = 205 + Math.floor(random() * 50);
      painter.shade(x * width + (y % 2) * (width / 2), y * row, width - 2, row - 2, `rgb(${tone} ${tone} ${tone})`);
    }
    painter.shade(0, y * row + row - 4, TILE_PX, 4, "#9d9d9d");
  }
}

function paintCornice(painter: TilePainter): void {
  painter.clear("#fffaf0", "tinted");
  painter.shade(0, TILE_PX * 0.3, TILE_PX, TILE_PX * 0.05, "#b9b09f");
  const pitch = TILE_PX / 8;
  for (let i = 0; i < 8; i++) {
    painter.shade(i * pitch, TILE_PX * 0.42, pitch * 0.45, TILE_PX * 0.36, "#c9c0ae");
    painter.shade(i * pitch + pitch * 0.45, TILE_PX * 0.42, pitch * 0.55, TILE_PX * 0.36, "#8d8474");
  }
  painter.shade(0, TILE_PX * 0.9, TILE_PX, TILE_PX * 0.1, "#a89f8e");
}

function paintAwning(painter: TilePainter): void {
  painter.clear("#ffffff", "tinted");
  const stripe = TILE_PX / AWNING_STRIPES;
  for (let i = 1; i < AWNING_STRIPES; i += 2) painter.rect(i * stripe, 0, stripe, TILE_PX, "#fbf6ea", "plain");
}

function paintGround(painter: TilePainter): void {
  painter.clear("#fbfbfb", "tinted");
  speckle(painter, 9000, ["#f1f1f1", "#ffffff", "#ebebeb"], 3, 19);
}

function paintAsphalt(painter: TilePainter): void {
  painter.clear("#efefef", "tinted");
  speckle(painter, 26000, ["#e0e0e0", "#fbfbfb", "#d6d6d6", "#e9e9e9"], 1, 53);
  const random = createRandom(29);
  for (let i = 0; i < 4; i++) {
    const width = 40 + random() * 90;
    painter.shade(random() * TILE_PX, random() * TILE_PX, width, 30 + random() * 60, "#00000009");
  }
}

function paintSidewalk(painter: TilePainter): void {
  painter.clear("#fbfbfb", "tinted");
  const random = createRandom(37);
  const slab = TILE_PX / SLABS_PER_TILE;
  for (let row = 0; row < SLABS_PER_TILE; row++) {
    for (let column = 0; column < SLABS_PER_TILE; column++) {
      const tone = 232 + Math.floor(random() * 23);
      painter.shade(column * slab, row * slab, slab, slab, `rgb(${tone} ${tone} ${tone})`);
    }
  }
  for (let i = 0; i < SLABS_PER_TILE; i++) {
    painter.shade(i * slab, 0, 4, TILE_PX, "#aaa59c");
    painter.shade(0, i * slab, TILE_PX, 4, "#aaa59c");
  }
}

function paintPavingBrick(painter: TilePainter): void {
  painter.clear("#cdbfb2", "tinted");
  const random = createRandom(61);
  const height = TILE_PX / BRICKS_PER_TILE.rows;
  const width = TILE_PX / BRICKS_PER_TILE.columns;
  for (let row = 0; row < BRICKS_PER_TILE.rows; row++) {
    for (let column = -1; column < BRICKS_PER_TILE.columns; column++) {
      const tone = 205 + Math.floor(random() * 50);
      const x = column * width + (row % 2) * (width / 2);
      painter.shade(x + 2, row * height + 2, width - 3, height - 3, `rgb(${tone} ${tone} ${tone})`);
    }
  }
}

function paintRoadPaint(painter: TilePainter): void {
  painter.clear("#ffffff", "tinted");
  speckle(painter, 700, ["#dedede", "#cfcfcf"], 5, 83);
}

function speckle(painter: TilePainter, count: number, tones: readonly string[], size: number, seed: number): void {
  const random = createRandom(seed);
  for (let i = 0; i < count; i++) {
    const width = 1 + random() * size;
    painter.shade(random() * TILE_PX, random() * TILE_PX, width, width, tones[Math.floor(random() * tones.length)]);
  }
}
